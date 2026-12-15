import { BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Perm, Public } from '../../common/auth/decorators';
import { DatabaseService } from '../../database/database.service';
import { anyWord, color, icon, lat, lng, money, optional, nullable, parse, slugify, trim, words } from './platform.util';
import { t as tt } from '../../common/i18n';

const Category = z.object({
  name: trim(100).min(2, tt('Enter the type name', 'قسم کا نام لکھیں')),
  /** Set = a sub-category (box inside a box), e.g. "Lipstick" inside "Makeup". */
  parentId: z.coerce.number().int().positive().optional(),
  nameUr: optional(80),
  icon,
  description: optional(500),
  keywords: optional(300),
  visitFee: z.preprocess((v) => (v === '' ? null : v), money.nullable().optional()),
  displayOrder: z.coerce.number().int().min(1).max(999).optional(),
});

/** One form in the admin panel = one new kind of business in the app. */
const TypeCreate = z.object({
  name: trim(100).min(2, tt('Enter the business name', 'کاروبار کا نام لکھیں')),
  nameUr: optional(80),
  slug: optional(50),
  kind: z.enum(['shop', 'service']),
  tagline: optional(160),
  taglineUr: optional(160),
  description: optional(1000),
  icon,
  color,
  keywords: optional(500),
  providerLabel: optional(40),
  commissionType: z.enum(['percent', 'fixed']).default('percent'),
  commissionRate: z.coerce.number().min(0).max(50).default(10),
  commissionFixed: money.default(0),
  visitFee: money.default(0),
  minOrderAmount: money.default(0),
  searchRadiusM: z.coerce.number().int().min(500).max(50000).default(10000),
  displayOrder: z.coerce.number().int().min(1).max(999).optional(),
  cityId: z.coerce.number().int().default(1),
  /** Show to customers in this city at once (else switch on later). */
  activeInCity: z.boolean().default(false),
  categories: z.array(Category).max(40).default([]),
});

const TypeEdit = z.object({
  name: trim(100).min(2).optional(),
  nameUr: nullable(80),
  tagline: nullable(160),
  taglineUr: nullable(160),
  description: nullable(1000),
  icon,
  color,
  keywords: nullable(500),
  providerLabel: nullable(40),
  commissionType: z.enum(['percent', 'fixed']).optional(),
  commissionRate: z.coerce.number().min(0).max(50).optional(),
  commissionFixed: money.optional(),
  visitFee: money.optional(),
  displayOrder: z.coerce.number().int().min(1).max(999).optional(),
  /** Off everywhere (all cities) without deleting anything. */
  isActive: z.boolean().optional(),
});

const CategoryEdit = Category.omit({ parentId: true }).partial().extend({
  nameUr: nullable(80), description: nullable(500), keywords: nullable(300), isActive: z.boolean().optional(),
});

const Search = z.object({
  q: trim(100).min(1),
  cityId: z.coerce.number().int().default(1),
  lat: lat.optional(), lng: lng.optional(),
});

const Browse = z.object({
  type: trim(60),                                     // business type slug
  categoryId: z.coerce.number().int().optional(),
  lat, lng,
  limit: z.coerce.number().int().min(1).max(60).default(40),
});

const Nearby = z.object({
  type: trim(60),                                     // business type slug
  categoryId: z.coerce.number().int().optional(),
  lat, lng,
  radiusM: z.coerce.number().int().min(500).max(50000).optional(),
});

const TYPE_COLS = `v.id, v.name, v.name_ur, v.slug, v.kind, v.default_flow, v.requires_prescription, v.icon, v.icon_url, v.color,
  v.tagline, v.tagline_ur, v.description, v.provider_label, v.visit_fee, v.display_order`;
