import { BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { productPhoto } from '../photos/product-photos.controller';
import { pageNo } from '../../common/paging';
import { assertStoreAccess } from '../../common/auth/auth.guard';
import { assertStoreKind } from '../../common/auth/store-kind';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Public, Roles } from '../../common/auth/decorators';
import { DatabaseService } from '../../database/database.service';
import { RealtimeService } from '../realtime/realtime.service';
import { t as tt } from '../../common/i18n';

const UNIT_TYPES = ['piece', 'pack', 'strip', 'box', 'bottle', 'tube', 'dozen', 'kg', 'gram', 'liter', 'ml'] as const;

const Variant = z.object({
  label: z.string().max(60),                    // '500 g', '1 kg', 'Strip of 10'
  unitType: z.enum(UNIT_TYPES),
  unitValue: z.number().positive(),
  price: z.number().positive(tt('Enter a price above 0', 'قیمت 0 سے زیادہ لکھیں')), // 0 would make the item free by mistake
  discountPrice: z.number().positive().nullable().optional(),
  stockQuantity: z.number().int().nonnegative().default(0),
  skuBarcode: z.string().optional(),
  isDefault: z.boolean().default(false),
});
const CreateProduct = z.object({
  name: z.string().min(2).max(200),
  categoryId: z.number().int().optional(),
  masterProductId: z.string().uuid().optional(),
  description: z.string().optional(),
  imageUrls: z.array(productPhoto).max(6).default([]),   // uploaded photos or internet pictures
  isRxOnly: z.boolean().default(false),
  // No size yet = no rate: the item still shows, as "qeemat poochein" (the customer asks the shop).
  variants: z.array(Variant).max(10).default([]),
});

@Controller()
export class CatalogController {
  constructor(private db: DatabaseService, private rt: RealtimeService) {}

  /** Customer: browse a store's catalog, each product with its unit/weight variants. */
  @Public() @Get('stores/:storeId/products')
  async list(@Param('storeId', ParseUUIDPipe) storeId: string,
             @Query('categoryId') categoryId?: string, @Query('q') q?: string,
             @Query('page') page = '1') {
    const limit = 30, offset = (pageNo(page) - 1) * limit;
    const r = await this.db.query(
      `SELECT p.id, p.name, p.image_urls, p.category_id, p.is_rx_only,
              COALESCE(json_agg(json_build_object(
                'id', v.id, 'label', v.label, 'unitType', v.unit_type, 'unitValue', v.unit_value,
                'price', v.price, 'discountPrice', v.discount_price,
                'inStock', (NOT v.track_stock OR v.stock_quantity > 0), 'isDefault', v.is_default
              ) ORDER BY v.display_order) FILTER (WHERE v.id IS NOT NULL), '[]') AS variants
       FROM products p LEFT JOIN product_variants v ON v.product_id = p.id AND v.is_available
       WHERE p.store_id = $1 AND p.is_available
         -- A shop the admin has not checked yet shows nothing to the public.
         AND EXISTS (SELECT 1 FROM stores st WHERE st.id = p.store_id AND st.is_verified)
         -- An item with sizes shows while one size is on; an item with no size at all is "qeemat poochein".
         AND (v.id IS NOT NULL OR NOT EXISTS (SELECT 1 FROM product_variants x WHERE x.product_id = p.id))
         AND ($2::int IS NULL OR p.category_id = $2)
         AND ($3::text IS NULL OR p.search_text % lower($3) OR p.search_text LIKE '%' || lower($3) || '%')
       GROUP BY p.id
       ORDER BY ${q ? 'similarity(p.search_text, lower($3)) DESC,' : ''} p.name
       LIMIT ${limit} OFFSET ${offset}`,
      [storeId, categoryId && /^\d+$/.test(categoryId) ? Number(categoryId) : null, q ? String(q).slice(0, 100) : null]);
    return r.rows;
  }

  /** Vendor: add product with variants (e.g. Tomatoes: 250 g / 500 g / 1 kg). */
  @Roles('vendor') @Post('stores/:storeId/products')
  async create(@Param('storeId', ParseUUIDPipe) storeId: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    assertStoreAccess(u, storeId);
    await assertStoreKind(this.db, storeId, ['rx', 'shop']); // a plumber or electrician has no items to sell
    const b = CreateProduct.parse(body);
    // A food shop's item can't go into a pharmacy or plastic category (it would show in the wrong place for customers).
    if (b.categoryId != null && !(await this.db.one(
      `SELECT 1 FROM categories c JOIN stores s ON s.vertical_id = c.vertical_id WHERE c.id = $1 AND s.id = $2`, [b.categoryId, storeId]))) {
      throw new BadRequestException({ message: tt('This category is not this business\'s', 'یہ کیٹیگری اس کاروبار کی نہیں'), field: 'categoryId' });
    }
    return this.db.tx(async (c) => {
      const p = await this.db.one(
        `INSERT INTO products (store_id, vertical_id, category_id, master_product_id, name, description, image_urls, is_rx_only)
         SELECT $1, s.vertical_id, $2, $3, $4, $5, $6, $7 FROM stores s WHERE s.id = $1 RETURNING id`,
        [storeId, b.categoryId ?? null, b.masterProductId ?? null, b.name, b.description ?? null, b.imageUrls, b.isRxOnly], c);
      for (const [i, v] of b.variants.entries()) {
        await this.db.query(
          `INSERT INTO product_variants (product_id, label, unit_type, unit_value, price, discount_price,
                                         stock_quantity, sku_barcode, is_default, display_order)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
          [p.id, v.label, v.unitType, v.unitValue, v.price, v.discountPrice ?? null, v.stockQuantity,
           v.skuBarcode ?? null, v.isDefault || i === 0, i + 1], c);
      }
      return p;
    });
  }

  /** Vendor: quick stock / price edit from the panel or a barcode scanner. */
  @Roles('vendor') @Patch('variants/:variantId')
  async updateVariant(@Param('variantId', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    const b = z.object({
      price: z.number().positive(tt('Enter a price above 0', 'قیمت 0 سے زیادہ لکھیں')).optional(),
      discountPrice: z.number().positive().nullable().optional(),
      stockDelta: z.number().int().optional(),
      isAvailable: z.boolean().optional(),
    }).parse(body);
    return this.db.tx(async (c) => {
      const v = await this.db.one(
        `SELECT v.id, p.store_id FROM product_variants v JOIN products p ON p.id = v.product_id WHERE v.id = $1 FOR UPDATE`, [id], c);
      if (!v) return null;
      assertStoreAccess(u, v.store_id);
      const out = await this.db.one(
        `UPDATE product_variants SET
           price = COALESCE($2, price),
           discount_price = CASE WHEN $3 THEN $4 ELSE discount_price END,
           stock_quantity = GREATEST(0, stock_quantity + COALESCE($5, 0)),
           is_available = COALESCE($6, is_available), updated_at = NOW()
         WHERE id = $1 RETURNING id, stock_quantity, is_available`,
        [id, b.price ?? null, b.discountPrice !== undefined, b.discountPrice ?? null, b.stockDelta ?? null, b.isAvailable ?? null], c);
      if (b.stockDelta) {
        await this.db.query(
          `INSERT INTO inventory_movements (variant_id, delta, reason, actor_user_id) VALUES ($1,$2,'manual_adjust',$3)`,
          [id, b.stockDelta, u.sub], c);
      }
      this.rt.toStore(v.store_id, 'stock.updated',
        { variantId: id, stock: out.stock_quantity, isAvailable: out.is_available });
      return out;
    });
  }
}
