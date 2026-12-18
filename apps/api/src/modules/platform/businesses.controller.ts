import {
  BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, ParseUUIDPipe,
  Patch, Post, Query, UploadedFiles, UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { RX_DISCOUNT_MAX_PCT } from '@sab/shared';
import { productPhoto } from '../photos/product-photos.controller';
import { assertStoreAccess } from '../../common/auth/auth.guard';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Perm, Roles } from '../../common/auth/decorators';
import { DatabaseService } from '../../database/database.service';
import { AppPasswordService } from '../auth/app-password.service';
import { AuthService } from '../auth/auth.service';
import { RealtimeService } from '../realtime/realtime.service';
import { StorageService } from '../storage/storage.service';
import { BankFields, BankService, readBank } from '../registration/bank';
import { can } from '../../common/auth/permissions';
import { piiSearchSql, scrubPii } from '../../common/security/pii';
import {
  assertPublicWebhookUrl, bool, lat, lng, money, newApiKey, newPublicCode, newWebhookSecret, nullable, optional, parse, phone, trim,
} from './platform.util';
import { t as tt } from '../../common/i18n';
import { releaseUnverifiedLogin } from '../auth/release-unverified';
import { TermsAcceptance, acceptAtSignup } from './terms.controller';

const cnic = z.preprocess((v) => (v === '' || v == null ? undefined : v), z.string().trim()
  .regex(/^\d{5}-?\d{7}-?\d$/, tt('CNIC must have 13 digits (12345-1234567-1)', 'شناختی کارڈ نمبر 13 ہندسوں کا ہونا چاہیے (12345-1234567-1)'))
  .transform((v) => v.replace(/-/g, '').replace(/^(\d{5})(\d{7})(\d)$/, '$1-$2-$3')).optional());