/** Top-level categories of a business type, each with its own sub-categories ("children") for the box tiles in the app. */
const CATS = (alias = 'v') => `COALESCE((SELECT json_agg(json_build_object('id', c.id, 'name', c.name, 'name_ur', c.name_ur, 'slug', c.slug,
    'icon', c.icon, 'image_url', c.image_url, 'visit_fee', COALESCE(c.visit_fee, ${alias}.visit_fee),
    'children', COALESCE((SELECT json_agg(json_build_object('id', k.id, 'name', k.name, 'name_ur', k.name_ur, 'slug', k.slug,
        'icon', k.icon, 'image_url', k.image_url, 'visit_fee', COALESCE(k.visit_fee, c.visit_fee, ${alias}.visit_fee))
        ORDER BY k.display_order, k.name) FROM categories k WHERE k.parent_id = c.id AND k.is_active), '[]'::json))
    ORDER BY c.display_order, c.name)
  FROM categories c WHERE c.vertical_id = ${alias}.id AND c.is_active AND c.parent_id IS NULL), '[]'::json)`;

/** The category itself, its parent and its sub-categories: a shop that sells "Makeup" also shows under "Lipstick" and back. */
const CAT_FAMILY = (param: string) => `ARRAY(SELECT f.id FROM categories f
    WHERE f.id = ${param} OR f.parent_id = ${param} OR f.id = (SELECT g.parent_id FROM categories g WHERE g.id = ${param}))`;
/** The category and its sub-categories (for products, which sit in the narrowest one). */
const CAT_DOWN = (param: string) => `ARRAY(SELECT f.id FROM categories f WHERE f.id = ${param} OR f.parent_id = ${param})`;

/**
 * SAB KUCH as a platform: any kind of business (dukaan) or service (mistri, mechanic) is a "business type".
 * The admin adds one from a form and switches it on per city; the apps read this list, so no new code is needed.
 */
@Controller()
export class BusinessTypesController {
  constructor(private db: DatabaseService) {}

  // ------------------------------------------------------------------ public (apps)
  /**
   * GET /business-types?cityId=1 : what customers in the city see on the home screen, with sub-types.
   * ?forRegistration=1 : every type that takes sign-ups (also ones not yet live in the city).
   */
  @Public() @Get('business-types')
  async list(@Query('cityId') cityId = '1', @Query('forRegistration') forReg?: string) {
    const city = /^\d+$/.test(cityId) ? Number(cityId) : 1;
    const r = await this.db.query(
      `SELECT ${TYPE_COLS}, cv.min_order_amount, cv.search_radius_m, COALESCE(cv.is_active, FALSE) AS live, ${CATS()} AS categories
       FROM verticals v LEFT JOIN city_verticals cv ON cv.vertical_id = v.id AND cv.city_id = $1
       WHERE v.is_active AND (${forReg === '1' ? "v.kind <> 'rx'" : 'cv.is_active'})
       ORDER BY v.display_order, v.name`, [city]);
    return r.rows;
  }

  @Public() @Get('business-types/:slug')
  async one(@Param('slug') slug: string, @Query('cityId') cityId = '1') {
    const city = /^\d+$/.test(cityId) ? Number(cityId) : 1;
    const t = await this.db.one(
      `SELECT ${TYPE_COLS}, cv.min_order_amount, cv.search_radius_m, COALESCE(cv.is_active, FALSE) AS live, ${CATS()} AS categories
       FROM verticals v LEFT JOIN city_verticals cv ON cv.vertical_id = v.id AND cv.city_id = $2
       WHERE v.slug = $1 AND v.is_active`, [String(slug).slice(0, 60), city]);
    if (!t) throw new NotFoundException(tt('This business was not found', 'یہ کاروبار نہیں ملا'));
    return t;
  }

