import { Body, Controller, Get, Param, ParseIntPipe, Patch, Query } from '@nestjs/common';
import { z } from 'zod';
import { CurrentUser, Public, Roles, Perm } from '../../common/auth/decorators';
import type { AuthUser } from '../../common/auth/auth.types';
import { DatabaseService } from '../../database/database.service';

const Toggle = z.object({
  isActive: z.boolean(),
  searchRadiusM: z.number().int().min(500).max(15000).optional(),
  commissionRate: z.number().min(0).max(50).nullable().optional(),
  minOrderAmount: z.number().min(0).optional(),
});

/** Modular verticals engine: what a city's customers see, and admin ON/OFF toggles. */
@Controller()
export class VerticalsController {
  constructor(private db: DatabaseService) {}

  /** Customer home screen tiles: only verticals active globally AND in this city. */
  @Public() @Get('cities/:cityId/verticals')
  async forCity(@Param('cityId', ParseIntPipe) cityId: number) {
    const r = await this.db.query(
      `SELECT v.id, v.name, v.slug, v.default_flow, v.requires_prescription, v.icon_url, cv.min_order_amount,
              v.kind, v.name_ur, v.icon, v.color, v.tagline, v.tagline_ur, v.provider_label, v.visit_fee
       FROM city_verticals cv JOIN verticals v ON v.id = cv.vertical_id
       WHERE cv.city_id = $1 AND cv.is_active AND v.is_active ORDER BY v.display_order`, [cityId]);
    return r.rows;
  }

  /** Which city is this GPS point in? (app start) */
  @Public() @Get('geo/resolve')
  async resolve(@Query('lat') lat: string, @Query('lng') lng: string) {
    return this.db.one(
      `SELECT c.id AS city_id, c.name AS city, z.id AS zone_id, z.name AS zone
       FROM zones z JOIN cities c ON c.id = z.city_id
       WHERE c.is_active AND z.is_active
         AND ST_Covers(z.boundary, ST_SetSRID(ST_MakePoint($1, $2), 4326)::geography) LIMIT 1`,
      [Number(lng), Number(lat)]);
  }

  @Perm('settings.manage') @Get('admin/cities/:cityId/verticals')
  async adminList(@Param('cityId', ParseIntPipe) cityId: number) {
    const r = await this.db.query(
      `SELECT v.*, cv.is_active AS city_active, cv.search_radius_m, cv.commission_rate, cv.min_order_amount, cv.launched_at
       FROM verticals v LEFT JOIN city_verticals cv ON cv.vertical_id = v.id AND cv.city_id = $1
       ORDER BY v.display_order`, [cityId]);
    return r.rows;
  }

  /** PATCH /admin/cities/1/verticals/2 { isActive: true }  -> Grocery goes live in Multan */
  @Perm('settings.manage') @Patch('admin/cities/:cityId/verticals/:verticalId')
  async toggle(
    @Param('cityId', ParseIntPipe) cityId: number,
    @Param('verticalId', ParseIntPipe) verticalId: number,
    @Body() body: unknown,
    @CurrentUser() user: AuthUser,
  ) {
    const b = Toggle.parse(body);
    return this.db.tx(async (c) => {
      const before = await this.db.one(`SELECT * FROM city_verticals WHERE city_id=$1 AND vertical_id=$2`, [cityId, verticalId], c);
      const after = await this.db.one(
        `INSERT INTO city_verticals (city_id, vertical_id, is_active, search_radius_m, commission_rate, min_order_amount, launched_at, updated_by)
         VALUES ($1, $2, $3, COALESCE($4, 3000), $5, COALESCE($6, 0), CASE WHEN $3 THEN NOW() END, $7)
         ON CONFLICT (city_id, vertical_id) DO UPDATE SET
           is_active = EXCLUDED.is_active,
           search_radius_m = COALESCE($4, city_verticals.search_radius_m),
           commission_rate = CASE WHEN $8 THEN $5 ELSE city_verticals.commission_rate END,
           min_order_amount = COALESCE($6, city_verticals.min_order_amount),
           launched_at = COALESCE(city_verticals.launched_at, EXCLUDED.launched_at),
           updated_by = $7, updated_at = NOW()
         RETURNING *`,
        [cityId, verticalId, b.isActive, b.searchRadiusM ?? null, b.commissionRate ?? null, b.minOrderAmount ?? null,
         user.sub, b.commissionRate !== undefined], c);
      await this.db.query(
        `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, before, after)
         VALUES ($1, 'city_vertical.update', 'city_vertical', $2, $3, $4)`,
        [user.sub, `${cityId}:${verticalId}`, before, after], c);
      return after;
    });
  }
}
