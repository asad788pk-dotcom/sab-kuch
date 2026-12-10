import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import { z } from 'zod';
import { assertStoreAccess } from '../../common/auth/auth.guard';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Public, Roles, Perm } from '../../common/auth/decorators';
import { DatabaseService } from '../../database/database.service';
import { PrescriptionsService } from '../prescriptions/prescriptions.service';
import { RealtimeService } from '../realtime/realtime.service';

const Nearby = z.object({
  lat: z.coerce.number(), lng: z.coerce.number(),
  vertical: z.string(),                       // slug
  radiusM: z.coerce.number().int().max(10000).default(3000),
});

@Controller('stores')
export class StoresController {
  constructor(private db: DatabaseService, private rt: RealtimeService, private rx: PrescriptionsService) {}

  /** GET /stores/nearby?lat=30.19&lng=71.47&vertical=grocery : open stores sorted by distance */
  @Public() @Get('nearby')
  async nearby(@Query() q: unknown) {
    const p = Nearby.parse(q);
    const r = await this.db.query(
      `SELECT n.store_id AS id, n.store_name, n.distance_m, s.rating_avg, s.address, s.has_own_riders
       FROM verticals v, LATERAL stores_near($1, $2, v.id, $3) n JOIN stores s ON s.id = n.store_id
       WHERE v.slug = $4 LIMIT 50`,
      [p.lng, p.lat, p.radiusM, p.vertical]);
    return r.rows;
  }

  @Public() @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.db.one(
      `SELECT id, store_name, vertical_id, address, ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng,
              is_open, opening_hours, rating_avg, rating_count FROM stores WHERE id = $1 AND is_verified`, [id]);
  }

  /** Vendor panel "Go online / offline" switch */
  @Roles('vendor') @Patch(':id/open')
  async setOpen(@Param('id', ParseUUIDPipe) id: string, @Body() raw: unknown, @CurrentUser() u: AuthUser) {
    const b = z.object({ isOpen: z.boolean() }).parse(raw ?? {});
    assertStoreAccess(u, id);
    await this.db.query(`UPDATE stores SET is_open = $2, updated_at = NOW() WHERE id = $1`, [id, !!b.isOpen]);
    this.rt.toStore(id, 'store.status', { storeId: id, isOpen: !!b.isOpen });
    // Prescriptions sent nearby while the shop was closed show up at once, not only on the next sweep.
    const waiting = b.isOpen ? await this.rx.offerLiveRequests(id) : 0;
    return { ok: true, waiting };
  }

  /** Admin KYC approval */
  @Perm('kyc.decide') @Patch(':id/verify')
  async verify(@Param('id', ParseUUIDPipe) id: string, @Body() raw: unknown, @CurrentUser() u: AuthUser) {
    const b = z.object({ verified: z.boolean() }).parse(raw ?? {});
    await this.db.query(`UPDATE stores SET is_verified = $2, kyc_status = CASE WHEN $2 THEN 'approved' ELSE kyc_status END WHERE id = $1`, [id, !!b.verified]);
    await this.db.query(
      `INSERT INTO wallets (owner_type, owner_id) VALUES ('store', $1) ON CONFLICT DO NOTHING`, [id]);
    await this.db.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, after) VALUES ($1,'store.verify','store',$2,$3)`,
      [u.sub, id, { verified: !!b.verified }]);
    return { ok: true };
  }
}