  /**
   * GET /search?q=plumber&cityId=1&lat&lng : one box at the top of the app finds business types, their
   * sub-types, shops / providers and products. Pharmacy medicines stay in the prescription flow, so they are
   * not listed here (searching "dawai" finds the Pharmacy tile).
   */
  @Public() @Get('search')
  async search(@Query() raw: unknown) {
    const p = parse(Search, raw);
    const ws = words(p.q);
    if (!ws.length) return { types: [], categories: [], businesses: [], products: [] };
    const near = p.lat != null && p.lng != null;
    const match = anyWord;
    const live = `JOIN city_verticals cv ON cv.vertical_id = v.id AND cv.city_id = $1 AND cv.is_active`;
    const types = await this.db.query(
      `SELECT ${TYPE_COLS} FROM verticals v ${live}
       WHERE v.is_active AND (${match(`lower(v.name || ' ' || COALESCE(v.name_ur,'') || ' ' || COALESCE(v.keywords,'') || ' ' || COALESCE(v.tagline,''))`)}
              OR v.name_ur LIKE '%' || $3 || '%')
       ORDER BY v.display_order LIMIT 8`, [p.cityId, ws, p.q]);
    const categories = await this.db.query(
      `SELECT c.id, c.name, c.name_ur, c.icon, COALESCE(c.visit_fee, v.visit_fee) AS visit_fee,
              v.slug AS type_slug, v.name AS type_name, v.kind, v.color
       FROM categories c JOIN verticals v ON v.id = c.vertical_id AND v.is_active ${live}
       WHERE c.is_active AND (${match(`lower(c.name || ' ' || COALESCE(c.name_ur,'') || ' ' || COALESCE(c.keywords,''))`)}
              OR c.name_ur LIKE '%' || $3 || '%')
       ORDER BY v.display_order, c.display_order LIMIT 12`, [p.cityId, ws, p.q]);
    const dist = near ? `ST_Distance(s.location, ST_SetSRID(ST_MakePoint($4::float8, $3::float8), 4326)::geography)::int` : 'NULL::int';
    const pt = near ? [p.lat, p.lng] : [];
    const businesses = await this.db.query(
      `SELECT s.id, partner_alias(s.id) AS store_name, s.description, s.is_open, s.rating_avg, ${dist} AS distance_m,
              v.slug AS type_slug, v.name AS type_name, v.kind, v.color, v.icon
       FROM stores s JOIN verticals v ON v.id = s.vertical_id AND v.is_active ${live}
       WHERE s.is_verified AND v.kind <> 'rx'
         AND ${match(`lower(COALESCE(s.description,'') || ' ' || COALESCE((SELECT string_agg(c.name || ' ' ||
               COALESCE(c.name_ur,'') || ' ' || COALESCE(c.keywords,''), ' ') FROM categories c WHERE c.id = ANY (s.category_ids)), ''))`)}
       ORDER BY s.is_open DESC, ${near ? 'distance_m' : 's.rating_avg DESC NULLS LAST'} LIMIT 15`, [p.cityId, ws, ...pt]);
    const products = await this.db.query(
      `SELECT p.id, p.name, p.image_urls, s.id AS store_id, partner_alias(s.id) AS store_name, s.is_open, ${dist} AS distance_m,
              v.slug AS type_slug, v.color,
              (SELECT COALESCE(pv.discount_price, pv.price) FROM product_variants pv
                WHERE pv.product_id = p.id AND pv.is_available ORDER BY pv.is_default DESC, pv.display_order LIMIT 1) AS price
       FROM products p JOIN stores s ON s.id = p.store_id AND s.is_verified
       JOIN verticals v ON v.id = s.vertical_id AND v.is_active AND v.kind = 'shop' ${live}
       WHERE p.is_available AND NOT p.is_rx_only AND ${match('p.search_text')}
         AND (EXISTS (SELECT 1 FROM product_variants x WHERE x.product_id = p.id AND x.is_available) OR NOT EXISTS (SELECT 1 FROM product_variants x WHERE x.product_id = p.id))
       ORDER BY s.is_open DESC, ${near ? 'distance_m,' : ''} p.name LIMIT 30`, [p.cityId, ws, ...pt]);
    return { types: types.rows, categories: categories.rows, businesses: businesses.rows, products: products.rows };
  }

