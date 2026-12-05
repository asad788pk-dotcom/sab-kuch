import { Body, Controller, ForbiddenException, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { assertStoreAccess } from '../../common/auth/auth.guard';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Roles } from '../../common/auth/decorators';
import { DatabaseService } from '../../database/database.service';
import { DispatchService } from '../dispatch/dispatch.service';
import { OrdersService } from '../orders/orders.service';
import { RidersService } from './riders.service';

@Controller()
export class RidersController {
  constructor(
    private riders: RidersService, private dispatch: DispatchService,
    private orders: OrdersService, private db: DatabaseService,
  ) {}

  // ---- Rider app (REST fallbacks; live traffic goes over the socket) ----
  @Roles('rider') @Post('rider/online')
  online(@CurrentUser() u: AuthUser, @Body() b: { online: boolean }) {
    return this.riders.setOnline(u.riderId!, b.online);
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