const ids = z.preprocess((v) => {
  if (typeof v === 'string') return v.split(',').filter(Boolean).map(Number);
  return v;
}, z.array(z.number().int().positive()).max(40).default([]));
const optPhone = z.preprocess((v) => (v === '' || v == null ? undefined : v), phone.optional());
const optDate = z.preprocess((v) => (v === '' || v == null ? undefined : v),
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/, tt('Enter the date as YYYY-MM-DD', 'تاریخ YYYY-MM-DD میں لکھیں')).optional());
const website = z.preprocess((v) => (v === '' ? null : v), z.string().trim().url(tt('Enter the full website address (https://...)', 'ویب سائٹ کا پورا ایڈریس لکھیں (https://...)')).max(300).regex(/^https?:\/\//i, tt('The website address must start with http:// or https://', 'ویب سائٹ کا ایڈریس http:// یا https:// سے شروع ہو')).nullable().optional());

/** Any business: shop, wholesaler, plumber, electrician ... (not pharmacy, which has its own form). */
const Business = z.object({
  typeId: z.coerce.number().int().optional(),
  typeSlug: optional(60),
  businessName: trim(150).min(3, tt('Enter the business name', 'کاروبار کا نام لکھیں')),
  ownerName: trim(120).min(3, tt('Enter the owner\'s name', 'مالک کا نام لکھیں')),
  ownerCnic: cnic,
  ownerFatherName: optional(120),
  ownerCnicExpiry: optDate,
  ownerAltPhone: optPhone,
  whatsappPhone: optPhone,
  ntnNo: optional(40),
  timingsText: optional(120),
  regNo: optional(100),                       // NTN / trade licence / anything the business has (optional)
  businessPhone: z.preprocess((v) => (v === '' || v == null ? undefined : v), phone.optional()),
  address: trim(300).min(5, tt('Enter the address', 'پتہ لکھیں')),
  lat, lng,
  categoryIds: ids,
  description: optional(1000),
  visitFee: z.preprocess((v) => (v === '' || v == null ? undefined : v), money.optional()),
  websiteUrl: website,
  hasOwnRiders: bool.default(false),
  is24Hours: bool.default(false),
  serviceRadiusM: z.coerce.number().int().min(500).max(50000).default(10000),
  citySlug: z.string().default('multan'),
}).merge(BankFields);

const AdminBusiness = Business.extend({
  ownerPhone: phone,
  /** Make a login password now and show it once (tell it to the owner). */
  makePassword: z.boolean().default(true),
});

const BusinessEdit = z.object({
  categoryIds: ids.optional(),
  description: nullable(1000),
  visitFee: z.preprocess((v) => (v === '' ? null : v), money.nullable().optional()),
  websiteUrl: website,
  serviceRadiusM: z.coerce.number().int().min(500).max(50000).optional(),
});

/** Per-business commission (empty = the business type's own). */
const CommissionEdit = z.object({ commissionRate: z.preprocess((v) => (v === '' ? null : v), z.coerce.number().min(0).max(50).nullable()) });

/** A pharmacy's minimum discount off the medicine bill, agreed with the admin (0 = none). */
const RxDiscountEdit = z.object({ rxDiscountPct: z.coerce.number().min(0).max(RX_DISCOUNT_MAX_PCT) });

const KeyCreate = z.object({
  label: z.preprocess((v) => (v === '' || v == null ? undefined : v), trim(80).optional()),
  webhookUrl: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.string().trim().max(400).optional()),
});
const KeyEdit = z.object({ webhookUrl: z.preprocess((v) => (v === '' ? null : v), z.string().trim().max(400).nullable()) });

type Files = Express.Multer.File[] | undefined;
const docsInterceptor = FilesInterceptor('docs', 4, { limits: { fileSize: 8 * 1024 * 1024 } });

/**
 * Businesses of every kind: admin adds one in a form (approved at once, with a login password), or the
 * business applies itself from the partner panel (waits for admin approval like a pharmacy).
 * Website connection: each business can have keys for its own website, plus a SAB KUCH order page.
 */
@Controller()
export class BusinessesController {
  constructor(
    private db: DatabaseService, private passwords: AppPasswordService, private auth: AuthService,
    private storage: StorageService, private rt: RealtimeService, private bank: BankService,
  ) {}

  // ------------------------------------------------------------------ self sign-up (partner panel)
  @Post('register/business')
  @UseInterceptors(docsInterceptor)
  async apply(@UploadedFiles() files: Files, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    const a = parse(Business, body);
    const terms = parse(TermsAcceptance, body);
    if (u.role === 'rider') throw new ConflictException(tt('This number is a rider account. Use a different number for the business.', 'یہ نمبر رائیڈر اکاؤنٹ ہے۔ کاروبار کے لیے الگ نمبر استعمال کریں۔'));
    const pending = await this.db.one(`SELECT id FROM stores WHERE owner_user_id = $1 AND kyc_status = 'pending'`, [u.sub]);
    if (pending) throw new ConflictException(tt('Your application has already been submitted. Wait for the admin\'s decision.', 'آپ کی درخواست پہلے سے جمع ہے۔ ایڈمن کے فیصلے کا انتظار کریں۔'));
    if (!a.ownerCnic) {
      const me = await this.db.one(`SELECT cnic FROM users WHERE id = $1`, [u.sub]);
      if (!me?.cnic) throw new BadRequestException({ message: tt('Enter the owner\'s identity card (CNIC) number', 'مالک کا شناختی کارڈ (CNIC) نمبر لکھیں'), field: 'ownerCnic' });
    }
    const bank = readBank(a, true);
    const docs: string[] = [];
    for (const f of files ?? []) {
      if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(f.mimetype)) {
        throw new BadRequestException(tt('Documents must be photos (JPG/PNG) or PDF only.', 'دستاویزات صرف تصویر (JPG/PNG) یا پی ڈی ایف۔'));
      }
      docs.push(await this.storage.put(`kyc/store/${u.sub}`, f.buffer, f.mimetype));
    }
    const out = await this.db.tx(async (c) => {
      const t = await this.type(c, a);
      const city = await this.city(c, a.citySlug);
      await this.db.query(
        `UPDATE users SET full_name = $2, cnic = COALESCE($3, cnic), city_id = COALESCE(city_id, $4),
           father_name = COALESCE($5, father_name), cnic_expiry = COALESCE($6::date, cnic_expiry), alt_phone = COALESCE($7, alt_phone),
           role = CASE WHEN role::text IN ('super_admin','admin','ops','support','accounts','logistics','marketing') THEN role ELSE 'vendor' END,
           registered_at = COALESCE(registered_at, NOW()), updated_at = NOW() WHERE id = $1`,
        [u.sub, a.ownerName, a.ownerCnic ?? null, city, a.ownerFatherName ?? null, a.ownerCnicExpiry ?? null, a.ownerAltPhone ?? null], c);
      const id = await this.insert(c, u.sub, city, t, a, docs, false);
      await acceptAtSignup(this.db, c, id, u.sub, terms);
      if (bank) await this.bank.save(c, 'store', id, bank, u.sub);
      await this.audit(c, u.sub, 'business.apply', id, null, { ...a, docs: docs.length });
      return { id, city };
    });
    this.rt.emit(`admin:city:${out.city}`, 'admin.application', { kind: 'store', id: out.id, name: a.businessName });
    return { storeId: out.id, status: 'pending', ...(await this.auth.issueTokens(u.sub)) };
  }

  // ------------------------------------------------------------------ admin
  @Perm('people.view') @Get('admin/businesses')
  async list(@Query('type') type?: string, @Query('q') q?: string, @Query('cityId') cityId = '1', @CurrentUser() me?: AuthUser) {
    const r = await this.db.query(
      `SELECT s.id, s.store_name, s.address, s.phone AS business_phone, s.is_verified, s.is_open, s.kyc_status, s.applied_at,
              s.description, s.visit_fee, s.website_url, s.public_code, s.category_ids, s.commission_rate, s.rx_discount_pct::float AS rx_discount_pct, s.service_radius_m,
              s.has_own_riders, s.created_at, s.terms_version, s.terms_accepted_at,
              v.id AS type_id, v.slug AS type_slug, v.name AS type_name, v.kind, v.color, v.icon,
              u.id AS owner_id, u.full_name AS owner_name, u.phone AS owner_phone,
              (SELECT array_agg(c.name ORDER BY c.display_order) FROM categories c WHERE c.id = ANY (s.category_ids)) AS category_names,
              (SELECT count(*) FROM business_api_keys k WHERE k.store_id = s.id AND k.revoked_at IS NULL)::int AS website_keys,
              (SELECT count(*) FROM orders o WHERE o.store_id = s.id AND o.source <> 'app')::int AS website_orders
       FROM stores s JOIN verticals v ON v.id = s.vertical_id JOIN users u ON u.id = s.owner_user_id
       WHERE s.city_id = $1 AND ($2::text IS NULL OR v.slug = $2)
         AND ($3::text IS NULL OR s.store_name ILIKE '%' || $3 || '%' OR ${piiSearchSql(me, 'phone', 'u.phone', '$3')} OR u.full_name ILIKE '%' || $3 || '%')
       ORDER BY s.created_at DESC LIMIT 300`,
      [/^\d+$/.test(cityId) ? Number(cityId) : 1, type || null, q ? String(q).slice(0, 60) : null]);
    return r.rows;
  }

  /** Admin adds any business in one form. Approved at once; the owner logs in with ownerPhone + the password shown. */
  @Perm('people.edit') @Post('admin/businesses')
  async adminCreate(@Body() body: unknown, @CurrentUser() u: AuthUser) {
    const a = parse(AdminBusiness, body);
    const bank = readBank(a, false);
    if (bank && !can(u, 'bank.view')) throw new ForbiddenException(tt('Only admin / accounts can add a bank account.', 'بینک اکاؤنٹ صرف ایڈمن / اکاؤنٹس ڈال سکتے ہیں۔'));
    const out = await this.db.tx(async (c) => {
      const t = await this.type(c, a);
      const city = await this.city(c, a.citySlug);
      const owner = (await this.db.one(
        `INSERT INTO users (phone, full_name, role, city_id, cnic, registered_at) VALUES ($1, $2, 'vendor', $3, $4, NOW())
         ON CONFLICT (phone) DO UPDATE SET full_name = COALESCE(users.full_name, EXCLUDED.full_name),
           cnic = COALESCE(users.cnic, EXCLUDED.cnic), registered_at = COALESCE(users.registered_at, NOW())
         RETURNING id, role::text AS role`, [a.ownerPhone, a.ownerName, city, a.ownerCnic ?? null], c))!;
      if (owner.role === 'rider') throw new ConflictException({ message: tt('This number is a rider account.', 'یہ نمبر رائیڈر اکاؤنٹ ہے۔'), field: 'ownerPhone' });
      await releaseUnverifiedLogin(this.db, c, owner.id);
      if (owner.role === 'customer') await this.db.query(`UPDATE users SET role = 'vendor' WHERE id = $1`, [owner.id], c);
      await this.db.query(
        `UPDATE users SET father_name = COALESCE($2, father_name), cnic_expiry = COALESCE($3::date, cnic_expiry),
           alt_phone = COALESCE($4, alt_phone), signup_source = COALESCE(signup_source, 'office') WHERE id = $1`,
        [owner.id, a.ownerFatherName ?? null, a.ownerCnicExpiry ?? null, a.ownerAltPhone ?? null], c);
      const id = await this.insert(c, owner.id, city, t, a, [], true);
      if (bank) await this.bank.save(c, 'store', id, bank, u.sub);
      await this.audit(c, u.sub, 'business.create', id, null, { name: a.businessName, ownerPhone: a.ownerPhone, type: t.slug });
      return { storeId: id, ownerUserId: owner.id, ownerRole: owner.role };
    });
    let password: string | null = null;
    if (a.makePassword && ['customer', 'vendor'].includes(out.ownerRole)) {
      password = (await this.passwords.setByOffice(out.ownerUserId, u.sub)).password;
    }
    return { ...out, password };
  }

  @Perm('people.edit') @Patch('admin/businesses/:id')
  async adminEdit(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    return this.edit(id, parse(BusinessEdit, body), u.sub);
  }

  /** Different commission for one business (open accounting item: there was no screen for it). */
  @Perm('settings.manage') @Patch('admin/businesses/:id/commission')
  async commission(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    const b = parse(CommissionEdit, body);
    return this.db.tx(async (c) => {
      const before = await this.db.one(`SELECT commission_rate FROM stores WHERE id = $1 FOR UPDATE`, [id], c);
      if (!before) throw new NotFoundException();
      const after = await this.db.one(`UPDATE stores SET commission_rate = $2, updated_at = NOW() WHERE id = $1 RETURNING id, commission_rate`,
        [id, b.commissionRate], c);
      await this.audit(c, u.sub, 'business.commission', id, before, after);
      return after;
    });
  }

  /**
   * The discount this pharmacy agreed to give on every bill (percent off the full medicine rate). Its bill
   * form starts at this percent and cannot go below it; the customer sees it as its own line on the bill.
   */
  @Perm('settings.manage') @Patch('admin/businesses/:id/rx-discount')
  async rxDiscount(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    const b = parse(RxDiscountEdit, body);
    return this.db.tx(async (c) => {
      const before = await this.db.one(
        `SELECT s.rx_discount_pct::float AS rx_discount_pct, v.kind FROM stores s JOIN verticals v ON v.id = s.vertical_id
         WHERE s.id = $1 FOR UPDATE OF s`, [id], c);
      if (!before) throw new NotFoundException();
      if (before.kind !== 'rx') throw new BadRequestException(tt('A discount on the medicine bill is only for pharmacies.', 'دوائی کے بل پر ڈسکاؤنٹ صرف فارمیسی کے لیے ہے۔'));
      const after = await this.db.one(
        `UPDATE stores SET rx_discount_pct = $2, updated_at = NOW() WHERE id = $1 RETURNING id, rx_discount_pct::float AS rx_discount_pct`,
        [id, Math.round(b.rxDiscountPct * 100) / 100], c);
      await this.audit(c, u.sub, 'business.rx_discount', id, { rx_discount_pct: before.rx_discount_pct }, after);
      return after;
    });
  }

  @Perm('people.view') @Get('admin/businesses/:id/connection')
  adminConnection(@Param('id', ParseUUIDPipe) id: string) { return this.connection(id); }

  @Perm('people.edit') @Post('admin/businesses/:id/api-keys')
  adminKey(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    return this.createKey(id, parse(KeyCreate, body), u.sub);
  }

  @Perm('people.edit') @Patch('admin/businesses/:id/api-keys/:keyId')
  adminKeyEdit(@Param('id', ParseUUIDPipe) id: string, @Param('keyId', ParseUUIDPipe) keyId: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    return this.editKey(id, keyId, parse(KeyEdit, body), u.sub);
  }

  @Perm('people.edit') @Delete('admin/businesses/:id/api-keys/:keyId')
  adminRevoke(@Param('id', ParseUUIDPipe) id: string, @Param('keyId', ParseUUIDPipe) keyId: string, @CurrentUser() u: AuthUser) {
    return this.revokeKey(id, keyId, u.sub);
  }

  // ------------------------------------------------------------------ the business itself (partner panel)
  @Roles('vendor') @Patch('my/businesses/:id')
  async myEdit(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    await this.assertOwner(u, id);
    return this.edit(id, parse(BusinessEdit, body), u.sub);
  }

  @Roles('vendor') @Get('my/businesses/:id/connection')
  async myConnection(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    assertStoreAccess(u, id);
    return this.connection(id);
  }

  @Roles('vendor') @Post('my/businesses/:id/api-keys')
  async myKey(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    await this.assertOwner(u, id);
    return this.createKey(id, parse(KeyCreate, body), u.sub);
  }

  @Roles('vendor') @Patch('my/businesses/:id/api-keys/:keyId')
  async myKeyEdit(@Param('id', ParseUUIDPipe) id: string, @Param('keyId', ParseUUIDPipe) keyId: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    await this.assertOwner(u, id);
    return this.editKey(id, keyId, parse(KeyEdit, body), u.sub);
  }

  @Roles('vendor') @Delete('my/businesses/:id/api-keys/:keyId')
  async myRevoke(@Param('id', ParseUUIDPipe) id: string, @Param('keyId', ParseUUIDPipe) keyId: string, @CurrentUser() u: AuthUser) {
    await this.assertOwner(u, id);
    return this.revokeKey(id, keyId, u.sub);
  }

  /** Partner panel catalog: every product, also the ones switched off, with all sizes. */
  @Roles('vendor') @Get('my/businesses/:id/products')
  async myProducts(@Param('id', ParseUUIDPipe) id: string, @Query('q') q: string | undefined, @CurrentUser() u: AuthUser) {
    assertStoreAccess(u, id);
    const r = await this.db.query(
      `SELECT p.id, p.name, p.description, p.category_id, c.name AS category_name, p.is_available, p.is_rx_only, p.image_urls,
              COALESCE(json_agg(json_build_object('id', v.id, 'label', v.label, 'unitType', v.unit_type, 'unitValue', v.unit_value,
                'price', v.price, 'discountPrice', v.discount_price, 'stock', v.stock_quantity, 'trackStock', v.track_stock,
                'isAvailable', v.is_available, 'isDefault', v.is_default) ORDER BY v.display_order) FILTER (WHERE v.id IS NOT NULL), '[]') AS variants
       FROM products p LEFT JOIN categories c ON c.id = p.category_id LEFT JOIN product_variants v ON v.product_id = p.id
       WHERE p.store_id = $1 AND ($2::text IS NULL OR p.search_text LIKE '%' || lower($2) || '%')
       GROUP BY p.id, c.name, c.display_order ORDER BY c.display_order NULLS LAST, p.name LIMIT 500`,
      [id, q ? String(q).slice(0, 60) : null]);
    const cats = await this.db.query(
      // Sub-categories show as "Makeup › Lipstick", right under their parent, so saman can go in the narrowest box.
      `SELECT c.id, CASE WHEN pc.id IS NULL THEN c.name ELSE pc.name || ' › ' || c.name END AS name, c.name_ur, c.parent_id
       FROM categories c JOIN stores s ON s.vertical_id = c.vertical_id LEFT JOIN categories pc ON pc.id = c.parent_id
       WHERE s.id = $1 AND c.is_active AND (pc.id IS NULL OR pc.is_active)
       ORDER BY COALESCE(pc.display_order, c.display_order), COALESCE(pc.id, c.id), c.parent_id IS NOT NULL, c.display_order`, [id]);
    return { products: r.rows, categories: cats.rows };
  }

  /** Switch a whole product on/off, rename it or move it to another category. */
  @Roles('vendor') @Patch('my/products/:productId')
  async myProduct(@Param('productId', ParseUUIDPipe) productId: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    const b = parse(z.object({
      name: trim(200).min(2).optional(),
      categoryId: z.coerce.number().int().nullable().optional(),
      description: nullable(1000),
      isAvailable: z.boolean().optional(),
      imageUrls: z.array(productPhoto).max(6).optional(),   // the shop's own photos and/or internet pictures
    }), body);
    const p = await this.db.one(`SELECT store_id, vertical_id FROM products WHERE id = $1`, [productId]);
    if (!p) throw new NotFoundException();
    assertStoreAccess(u, p.store_id);
    if (b.categoryId != null && !(await this.db.one(`SELECT 1 FROM categories WHERE id = $1 AND vertical_id = $2`, [b.categoryId, p.vertical_id]))) {
      throw new BadRequestException({ message: tt('This category is not this business\'s', 'یہ کیٹیگری اس کاروبار کی نہیں'), field: 'categoryId' });
    }
    return this.db.one(
      `UPDATE products SET name = COALESCE($2, name), category_id = CASE WHEN $3 THEN $4 ELSE category_id END,
         description = CASE WHEN $5 THEN $6 ELSE description END, is_available = COALESCE($7, is_available),
         image_urls = COALESCE($8, image_urls), updated_at = NOW()
       WHERE id = $1 RETURNING id, name, category_id, is_available, image_urls`,
      [productId, b.name ?? null, b.categoryId !== undefined, b.categoryId ?? null, b.description !== undefined, b.description ?? null,
       b.isAvailable ?? null, b.imageUrls ?? null]);
  }

  // ------------------------------------------------------------------ shared
  private async edit(id: string, b: z.infer<typeof BusinessEdit>, actor: string) {
    if (b.categoryIds) await this.checkCategories(id, b.categoryIds);
    return this.db.tx(async (c) => {
      const before = await this.db.one(
        `SELECT category_ids, description, visit_fee, website_url, service_radius_m FROM stores WHERE id = $1 FOR UPDATE`, [id], c);
      if (!before) throw new NotFoundException();
      const after = await this.db.one(
        `UPDATE stores SET category_ids = COALESCE($2, category_ids),
           description = CASE WHEN $3 THEN $4 ELSE description END, visit_fee = CASE WHEN $5 THEN $6 ELSE visit_fee END,
           website_url = CASE WHEN $7 THEN $8 ELSE website_url END, service_radius_m = COALESCE($9, service_radius_m), updated_at = NOW()
         WHERE id = $1 RETURNING id, category_ids, description, visit_fee, website_url, service_radius_m`,
        [id, b.categoryIds ?? null, b.description !== undefined, b.description ?? null, b.visitFee !== undefined, b.visitFee ?? null,
         b.websiteUrl !== undefined, b.websiteUrl ?? null, b.serviceRadiusM ?? null], c);
      await this.audit(c, actor, 'business.update', id, before, after);
      return after;
    });
  }

  private async connection(id: string) {
    const s = await this.db.one(`SELECT id, store_name, public_code, website_url FROM stores WHERE id = $1`, [id]);
    if (!s) throw new NotFoundException();
    if (!s.public_code) {
      s.public_code = await newPublicCode(this.db, s.store_name);
      await this.db.query(`UPDATE stores SET public_code = $2 WHERE id = $1 AND public_code IS NULL`, [id, s.public_code]);
    }
    const keys = await this.db.query(
      `SELECT id, label, key_prefix, webhook_url, created_at, last_used_at, revoked_at FROM business_api_keys
       WHERE store_id = $1 ORDER BY revoked_at NULLS FIRST, created_at DESC`, [id]);
    const recent = await this.db.query(
      `SELECT id, order_number, external_ref, source, status, total_amount, webhook_status, created_at FROM orders
       WHERE store_id = $1 AND source <> 'app' ORDER BY created_at DESC LIMIT 10`, [id]);
    return {
      storeId: id, storeName: s.store_name, publicCode: s.public_code, websiteUrl: s.website_url,
      orderPagePath: `/v1/w/${s.public_code}`, keys: keys.rows, recentOrders: recent.rows,
    };
  }

  private async createKey(storeId: string, b: z.infer<typeof KeyCreate>, actor: string) {
    const webhookUrl = b.webhookUrl ? await assertPublicWebhookUrl(b.webhookUrl) : null;
    return this.db.tx(async (c) => {
      if (!(await this.db.one(`SELECT 1 FROM stores WHERE id = $1`, [storeId], c))) throw new NotFoundException();
      const live = await this.db.one(`SELECT count(*)::int AS n FROM business_api_keys WHERE store_id = $1 AND revoked_at IS NULL`, [storeId], c);
      if (live.n >= 5) throw new BadRequestException(tt('At most 5 keys per business. Switch off an old one.', 'ایک کاروبار کی زیادہ سے زیادہ 5 کیز۔ پرانی بند کریں۔'));
      const k = newApiKey();
      const secret = newWebhookSecret();
      const row = await this.db.one(
        `INSERT INTO business_api_keys (store_id, label, key_prefix, key_hash, webhook_url, webhook_secret, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, label, key_prefix, webhook_url, created_at`,
        [storeId, b.label ?? 'Website', k.prefix, k.hash, webhookUrl, secret, actor], c);
      await this.audit(c, actor, 'business.api_key_create', storeId, null, { keyId: row.id, prefix: k.prefix, webhook: !!webhookUrl });
      // Shown once. Only the hash of the key is kept, so it can't be shown again (make a new one if lost).
      return { ...row, apiKey: k.key, webhookSecret: secret };
    });
  }

  private async editKey(storeId: string, keyId: string, b: z.infer<typeof KeyEdit>, actor: string) {
    const url = b.webhookUrl ? await assertPublicWebhookUrl(b.webhookUrl) : null;
    const row = await this.db.one(
      `UPDATE business_api_keys SET webhook_url = $3 WHERE id = $1 AND store_id = $2 AND revoked_at IS NULL
       RETURNING id, label, key_prefix, webhook_url`, [keyId, storeId, url]);
    if (!row) throw new NotFoundException();
    await this.db.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, after) VALUES ($1,'business.api_key_update','store',$2,$3)`,
      [actor, storeId, { keyId, webhook: !!url }]);
    return row;
  }

  private async revokeKey(storeId: string, keyId: string, actor: string) {
    const row = await this.db.one(
      `UPDATE business_api_keys SET revoked_at = NOW() WHERE id = $1 AND store_id = $2 AND revoked_at IS NULL RETURNING id`, [keyId, storeId]);
    if (!row) throw new NotFoundException();
    await this.db.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, after) VALUES ($1,'business.api_key_revoke','store',$2,$3)`,
      [actor, storeId, { keyId }]);
    return { ok: true };
  }

  private async assertOwner(u: AuthUser, storeId: string) {
    assertStoreAccess(u, storeId);
    if (u.amr === 'mfa') return;
    const s = await this.db.one(
      `SELECT 1 FROM stores s WHERE s.id = $1 AND (s.owner_user_id = $2
         OR EXISTS (SELECT 1 FROM store_staff st WHERE st.store_id = s.id AND st.user_id = $2 AND st.role IN ('owner','manager') AND st.is_active))`,
      [storeId, u.sub]);
    if (!s) throw new ForbiddenException(tt('Only the owner can do this.', 'یہ کام صرف مالک کر سکتا ہے۔'));
  }

  private async type(c: PoolClient, a: { typeId?: number; typeSlug?: string }) {
    const t = await this.db.one(
      `SELECT id, slug, kind FROM verticals WHERE is_active AND (id = $1 OR slug = $2)`, [a.typeId ?? null, a.typeSlug ?? null], c);
    if (!t) throw new BadRequestException({ message: tt('Choose the business type', 'کاروبار کی قسم چنیں'), field: 'typeId' });
    if (t.kind === 'rx') throw new BadRequestException({ message: tt('Use the pharmacy form for a pharmacy.', 'فارمیسی کے لیے فارمیسی والا فارم استعمال کریں۔'), field: 'typeId' });
    return t as { id: number; slug: string; kind: string };
  }

  private async city(c: PoolClient, slug: string): Promise<number> {
    const r = await this.db.one(`SELECT id FROM cities WHERE slug = $1 AND is_active`, [slug], c);
    if (!r) throw new BadRequestException(tt('This city is not included yet', 'یہ شہر ابھی شامل نہیں'));
    return r.id;
  }

  private async checkCategories(storeId: string | null, catIds: number[], verticalId?: number) {
    if (!catIds.length) return;
    const r = await this.db.one(
      `SELECT count(*)::int AS n FROM categories c
       WHERE c.id = ANY ($1::int[]) AND c.vertical_id = COALESCE($2, (SELECT vertical_id FROM stores WHERE id = $3))`,
      [catIds, verticalId ?? null, storeId]);
    if (r.n !== new Set(catIds).size) throw new BadRequestException({ message: tt('This job type is not this business\'s', 'کام کی قسم اس کاروبار کی نہیں'), field: 'categoryIds' });
  }

  private async insert(c: PoolClient, ownerId: string, city: number, t: { id: number; kind: string },
                       a: z.infer<typeof Business>, docs: string[], approved: boolean): Promise<string> {
    await this.checkCategories(null, a.categoryIds, t.id);
    const code = await newPublicCode(this.db, a.businessName, c);
    const s = await this.db.one(
      `INSERT INTO stores (owner_user_id, vertical_id, city_id, zone_id, store_name, license_or_reg_no, doc_urls, phone,
          address, location, is_24_hours, has_own_riders, is_verified, is_open, kyc_status, applied_at,
          category_ids, description, visit_fee, website_url, service_radius_m, public_code, whatsapp_phone, ntn_no, timings_text)
       VALUES ($1,$2,$3,(SELECT id FROM zones WHERE ST_Covers(boundary, ST_SetSRID(ST_MakePoint($10,$11),4326)::geography) LIMIT 1),
          $4,$5,$6,$7,$8,ST_SetSRID(ST_MakePoint($10,$11),4326)::geography,$9,$12,$13,$13,$14,NOW(),
          $15,$16,$17,$18,$19,$20,$21,$22,$23)
       RETURNING id`,
      [ownerId, t.id, city, a.businessName, a.regNo ?? null, docs, a.businessPhone ?? null, a.address, a.is24Hours,
       a.lng, a.lat, t.kind === 'service' ? false : a.hasOwnRiders, approved, approved ? 'approved' : 'pending',
       a.categoryIds, a.description ?? null, a.visitFee ?? null, a.websiteUrl ?? null, a.serviceRadiusM, code,
       a.whatsappPhone ?? null, a.ntnNo ?? null, a.timingsText ?? null], c);
    await this.db.query(
      `INSERT INTO store_staff (store_id, user_id, role) VALUES ($1,$2,'owner') ON CONFLICT DO NOTHING`, [s.id, ownerId], c);
    if (approved) await this.db.query(`INSERT INTO wallets (owner_type, owner_id) VALUES ('store', $1) ON CONFLICT DO NOTHING`, [s.id], c);
    return s.id;
  }

  private audit(c: PoolClient, actor: string, action: string, id: string, before: unknown, after: unknown) {
    return this.db.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, before, after) VALUES ($1,$2,'store',$3,$4,$5)`,
      [actor, action, id, scrubPii(before), scrubPii(after)], c);
  }
}