  /** GET /businesses/nearby?type=home-services&categoryId=14&lat&lng : shops or providers, open ones first. */
  @Public() @Get('businesses/nearby')
  async nearby(@Query() raw: unknown) {
    const p = parse(Nearby, raw);
    const r = await this.db.query(
      `WITH pt AS (SELECT ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography AS g)
       SELECT s.id, partner_alias(s.id) AS store_name, s.description, s.is_open, s.rating_avg, s.rating_count, s.has_own_riders,
              s.category_ids, ST_Distance(s.location, pt.g)::int AS distance_m,
              COALESCE(s.visit_fee, (SELECT c.visit_fee FROM categories c WHERE c.id = $4), v.visit_fee) AS visit_fee,
              (SELECT array_agg(c.name ORDER BY c.display_order) FROM categories c WHERE c.id = ANY (s.category_ids)) AS category_names
       FROM pt, stores s JOIN verticals v ON v.id = s.vertical_id AND v.is_active
       JOIN city_verticals cv ON cv.city_id = s.city_id AND cv.vertical_id = s.vertical_id AND cv.is_active
       WHERE v.slug = $1 AND s.is_verified
         AND ($4::int IS NULL OR s.category_ids && ${CAT_FAMILY('$4')} OR s.category_ids = '{}')
         AND ST_DWithin(s.location, pt.g, LEAST(COALESCE($5, cv.search_radius_m), GREATEST(s.service_radius_m, cv.search_radius_m)))
       ORDER BY s.is_open DESC, distance_m LIMIT 50`,
      [p.type, p.lng, p.lat, p.categoryId ?? null, p.radiusM ?? null]);
    return r.rows;
  }

  /**
   * GET /products/browse?type=grocery&categoryId=12&lat&lng : saman from the nearby shops of one business type (and one
   * category with its sub-categories), like a big store's shelf. Each item says which shop sells it, so a tap opens that shop.
   */
  @Public() @Get('products/browse')
  async browse(@Query() raw: unknown) {
    const p = parse(Browse, raw);
    const r = await this.db.query(
      `WITH pt AS (SELECT ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography AS g)
       SELECT p.id, p.name, p.image_urls, p.category_id, s.id AS store_id, partner_alias(s.id) AS store_name, s.is_open,
              ST_Distance(s.location, pt.g)::int AS distance_m, v.slug AS type_slug, v.color,
              (SELECT COALESCE(pv.discount_price, pv.price) FROM product_variants pv
                WHERE pv.product_id = p.id AND pv.is_available ORDER BY pv.is_default DESC, pv.display_order LIMIT 1) AS price,
              (SELECT pv.price FROM product_variants pv
                WHERE pv.product_id = p.id AND pv.is_available ORDER BY pv.is_default DESC, pv.display_order LIMIT 1) AS list_price
       FROM pt, products p JOIN stores s ON s.id = p.store_id AND s.is_verified
       JOIN verticals v ON v.id = s.vertical_id AND v.is_active AND v.kind = 'shop'
       JOIN city_verticals cv ON cv.city_id = s.city_id AND cv.vertical_id = s.vertical_id AND cv.is_active
       WHERE v.slug = $1 AND p.is_available AND NOT p.is_rx_only
         AND (EXISTS (SELECT 1 FROM product_variants x WHERE x.product_id = p.id AND x.is_available) OR NOT EXISTS (SELECT 1 FROM product_variants x WHERE x.product_id = p.id))
         AND ($4::int IS NULL OR p.category_id = ANY (${CAT_DOWN('$4')}))
         AND ST_DWithin(s.location, pt.g, GREATEST(s.service_radius_m, cv.search_radius_m))
       ORDER BY s.is_open DESC, distance_m, p.name LIMIT $5`,
      [p.type, p.lng, p.lat, p.categoryId ?? null, p.limit]);
    return r.rows;
  }

