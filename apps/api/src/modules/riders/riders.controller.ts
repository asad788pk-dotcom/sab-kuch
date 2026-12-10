import { BadRequestException, Body, Controller, ForbiddenException, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { assertStoreAccess } from '../../common/auth/auth.guard';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Roles } from '../../common/auth/decorators';
import { z } from 'zod';
import { DatabaseService } from '../../database/database.service';
import { DispatchService } from '../dispatch/dispatch.service';
import { OrdersService } from '../orders/orders.service';
import { RealtimeService } from '../realtime/realtime.service';
import { RidersService } from './riders.service';

const LocationBatch = z.object({
  points: z.array(z.object({
    lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180),
    at: z.string().datetime({ offset: true }).optional(), orderId: z.string().uuid().optional(),
  })).min(1).max(200),
});

@Controller()
export class RidersController {
  constructor(
    private riders: RidersService, private dispatch: DispatchService,
    private orders: OrdersService, private db: DatabaseService, private rt: RealtimeService,
  ) {}

  // ---- Rider app (REST fallbacks; live traffic goes over the socket) ----
  @Roles('rider') @Post('rider/online')
  online(@CurrentUser() u: AuthUser, @Body() b: { online: boolean }) {
    return this.riders.setOnline(u.riderId!, b?.online === true);
  }

  /**
   * Background GPS fallback: the phone queues points while the socket is down and uploads
   * them here in one go. Points from the future or older than 6 hours are dropped.
   */
  @Roles('rider') @Post('rider/location')
  async location(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const parsed = LocationBatch.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues[0]?.message);
    const now = Date.now();
    const pts = parsed.data.points
      .map((p) => ({ ...p, at: p.at ? new Date(p.at) : new Date() }))
      .filter((p) => p.at.getTime() <= now + 60_000 && p.at.getTime() >= now - 6 * 3600_000);
    const r = await this.riders.recordBatch(u.riderId!, pts);
    if (r?.orderId && r.latest) {
      this.rt.toOrder(r.orderId, 'order.rider_location', {
        orderId: r.orderId, lat: r.latest.lat, lng: r.latest.lng, at: r.latest.at.toISOString(),
      });
    }
    return { accepted: pts.length, orderId: r?.orderId ?? null };
  }

  /**
   * Background GPS fallback: the phone queues points while the socket is down and uploads
   * them here in one go. Points from the future or older than 6 hours are dropped.
   */
  @Roles('rider') @Post('rider/location')
  async location(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const parsed = LocationBatch.safeParse(body);
    if (!parsed.success) throw new BadRequestException(parsed.error.issues[0]?.message);
    const now = Date.now();
    const pts = parsed.data.points
      .map((p) => ({ ...p, at: p.at ? new Date(p.at) : new Date() }))
      .filter((p) => p.at.getTime() <= now + 60_000 && p.at.getTime() >= now - 6 * 3600_000);
    const r = await this.riders.recordBatch(u.riderId!, pts);
    if (r?.orderId && r.latest) {
      this.rt.toOrder(r.orderId, 'order.rider_location', {
        orderId: r.orderId, lat: r.latest.lat, lng: r.latest.lng, at: r.latest.at.toISOString(),
      });
    }
    return { accepted: pts.length, orderId: r?.orderId ?? null };
  }

  @Roles('rider') @Get('rider/jobs')
  jobs(@CurrentUser() u: AuthUser) {
    return this.riders.activeJobs(u.riderId!);
  }

  @Roles('rider') @Post('rider/offers/:offerId/respond')
  respond(@Param('offerId', ParseUUIDPipe) offerId: string, @Body() b: { accept: boolean }, @CurrentUser() u: AuthUser) {
    return this.dispatch.respondToOffer(u.riderId!, offerId, b.accept);
  }

  @Roles('rider') @Post('rider/orders/:id/picked-up')
  async pickedUp(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    const o = await this.db.one(`SELECT rider_id FROM orders WHERE id = $1`, [id]);
    if (o?.rider_id !== u.riderId) throw new ForbiddenException();
    return this.orders.transition(id, 'picked_up', u.sub);
  }

  /** Rider enters the 4-digit OTP the customer reads out. */
  @Roles('rider') @Post('rider/orders/:id/deliver')
  deliver(@Param('id', ParseUUIDPipe) id: string, @Body() b: { otp: string }, @CurrentUser() u: AuthUser) {
    return this.orders.confirmDelivery(u.sub, id, b.otp);
  }

  // ---- Vendor: own riders ----
  @Roles('vendor') @Get('stores/:storeId/riders')
  async storeRiders(@Param('storeId', ParseUUIDPipe) storeId: string, @CurrentUser() u: AuthUser) {
    assertStoreAccess(u, storeId);
    const r = await this.db.query(
      `SELECT r.id, u.full_name, u.phone, r.is_online, r.is_busy FROM riders r JOIN users u ON u.id = r.user_id
       WHERE r.store_id = $1 AND r.rider_type = 'store'`, [storeId]);
    return r.rows;
  }

  @Roles('vendor') @Post('orders/:id/assign-rider')
  async assign(@Param('id', ParseUUIDPipe) id: string, @Body() b: { riderId: string }, @CurrentUser() u: AuthUser) {
    const o = await this.db.one(`SELECT store_id FROM orders WHERE id = $1`, [id]);
    if (!o) throw new ForbiddenException();
    assertStoreAccess(u, o.store_id);
    return this.dispatch.assignStoreRider(id, b.riderId, u.sub);
  }

  /** Vendor: "platform rider chahiye" button (also auto-called on ready for platform_rider orders). */
  @Roles('vendor') @Post('orders/:id/request-platform-rider')
  async requestPlatform(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    const o = await this.db.one(`SELECT store_id FROM orders WHERE id = $1`, [id]);
    if (!o) throw new ForbiddenException();
    assertStoreAccess(u, o.store_id);
    await this.db.query(`UPDATE orders SET delivery_mode = 'platform_rider' WHERE id = $1`, [id]);
    await this.dispatch.requestPlatformRider(id);
    return { ok: true };
  }
}
