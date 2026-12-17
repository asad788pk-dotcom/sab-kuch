import { BadRequestException, Body, Controller, ForbiddenException, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { assertStoreAccess } from '../../common/auth/auth.guard';
import { assertStoreKind } from '../../common/auth/store-kind';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Roles } from '../../common/auth/decorators';
import { DatabaseService } from '../../database/database.service';
import { orderTimerSql } from './timers';
import { pageNo } from '../../common/paging';
import { can } from '../../common/auth/permissions';
import { OrdersService } from './orders.service';
import { OrderHandoverService } from './handover.service';
import { StorageService } from '../storage/storage.service';
import { enabledPaymentMethods, ONLY_COD_MESSAGE } from '../payments/payments.controller';
import { t as tt } from '../../common/i18n';

/** Pharmacy short of a raised medicine: send what it has (bill quantity at least); the customer is told. */
const AcceptBody = z.object({
  trims: z.array(z.object({ itemId: z.coerce.string().min(1).max(64), quantity: z.coerce.number().int().min(0) })).max(50).optional(),
});

const Checkout = z.object({
  storeId: z.string().uuid(),
  addressText: z.string().min(5),
  lat: z.number().min(23).max(38),   // Pakistan bounding box
  lng: z.number().min(60).max(78),
  paymentMethod: z.enum(['COD', 'JAZZCASH', 'EASYPAISA', 'RAAST', 'CARD']),
  deliveryMode: z.enum(['store_rider', 'platform_rider', 'self_pickup']).optional(),
  note: z.string().max(300).optional(),
});

const ChangeBody = z.object({
  lines: z.array(z.object({
    name: z.string().min(1).max(200), label: z.string().max(60).optional(),
    quantity: z.number().int().min(1).max(500), unitPrice: z.number().min(0).max(100000), note: z.string().max(300).optional(),
  })).min(1).max(40),
  note: z.string().max(500).optional(),
});

@Controller('orders')
export class OrdersController {
  constructor(private orders: OrdersService, private db: DatabaseService, private handover: OrderHandoverService,
              private storage: StorageService) {}

  /** Flow 2 checkout from the cart of one store. */
  @Roles('customer') @Post('checkout')
  checkout(@Body() body: unknown, @CurrentUser() u: AuthUser) {
    const inp = Checkout.parse(body);
    if (!enabledPaymentMethods().includes(inp.paymentMethod)) throw new BadRequestException(ONLY_COD_MESSAGE);
    return this.orders.checkoutCart(u.sub, inp);
  }

  /** Customer order list; the delivery OTP is only ever returned to the customer. */
  @Roles('customer') @Get('mine')
  async mine(@CurrentUser() u: AuthUser, @Query('page') page = '1') {
    const r = await this.db.query(
      `SELECT o.id, o.order_number, o.status, o.total_amount, o.payment_method, o.order_flow, o.created_at,
              CASE WHEN o.status IN ('rider_assigned','picked_up','ready_for_pickup') THEN o.delivery_otp END AS delivery_otp,
              partner_alias(COALESCE(o.original_store_id, o.store_id)) AS store_name, o.change_status, ${orderTimerSql('o')},
              o.group_id, g.group_number, g.shop_count AS group_shop_count
       FROM orders o JOIN stores s ON s.id = o.store_id LEFT JOIN stores os ON os.id = o.original_store_id
       LEFT JOIN order_groups g ON g.id = o.group_id
       WHERE o.customer_id = $1
       ORDER BY o.created_at DESC LIMIT 20 OFFSET $2`, [u.sub, (pageNo(page) - 1) * 20]);
    return r.rows;
  }

