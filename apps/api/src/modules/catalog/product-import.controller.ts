import { BadRequestException, Body, Controller, Param, ParseUUIDPipe, Post, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { assertStoreAccess } from '../../common/auth/auth.guard';
import { assertStoreKind } from '../../common/auth/store-kind';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Roles } from '../../common/auth/decorators';
import { DatabaseService } from '../../database/database.service';
import { productPhoto } from '../photos/product-photos.controller';
import { PriceListAiService } from './price-list-ai';
import { MAX_ROWS, parseDelimited, parseXlsx, rowsFromTable, type DraftRow } from './price-list-files';
import { t as tt } from '../../common/i18n';

const MAX_FILE = 10 * 1024 * 1024;

/** What a file really is, from its first bytes (the name and the browser's type can lie). */
function kindOf(f: Express.Multer.File): 'pdf' | 'xlsx' | 'image' | 'text' | null {
  const b = f.buffer;
  if (b.length >= 5 && b.toString('latin1', 0, 5) === '%PDF-') return 'pdf';
  if (b.length >= 4 && b.readUInt32LE(0) === 0x04034b50) return 'xlsx';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image';
  if (b.length >= 8 && b.toString('latin1', 1, 4) === 'PNG') return 'image';
  if (b.length >= 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'image';
  const head = b.subarray(0, 4000).toString('utf8');
  if (!head.includes('\u0000') && !head.includes('�')) return 'text';
  return null;
}
const imageMime = (b: Buffer) => (b[0] === 0xff ? 'image/jpeg' : b.toString('latin1', 1, 4) === 'PNG' ? 'image/png' : 'image/webp');

const Row = z.object({
  name: z.string().trim().min(2).max(200),
  size: z.string().trim().max(60).nullish(),
  price: z.number().nonnegative().max(9_999_999).nullish().transform((v) => (v === 0 ? null : v)), // 0 = no rate yet
  imageUrl: productPhoto.nullish(),
});
/** AI readings (PDF list, list photos, product photos) per business per day. */
const AI_READS_PER_DAY = 40;
const Bulk = z.object({ rows: z.array(Row).min(1).max(MAX_ROWS), categoryId: z.number().int().positive().nullish() });

/**
 * Shops add many products at once ("Bulk saman"), from a computer or a phone:
 *   POST /my/businesses/:id/products/read   multipart "files" (+ mode=list|photo)
 *        Excel (.xlsx) or CSV: read here. PDF price list or photos of a list: read by AI. mode=photo: one product's photo -> its name.
 *        Answers draft rows only; nothing is saved.
 *   POST /my/businesses/:id/products/bulk   { rows: [{ name, size?, price?, imageUrl? }], categoryId? }
 *        Saves the list the shop checked. A name the shop already has is updated (new price, extra photo) instead of
 *        added twice. A row without a price is saved as "qeemat poochein": customers see it and ask the shop.
 */
@Controller()
export class ProductImportController {
  constructor(private db: DatabaseService, private ai: PriceListAiService) {}

  @Roles('vendor') @Post('my/businesses/:id/products/read')
  @UseInterceptors(FilesInterceptor('files', 6, { limits: { fileSize: MAX_FILE } }))
  async read(@Param('id', ParseUUIDPipe) id: string, @UploadedFiles() files: Express.Multer.File[] | undefined,
             @Body() body: Record<string, unknown>, @CurrentUser() u: AuthUser) {
    assertStoreAccess(u, id);
    await assertStoreKind(this.db, id, ['rx', 'shop']);
    if (!files?.length) throw new BadRequestException(tt('Choose a file.', 'فائل چنیں۔'));
    const mode = body?.mode === 'photo' ? 'photo' : 'list';
    const kinds = files.map(kindOf);
    if (kinds.some((k) => k === null)) throw new BadRequestException(tt('This file cannot be read. Choose Excel (.xlsx), CSV, PDF or a picture.', 'یہ فائل نہیں پڑھی جا سکتی۔ ایکسل (.xlsx)، CSV، پی ڈی ایف یا تصویر چنیں۔'));
    if (mode === 'photo' || !(kinds[0] === 'xlsx' || kinds[0] === 'text')) await this.aiAllowed(id);
    let rows: DraftRow[];
    if (mode === 'photo') {
      if (kinds[0] !== 'image') throw new BadRequestException(tt('Choose product pictures.', 'سامان کی تصویریں چنیں۔'));
      rows = await this.ai.read([{ data: files[0].buffer, mimeType: imageMime(files[0].buffer) }], 'photo');
    } else if (kinds[0] === 'xlsx' || kinds[0] === 'text') {
      try {
        rows = rowsFromTable(kinds[0] === 'xlsx' ? parseXlsx(files[0].buffer) : parseDelimited(files[0].buffer.toString('utf8')));
      } catch {
        throw new BadRequestException(tt('The Excel file could not be opened. In Excel use "Save as" > CSV and choose it again.', 'ایکسل فائل نہیں کھل سکی۔ ایکسل میں "Save as" > CSV کر کے دوبارہ چنیں۔'));
      }
    } else if (kinds.includes('pdf')) {
      const pdf = files[kinds.indexOf('pdf')];
      rows = await this.ai.read([{ data: pdf.buffer, mimeType: 'application/pdf' }], 'list');
    } else {
      rows = await this.ai.read(files.filter((_, i) => kinds[i] === 'image').map((f) => ({ data: f.buffer, mimeType: imageMime(f.buffer) })), 'list');
    }
    // Mark the names the shop already has, so the list shows "pehle se mojood" (it will be updated, not added twice).
    const have = await this.db.query(`SELECT lower(name) AS n FROM products WHERE store_id = $1`, [id]);
    const known = new Set(have.rows.map((r) => r.n));
    return { rows: rows.map((r) => ({ ...r, exists: known.has(r.name.toLowerCase()) })), ai: kinds[0] !== 'xlsx' && kinds[0] !== 'text' };
  }

  /**
   * AI reading costs money per page: only approved businesses, and at most AI_READS_PER_DAY reads a day each
   * (a pending sign-up or a script can't run up the bill).
   */
  private aiReads = new Map<string, number>();
  private async aiAllowed(storeId: string) {
    const s = await this.db.one(`SELECT is_verified FROM stores WHERE id = $1`, [storeId]);
    if (!s?.is_verified) throw new BadRequestException(tt('Reading lists with AI works after the shop is approved. For now choose an Excel/CSV file.', 'AI سے لسٹ پڑھنا دکان کی منظوری کے بعد چلے گا۔ ابھی ایکسل/CSV فائل چنیں۔'));
    const key = `${storeId}:${new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10)}`;
    const n = (this.aiReads.get(key) ?? 0) + 1;
    if (n > AI_READS_PER_DAY) throw new BadRequestException(tt(`Today's ${AI_READS_PER_DAY} AI readings are used up. Try again tomorrow or choose an Excel/CSV file.`, `آج کی ${AI_READS_PER_DAY} AI ریڈنگز ہو چکی ہیں۔ کل دوبارہ کریں یا ایکسل/CSV فائل چنیں۔`));
    if (this.aiReads.size > 5000) this.aiReads.clear();
    this.aiReads.set(key, n);
  }

  @Roles('vendor') @Post('my/businesses/:id/products/bulk')
  async bulk(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    assertStoreAccess(u, id);
    await assertStoreKind(this.db, id, ['rx', 'shop']);
    const parsed = Bulk.safeParse(body);
    if (!parsed.success) throw new BadRequestException(tt('The list has a mistake: every item needs a name (more than 2 letters) and a valid price.', 'لسٹ میں غلطی ہے: ہر سامان کا نام (2 حروف سے زیادہ) اور درست قیمت ہو۔'));
    const b = parsed.data;
    const res = await this.db.tx(async (c) => {
      const store = await this.db.one(`SELECT vertical_id FROM stores WHERE id = $1`, [id], c);
      if (!store) throw new BadRequestException(tt('Shop not found.', 'دکان نہیں ملی۔'));
      // A category from another business type is ignored.
      const cat = b.categoryId
        ? (await this.db.one(`SELECT id FROM categories WHERE id = $1 AND vertical_id = $2`, [b.categoryId, store.vertical_id], c))?.id ?? null
        : null;
      let added = 0, updated = 0;
      const seen = new Set<string>();
      for (const r of b.rows) {
        const key = r.name.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        const photo = r.imageUrl ? [r.imageUrl] : [];
        const old = await this.db.one(
          `SELECT id, image_urls FROM products WHERE store_id = $1 AND lower(name) = $2 ORDER BY created_at LIMIT 1 FOR UPDATE`, [id, key], c);
        let pid: string;
        if (old) {
          pid = old.id;
          const urls: string[] = [...old.image_urls];
          for (const p of photo) if (!urls.includes(p) && urls.length < 6) urls.push(p);
          await this.db.query(`UPDATE products SET image_urls = $2, is_available = TRUE, updated_at = NOW() WHERE id = $1`, [pid, urls], c);
          updated++;
        } else {
          pid = (await this.db.one(
            `INSERT INTO products (store_id, vertical_id, category_id, name, image_urls) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
            [id, store.vertical_id, cat, r.name, photo], c)).id;
          added++;
        }
        if (r.price == null) continue;
        // The price goes on the size with the same label, else on the main size, else a new size.
        const label = r.size?.trim() || '1 piece';
        const v = await this.db.one(
          `SELECT id, lower(label) = lower($2) AS same FROM product_variants WHERE product_id = $1
           ORDER BY (lower(label) = lower($2)) DESC, is_default DESC, display_order LIMIT 1`, [pid, label], c);
        if (v && (v.same || !r.size?.trim())) {
          await this.db.query(
            `UPDATE product_variants SET price = $2, discount_price = CASE WHEN discount_price > $2 THEN NULL ELSE discount_price END,
               is_available = TRUE, updated_at = NOW() WHERE id = $1`, [v.id, r.price], c);
        } else {
          await this.db.query(
            `INSERT INTO product_variants (product_id, label, unit_type, unit_value, price, track_stock, is_default, display_order)
             VALUES ($1, $2, 'piece', 1, $3, FALSE, NOT EXISTS (SELECT 1 FROM product_variants WHERE product_id = $1),
                     COALESCE((SELECT max(display_order) FROM product_variants WHERE product_id = $1), 0) + 1)`, [pid, label, r.price], c);
        }
      }
      return { added, updated };
    });
    return res;
  }
}
