import { BadRequestException, Body, Controller, Get, NotFoundException, Param, ParseIntPipe, Patch, Post, Query } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Roles, Perm } from '../../common/auth/decorators';
import { DatabaseService } from '../../database/database.service';
import { t as tt } from '../../common/i18n';

/** A ring of [lng, lat] points (GeoJSON order). Closing point is optional. */
const Ring = z.array(z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])).min(3).max(500);
const Money = z.number().min(0).max(5000);

const CreateZone = z.object({
  name: z.string().trim().min(2).max(100),
  polygon: Ring,
  baseDeliveryFee: Money.default(100),
  perKmFee: Money.default(20),
});
const UpdateZone = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  polygon: Ring.optional(),
  baseDeliveryFee: Money.optional(),
  perKmFee: Money.optional(),
  isActive: z.boolean().optional(),
});

const SELECT_ZONE = `
  SELECT z.id, z.city_id, z.name, z.base_delivery_fee::float AS base_delivery_fee, z.per_km_fee::float AS per_km_fee, z.is_active,
         round((ST_Area(z.boundary) / 1e6)::numeric, 2)::float AS area_km2,
         ST_AsGeoJSON(z.boundary::geometry, 6)::json AS boundary,
         (SELECT count(*) FROM stores s WHERE s.zone_id = z.id OR (s.zone_id IS NULL AND ST_Covers(z.boundary, s.location)))::int AS stores,
         (SELECT count(*) FROM orders o WHERE o.zone_id = z.id
            AND (o.created_at AT TIME ZONE 'Asia/Karachi')::date = (NOW() AT TIME ZONE 'Asia/Karachi')::date)::int AS orders_today
  FROM zones z`;

/** Close the ring and turn it into a GeoJSON MultiPolygon for ST_GeomFromGeoJSON. */
function toMultiPolygon(ring: [number, number][]) {
  const r = [...ring];
  const [f, l] = [r[0], r[r.length - 1]];
  if (f[0] !== l[0] || f[1] !== l[1]) r.push(f);
  if (r.length < 4) throw new BadRequestException(tt('A zone needs at least 3 different points', 'زون کے لیے کم از کم 3 الگ پوائنٹ چاہئیں'));
  return JSON.stringify({ type: 'MultiPolygon', coordinates: [[r]] });
}

/**
 * Delivery zones (PostGIS). The drop-off point's zone sets the delivery fee
 * (see orders/pricing.ts quoteDelivery). Every write goes to audit_logs.
 */
@Controller('admin')
export class ZonesController {
  constructor(private db: DatabaseService) {}

  @Perm('zones.manage') @Get('cities/:cityId/zones')
  async list(@Param('cityId', ParseIntPipe) cityId: number) {
    const r = await this.db.query(`${SELECT_ZONE} WHERE z.city_id = $1 ORDER BY z.name`, [cityId]);
    return r.rows;
  }

  /** Which zone covers a point, and the fee a 3 km order there would pay (handy check while drawing). */
  @Perm('zones.manage') @Get('cities/:cityId/zones/lookup')
  async lookup(@Param('cityId', ParseIntPipe) cityId: number, @Query('lat') lat: string, @Query('lng') lng: string) {
    const [la, ln] = [Number(lat), Number(lng)];
    if (!Number.isFinite(la) || !Number.isFinite(ln)) throw new BadRequestException(tt('lat/lng required', 'lat/lng چاہیے'));
    const r = await this.db.one(
      `SELECT id, name FROM zones WHERE city_id = $1 AND is_active
         AND ST_Covers(boundary, ST_SetSRID(ST_MakePoint($3,$2),4326)::geography)
       ORDER BY ST_Area(boundary) LIMIT 1`, [cityId, la, ln]);
    return { zone: r ?? null };
  }

  @Perm('zones.manage') @Post('cities/:cityId/zones')
  create(@Param('cityId', ParseIntPipe) cityId: number, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    const b = CreateZone.parse(body);
    const geo = toMultiPolygon(b.polygon);
    return this.db.tx(async (c) => {
      await this.assertValid(geo, c);
      const ins = await this.db.one(
        `INSERT INTO zones (city_id, name, boundary, base_delivery_fee, per_km_fee)
         VALUES ($1, $2, ST_SetSRID(ST_GeomFromGeoJSON($3),4326)::geography, $4, $5) RETURNING id`,
        [cityId, b.name, geo, b.baseDeliveryFee, b.perKmFee], c).catch((e) => {
        if (e?.code === '23505') throw new BadRequestException(tt('A zone with this name already exists', 'اس نام کا زون پہلے سے موجود ہے'));
        throw e;
      });
      const after = await this.db.one(`${SELECT_ZONE} WHERE z.id = $1`, [ins.id], c);
      await this.audit(c, u, 'zone.create', ins.id, null, after);
      return after;
    });
  }

  @Perm('zones.manage') @Patch('zones/:id')
  update(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    const b = UpdateZone.parse(body);
    const geo = b.polygon ? toMultiPolygon(b.polygon) : null;
    return this.db.tx(async (c) => {
      const before = await this.db.one(`${SELECT_ZONE} WHERE z.id = $1 FOR UPDATE OF z`, [id], c);
      if (!before) throw new NotFoundException(tt('Zone not found', 'زون نہیں ملا'));
      if (geo) await this.assertValid(geo, c);
      await this.db.query(
        `UPDATE zones SET name = COALESCE($2, name),
           boundary = COALESCE(ST_SetSRID(ST_GeomFromGeoJSON($3),4326)::geography, boundary),
           base_delivery_fee = COALESCE($4, base_delivery_fee), per_km_fee = COALESCE($5, per_km_fee),
           is_active = COALESCE($6, is_active)
         WHERE id = $1`,
        [id, b.name ?? null, geo, b.baseDeliveryFee ?? null, b.perKmFee ?? null, b.isActive ?? null], c).catch((e) => {
        if (e?.code === '23505') throw new BadRequestException(tt('A zone with this name already exists', 'اس نام کا زون پہلے سے موجود ہے'));
        throw e;
      });
      const after = await this.db.one(`${SELECT_ZONE} WHERE z.id = $1`, [id], c);
      const action = b.isActive !== undefined && Object.keys(b).length === 1 ? 'zone.toggle' : 'zone.update';
      await this.audit(c, u, action, id, before, after);
      return after;
    });
  }

  private async assertValid(geo: string, c: PoolClient) {
    const v = await this.db.one(
      `SELECT ST_IsValid(g) AS ok, ST_IsValidReason(g) AS why, ST_Area(g::geography) AS m2
       FROM (SELECT ST_SetSRID(ST_GeomFromGeoJSON($1),4326) AS g) x`, [geo], c);
    if (!v.ok) throw new BadRequestException(tt(`The zone's lines cross each other (${v.why})`, `زون کی لکیریں آپس میں کٹ رہی ہیں (${v.why})`));
    if (v.m2 < 10_000) throw new BadRequestException(tt('The zone is too small', 'زون بہت چھوٹا ہے'));
  }

  private audit(c: PoolClient, u: AuthUser, action: string, id: number, before: any, after: any) {
    // Keep the log small: drop the geometry body, keep its area so a reshape is still visible.
    const slim = (z: any) => (z ? { ...z, boundary: undefined } : null);
    return this.db.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, before, after) VALUES ($1, $2, 'zone', $3, $4, $5)`,
      [u.sub, action, String(id), slim(before), slim(after)], c);
  }
}