  /** GET /businesses/:id : the shop / provider page (details, its sub-types, product categories). */
  @Public() @Get('businesses/:id')
  async business(@Param('id') id: string) {
    if (!/^[0-9a-f-]{36}$/i.test(id)) throw new NotFoundException();
    const s = await this.db.one(
      `SELECT s.id, partner_alias(s.id) AS store_name, s.description, s.is_open, s.rating_avg, s.rating_count, s.has_own_riders,
              s.opening_hours, s.is_24_hours,
              COALESCE(s.visit_fee, v.visit_fee) AS visit_fee, s.category_ids,
              v.id AS type_id, v.slug AS type_slug, v.name AS type_name, v.name_ur AS type_name_ur, v.kind, v.color, v.icon,
              cv.min_order_amount,
              COALESCE((SELECT json_agg(json_build_object('id', c.id, 'name', c.name, 'name_ur', c.name_ur, 'icon', c.icon,
                         'visit_fee', COALESCE(c.visit_fee, v.visit_fee)) ORDER BY c.display_order)
                FROM categories c WHERE c.id = ANY (s.category_ids)), '[]'::json) AS services,
              COALESCE((SELECT json_agg(x ORDER BY x.display_order) FROM (
                  SELECT DISTINCT c.id, c.name, c.name_ur, c.icon, c.display_order FROM products p JOIN categories c ON c.id = p.category_id
                  WHERE p.store_id = s.id AND p.is_available) x), '[]'::json) AS product_categories
       FROM stores s JOIN verticals v ON v.id = s.vertical_id
       LEFT JOIN city_verticals cv ON cv.city_id = s.city_id AND cv.vertical_id = s.vertical_id
       WHERE s.id = $1 AND s.is_verified`, [id]);
    if (!s) throw new NotFoundException(tt('This shop was not found', 'یہ دکان نہیں ملی'));
    return s;
  }

  // ------------------------------------------------------------------ admin
  /** All business types with their status in the city, commission and how many businesses each has. */
  @Perm('settings.manage') @Get('admin/business-types')
  async adminList(@Query('cityId') cityId = '1') {
    const city = /^\d+$/.test(cityId) ? Number(cityId) : 1;
    const r = await this.db.query(
      `SELECT v.*, cv.is_active AS city_active, cv.search_radius_m, cv.commission_rate AS city_commission_rate,
              cv.min_order_amount, cv.launched_at,
              (SELECT count(*) FROM stores s WHERE s.vertical_id = v.id AND s.city_id = $1 AND s.is_verified)::int AS businesses,
              (SELECT count(*) FROM stores s WHERE s.vertical_id = v.id AND s.city_id = $1 AND s.kyc_status = 'pending')::int AS pending,
              COALESCE((SELECT json_agg(json_build_object('id', c.id, 'name', c.name, 'name_ur', c.name_ur, 'icon', c.icon, 'slug', c.slug,
                  'visit_fee', c.visit_fee, 'keywords', c.keywords, 'is_active', c.is_active, 'display_order', c.display_order,
                  'children', COALESCE((SELECT json_agg(json_build_object('id', k.id, 'name', k.name, 'name_ur', k.name_ur, 'icon', k.icon,
                      'slug', k.slug, 'visit_fee', k.visit_fee, 'keywords', k.keywords, 'is_active', k.is_active,
                      'display_order', k.display_order, 'parent_id', k.parent_id) ORDER BY k.display_order, k.name)
                    FROM categories k WHERE k.parent_id = c.id), '[]'::json))
                  ORDER BY c.display_order, c.name) FROM categories c WHERE c.vertical_id = v.id AND c.parent_id IS NULL), '[]'::json) AS categories
       FROM verticals v LEFT JOIN city_verticals cv ON cv.vertical_id = v.id AND cv.city_id = $1
       ORDER BY v.display_order, v.name`, [city]);
    return r.rows;
  }