  @Get(':id')
  async get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    // Coordinates and names are flattened so apps can draw the tracking map without parsing PostGIS.
    const o = await this.db.one(
      `SELECT o.*, r.user_id AS rider_user_id, ${orderTimerSql('o')},
              ST_Y(o.delivery_location::geometry) AS drop_lat, ST_X(o.delivery_location::geometry) AS drop_lng,
              s.store_name, s.phone AS store_phone, partner_alias(COALESCE(o.original_store_id, o.store_id)) AS partner_alias,
              ST_Y(s.location::geometry) AS store_lat, ST_X(s.location::geometry) AS store_lng,
              ru.full_name AS rider_name, ru.phone AS rider_phone, r.vehicle_type AS rider_vehicle,
              (SELECT g.group_number FROM order_groups g WHERE g.id = o.group_id) AS group_number,
              (SELECT count(*)::int FROM orders x WHERE x.group_id = o.group_id) AS group_shop_count,
              (SELECT v.slug FROM verticals v WHERE v.id = o.vertical_id) AS type_slug,
              ST_Y(r.current_location::geometry) AS rider_lat, ST_X(r.current_location::geometry) AS rider_lng
       FROM orders o JOIN stores s ON s.id = o.store_id
       LEFT JOIN riders r ON r.id = o.rider_id LEFT JOIN users ru ON ru.id = r.user_id
       WHERE o.id = $1`, [id]);
    const isCustomer = o?.customer_id === u.sub;
    const isRiderView = !!o && o.rider_user_id === u.sub && !can(u, 'orders.view');
    const allowed = o && (isCustomer || o.rider_user_id === u.sub || u.storeIds?.includes(o.store_id) || can(u, 'orders.view'));
    if (!allowed) throw new ForbiddenException();
    if (!isCustomer) delete o.delivery_otp;   // never leak OTP to store/rider
    delete o.delivery_location;                 // raw PostGIS; drop_lat/drop_lng above are the readable form
    const items = await this.db.query(`SELECT * FROM order_items WHERE order_id = $1 ORDER BY id`, [id]);
    const change = await this.db.one(
      `SELECT id, status, note, old_items, new_items, old_total, new_subtotal, new_total, created_at
       FROM order_change_requests WHERE order_id = $1 AND status = 'pending' ORDER BY created_at DESC LIMIT 1`, [id]);
    const staff = can(u, 'orders.view');
    const firstName = (n: unknown) => (n ? String(n).split(' ')[0] : null);
    if (isCustomer) {
      // The customer never learns which shop it is (only "Pharmacy #8FCB", the same one even after a hand-over),
      // nor any phone number: calls go through the company helpline. Rider: first name only.
      o.store_name = o.partner_alias;
      o.rider_name = firstName(o.rider_name);
      for (const k of ['partner_alias', 'store_phone', 'store_lat', 'store_lng', 'rider_phone', 'original_store_id', 'handover_count',
        'accept_minutes', 'commission_rate', 'commission_amount', 'commission_base', 'commission_source', 'rider_fee',
        'rider_user_id', 'cancelled_by', 'api_key_id', 'external_ref', 'webhook_status', 'webhook_attempts', 'rider_fee_solo']) delete o[k];
      return { ...o, items: items.rows, pending_change: change };
    }
    delete o.partner_alias;
    if (!staff) {
      // Riders and businesses: no phone numbers of anybody, no customer identity. The rider needs the drop point;
      // a business needs it only when it delivers with its own rider.
      o.rider_name = firstName(o.rider_name);
      for (const k of ['store_phone', 'rider_phone', 'customer_id', 'cancelled_by', 'commission_base', 'commission_source']) delete o[k];
      if (isRiderView) for (const k of ['commission_rate', 'commission_amount', 'original_store_id', 'handover_count']) delete o[k];
      if (!isRiderView && o.delivery_mode === 'platform_rider') {
        for (const k of ['delivery_address', 'drop_lat', 'drop_lng', 'rider_lat', 'rider_lng']) delete o[k];
      }
      delete o.rider_user_id;
    }
    // Pharmacy (and admin): a handed-over order carries the customer's own photos and typed list to study.
    if (isRiderView) return { ...o, items: items.rows };   // the rider carries a sealed pack: no prescription, no bill talk
    let rx: unknown = null;
    if (o.prescription_request_id) {
      const r = await this.db.one(
        `SELECT kind, supply_days, image_urls, customer_items, customer_note FROM prescription_requests WHERE id = $1`, [o.prescription_request_id]);
      if (r) rx = { ...r, image_urls: await Promise.all((r.image_urls ?? []).map((k: string) => this.storage.signedUrl(k))) };
    }
    const moves = await this.db.query(
      `SELECT h.reason, h.note, h.created_at, fs.store_name AS from_store, ts.store_name AS to_store
       FROM order_handovers h JOIN stores fs ON fs.id = h.from_store_id LEFT JOIN stores ts ON ts.id = h.to_store_id
       WHERE h.order_id = $1 ORDER BY h.created_at`, [id]);
    // A pharmacy only learns that the order came from another shop, not which one.
    const handovers = can(u, 'ledger.view') || (u.amr === 'mfa' && u.role.includes('admin')) ? moves.rows : moves.rows.map((m) => ({ reason: m.reason, created_at: m.created_at }));
    // An order the customer changed before placing it: the medicines taken off the pharmacist's bill.
    let removed: { name: string; quantity: number }[] = [];
    if (o.customer_changed && o.quotation_id) {
      const qi = await this.db.query(
        `SELECT medicine_name, strength, quantity FROM quotation_items WHERE quotation_id = $1 AND is_available ORDER BY id`, [o.quotation_id]);
      const left = new Map<string, number>();
      for (const i of items.rows) left.set(i.product_name, (left.get(i.product_name) ?? 0) + 1);
      for (const q of qi.rows) {
        const name = [q.medicine_name, q.strength].filter(Boolean).join(' ');
        if ((left.get(name) ?? 0) > 0) left.set(name, left.get(name)! - 1);
        else removed.push({ name, quantity: Number(q.quantity) });
      }
    }
    return { ...o, items: items.rows, pending_change: change, rx, handovers, removed_items: removed };
  }

  @Roles('customer') @Post(':id/cancel')
  async cancel(@Param('id', ParseUUIDPipe) id: string, @Body() raw: unknown, @CurrentUser() u: AuthUser) {
    const b = z.object({ reason: z.string().trim().max(300).optional() }).parse(raw ?? {});
    const o = await this.db.one(`SELECT customer_id, status FROM orders WHERE id = $1`, [id]);
    if (o?.customer_id !== u.sub) throw new ForbiddenException();
    if (!['pending_payment', 'placed'].includes(o.status)) throw new ForbiddenException(tt('The pharmacy has started the order. Contact support to cancel.', 'فارمیسی آرڈر شروع کر چکی ہے۔ کینسل کے لیے سپورٹ سے رابطہ کریں۔'));
    return this.orders.transition(id, 'cancelled', u.sub, b.reason);
  }

  // ---------------- Vendor panel ----------------
  @Roles('vendor') @Get('store/:storeId')
  async storeOrders(@Param('storeId', ParseUUIDPipe) storeId: string, @Query('status') status: string | undefined, @CurrentUser() u: AuthUser) {
    assertStoreAccess(u, storeId);
    await assertStoreKind(this.db, storeId, ['rx', 'shop']); // a plumber has jobs, not orders
    const r = await this.db.query(
      `SELECT id, order_number, status, order_flow, total_amount, subtotal, payment_method, delivery_mode, created_at,
              handover_count, change_status, customer_changed, ${orderTimerSql('orders')}, group_id IS NOT NULL AS multi_shop,
              rider_id IS NOT NULL AS has_rider,
              EXISTS (SELECT 1 FROM dispatch_offers d WHERE d.order_id = orders.id AND d.status = 'offered' AND d.expires_at > NOW()) AS rider_called
       FROM orders WHERE store_id = $1 AND ($2::order_status IS NULL OR status = $2::order_status)
       ORDER BY created_at DESC LIMIT 100`, [storeId, status ?? null]);
    return r.rows;
  }

  @Roles('vendor') @Post(':id/accept')
  async accept(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    await this.assertOrderStore(id, u);
    const o = await this.db.one(`SELECT change_status FROM orders WHERE id = $1`, [id]);
    if (o?.change_status === 'pending') throw new BadRequestException(tt('Wait for the customer\'s answer to the bill change.', 'بل کی تبدیلی پر کسٹمر کا جواب آنے دیں۔'));
    const t = AcceptBody.parse(body ?? {});
    return this.orders.acceptWithTrims(id, u.sub, t.trims ?? []);
  }

  /** A prescription order the pharmacy refuses is not closed: it moves to the next pharmacy nearby. */
  @Roles('vendor') @Post(':id/reject')
  async reject(@Param('id', ParseUUIDPipe) id: string, @Body() raw: unknown, @CurrentUser() u: AuthUser) {
    const b = z.object({ reason: z.string().trim().min(1).max(300).optional() }).parse(raw ?? {});
    await this.assertOrderStore(id, u);
    const reason = typeof b?.reason === 'string' ? b.reason.slice(0, 300) : undefined;
    const o = await this.db.one(`SELECT status, order_flow FROM orders WHERE id = $1`, [id]);
    if (o && this.handover.isHandoverOrder(o)) return this.handover.handOver(id, 'rejected', u.sub, reason);
    return this.orders.transition(id, 'rejected', u.sub, reason);
  }

  /** Pharmacy can't give the bill as is (medicine not in stock, substitute): customer must approve the new bill. */
  @Roles('vendor') @Post(':id/changes')
  async requestChange(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    await this.assertOrderStore(id, u);
    const b = ChangeBody.parse(body);
    return this.handover.requestChange(id, u.sub, b.lines, b.note);
  }

  @Roles('customer') @Post(':id/changes/:changeId/approve')
  approveChange(@Param('id', ParseUUIDPipe) id: string, @Param('changeId', ParseUUIDPipe) cid: string, @CurrentUser() u: AuthUser) {
    return this.handover.decideChange(id, cid, u.sub, true);
  }

  @Roles('customer') @Post(':id/changes/:changeId/decline')
  declineChange(@Param('id', ParseUUIDPipe) id: string, @Param('changeId', ParseUUIDPipe) cid: string, @CurrentUser() u: AuthUser) {
    return this.handover.decideChange(id, cid, u.sub, false);
  }

  /** Packed. platform_rider => PostGIS rider matching starts; store_rider => vendor assigns own rider. */
  @Roles('vendor') @Post(':id/ready')
  async ready(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    await this.assertOrderStore(id, u);
    await this.orders.markReady(id, u.sub);
    return { ok: true };
  }

  /** Store delivered with its own rider: store enters the customer's OTP. */
  @Roles('vendor') @Post(':id/deliver')
  async deliverOwn(@Param('id', ParseUUIDPipe) id: string, @Body() raw: unknown, @CurrentUser() u: AuthUser) {
    const b = z.object({ otp: z.string().regex(/^\d{4}$/, tt('The code has 4 digits.', 'کوڈ 4 ہندسوں کا ہوتا ہے۔')) }).parse(raw ?? {});
    await this.assertOrderStore(id, u);
    return this.orders.confirmDeliveryByStore(u.sub, id, b.otp);
  }

  private async assertOrderStore(orderId: string, u: AuthUser) {
    const o = await this.db.one(`SELECT store_id FROM orders WHERE id = $1`, [orderId]);
    if (!o) throw new ForbiddenException();
    assertStoreAccess(u, o.store_id);
  }
}