  @Perm('settings.manage') @Post('admin/business-types')
  async create(@Body() body: unknown, @CurrentUser() u: AuthUser) {
    const b = parse(TypeCreate, body);
    const slug = slugify(b.slug || b.name);
    if (slug.length < 2) throw new BadRequestException({ message: tt('Also write the name in English letters (for the slug)', 'نام انگریزی حروف میں بھی لکھیں (slug کے لیے)'), field: 'name' });
    return this.db.tx(async (c) => {
      if (await this.db.one(`SELECT 1 FROM verticals WHERE slug = $1`, [slug], c)) {
        throw new ConflictException({ message: tt('A business with this name already exists', 'اس نام کا کاروبار پہلے سے ہے'), field: 'name' });
      }
      const city = await this.db.one(`SELECT id FROM cities WHERE id = $1`, [b.cityId], c);
      if (!city) throw new BadRequestException(tt('City not found', 'شہر نہیں ملا'));
      const v = await this.db.one(
        `INSERT INTO verticals (name, slug, default_flow, requires_prescription, is_active, display_order, default_commission_rate,
            kind, name_ur, tagline, description, icon, color, keywords, provider_label, commission_type, commission_fixed, visit_fee, created_by, tagline_ur)
         VALUES ($1,$2,'direct_cart',FALSE,TRUE,COALESCE($3,(SELECT COALESCE(max(display_order),0)+1 FROM verticals)),$4,
            $5,$6,$7,$8,COALESCE($9,'store'),COALESCE($10,'#E4572E'),$11,$12,$13,$14,$15,$16,$17)
         RETURNING *`,
        [b.name, slug, b.displayOrder ?? null, b.commissionRate, b.kind, b.nameUr ?? null, b.tagline ?? null, b.description ?? null,
         b.icon ?? null, b.color ?? null, b.keywords ?? null, b.providerLabel ?? (b.kind === 'service' ? 'Provider' : 'Shop'),
         b.commissionType, b.commissionFixed, b.visitFee, u.sub, b.taglineUr ?? null], c);
      await this.db.query(
        `INSERT INTO city_verticals (city_id, vertical_id, is_active, search_radius_m, min_order_amount, launched_at, updated_by)
         VALUES ($1,$2,$3,$4,$5,CASE WHEN $3 THEN NOW() END,$6)`,
        [b.cityId, v.id, b.activeInCity, b.searchRadiusM, b.minOrderAmount, u.sub], c);
      for (const [i, cat] of b.categories.entries()) await this.insertCategory(c, v.id, cat, i + 1);
      await this.audit(c, u.sub, 'business_type.create', String(v.id), null, { ...b });
      return v;
    });
  }

  @Perm('settings.manage') @Patch('admin/business-types/:id')
  async edit(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    const b = parse(TypeEdit, body);
    return this.db.tx(async (c) => {
      const before = await this.db.one(`SELECT * FROM verticals WHERE id = $1 FOR UPDATE`, [id], c);
      if (!before) throw new NotFoundException();
      // Pharmacy keeps its prescription flow and percent commission exactly as before.
      if (before.kind === 'rx' && (b.commissionType === 'fixed')) {
        throw new BadRequestException(tt('Pharmacy commission stays a percent', 'فارمیسی کا کمیشن فیصد ہی رہے گا'));
      }
      const set: string[] = [], vals: unknown[] = [id];
      const put = (col: string, v: unknown) => { if (v !== undefined) { vals.push(v); set.push(`${col} = $${vals.length}`); } };
      put('name', b.name); put('name_ur', b.nameUr); put('tagline', b.tagline); put('tagline_ur', b.taglineUr); put('description', b.description);
      put('icon', b.icon); put('color', b.color); put('keywords', b.keywords); put('provider_label', b.providerLabel);
      put('commission_type', b.commissionType); put('default_commission_rate', b.commissionRate);
      put('commission_fixed', b.commissionFixed); put('visit_fee', b.visitFee); put('display_order', b.displayOrder);
      put('is_active', b.isActive);
      if (!set.length) return before;
      const after = await this.db.one(`UPDATE verticals SET ${set.join(', ')} WHERE id = $1 RETURNING *`, vals, c);
      await this.audit(c, u.sub, 'business_type.update', String(id), before, after);
      return after;
    });
  }

  @Perm('settings.manage') @Post('admin/business-types/:id/categories')
  async addCategory(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    const b = parse(Category, body);
    return this.db.tx(async (c) => {
      if (!(await this.db.one(`SELECT 1 FROM verticals WHERE id = $1`, [id], c))) throw new NotFoundException();
      const row = await this.insertCategory(c, id, b, b.displayOrder);
      await this.audit(c, u.sub, 'category.create', String(row.id), null, b);
      return row;
    });
  }

  @Perm('settings.manage') @Patch('admin/categories/:id')
  async editCategory(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    const b = parse(CategoryEdit, body);
    return this.db.tx(async (c) => {
      const before = await this.db.one(`SELECT * FROM categories WHERE id = $1 FOR UPDATE`, [id], c);
      if (!before) throw new NotFoundException();
      const after = await this.db.one(
        `UPDATE categories SET name = COALESCE($2, name), name_ur = CASE WHEN $3 THEN $4 ELSE name_ur END,
           icon = COALESCE($5, icon), description = CASE WHEN $6 THEN $7 ELSE description END,
           keywords = CASE WHEN $8 THEN $9 ELSE keywords END, visit_fee = CASE WHEN $10 THEN $11 ELSE visit_fee END,
           display_order = COALESCE($12, display_order), is_active = COALESCE($13, is_active)
         WHERE id = $1 RETURNING *`,
        [id, b.name ?? null, b.nameUr !== undefined, b.nameUr ?? null, b.icon ?? null, b.description !== undefined, b.description ?? null,
         b.keywords !== undefined, b.keywords ?? null, b.visitFee !== undefined, b.visitFee ?? null, b.displayOrder ?? null,
         b.isActive ?? null], c);
      await this.audit(c, u.sub, 'category.update', String(id), before, after);
      return after;
    });
  }

  private async insertCategory(c: PoolClient, verticalId: number, cat: z.infer<typeof Category>, order?: number) {
    if (cat.parentId != null) {
      // Two levels only (box, and boxes inside it), and the parent must belong to the same business type.
      const parent = await this.db.one(`SELECT parent_id FROM categories WHERE id = $1 AND vertical_id = $2`, [cat.parentId, verticalId], c);
      if (!parent) throw new BadRequestException({ message: tt('Parent type not found', 'اوپر والی قسم نہیں ملی'), field: 'parentId' });
      if (parent.parent_id != null) throw new BadRequestException({ message: tt('Only one more level can be made inside a type', 'قسم کے اندر صرف ایک درجہ اور بن سکتا ہے'), field: 'parentId' });
    }
    let slug = slugify(cat.name) || 'qisam';
    if (await this.db.one(`SELECT 1 FROM categories WHERE vertical_id = $1 AND slug = $2`, [verticalId, slug], c)) {
      slug = `${slug}-${Date.now() % 10000}`;
    }
    return this.db.one(
      `INSERT INTO categories (vertical_id, name, slug, name_ur, icon, description, keywords, visit_fee, display_order, parent_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,COALESCE($9,(SELECT COALESCE(max(display_order),0)+1 FROM categories
                 WHERE vertical_id = $1 AND parent_id IS NOT DISTINCT FROM $10::int)),$10)
       RETURNING *`,
      [verticalId, cat.name, slug, cat.nameUr ?? null, cat.icon ?? null, cat.description ?? null, cat.keywords ?? null,
       cat.visitFee ?? null, order ?? null, cat.parentId ?? null], c);
  }

  private audit(c: PoolClient, actor: string, action: string, id: string, before: unknown, after: unknown) {
    return this.db.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, before, after) VALUES ($1,$2,'business_type',$3,$4,$5)`,
      [actor, action, id, before, after], c);
  }
}
