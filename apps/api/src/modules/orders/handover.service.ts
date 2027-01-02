import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { rxDiscount } from '@sab/shared';
import { env } from '../../config/env';
import { DatabaseService } from '../../database/database.service';
import { RealtimeService } from '../realtime/realtime.service';
import { OrdersService } from './orders.service';
import { applyCommission, commissionTerms, quoteDelivery, riderShare, round2 } from './pricing';
import { supplyLabel } from '../prescriptions/supply';
import { t as tt } from '../../common/i18n';
import { effectiveDeliveryMode } from './delivery-switch';

const SWEEP_EVERY_MS = 20_000;

export interface ChangeLine { name: string; label?: string; quantity: number; unitPrice: number; note?: string }

/**
 * A customer accepted pharmacy A's bill. If A refuses the order, or its accept timer runs out,
 * the SAME order (verified medicines, agreed prices, the customer's photos) moves to the next open
 * pharmacy nearby, which gets a longer timer to study it. The customer is not told: the order just
 * stays "process mein". If the new pharmacy must change something it sends a change request,
 * with a note per line, that the customer approves or declines.
 */
@Injectable()
export class OrderHandoverService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger(OrderHandoverService.name);
  private sweeper?: NodeJS.Timeout;
  constructor(private db: DatabaseService, private rt: RealtimeService, private orders: OrdersService) {}

  onModuleInit() {
    this.sweeper = setInterval(() => this.sweep().catch((e) => this.log.warn(`handover sweep: ${e}`)), SWEEP_EVERY_MS);
  }
  onModuleDestroy() { if (this.sweeper) clearInterval(this.sweeper); }

  /** Prescription orders whose pharmacy let the accept timer run out. */
  async sweep() {
    const late = await this.db.query<{ id: string }>(
      `SELECT id FROM orders
       WHERE status = 'placed' AND order_flow = 'prescription_quote' AND change_status IS NULL
         AND placed_at + make_interval(mins => COALESCE(accept_minutes, ${env.ORDER_ACCEPT_MIN})) < NOW()
       ORDER BY placed_at LIMIT 50`);
    for (const o of late.rows) await this.handOver(o.id, 'timeout', null).catch((e) => this.log.warn(`handover ${o.id}: ${e}`));
    return late.rows.length;
  }

  /** True when this order is moved on instead of being rejected outright. */
  isHandoverOrder(o: { status: string; order_flow: string }) {
    return o.status === 'placed' && o.order_flow === 'prescription_quote';
  }

  async handOver(orderId: string, reason: 'rejected' | 'timeout', actorUserId: string | null, note?: string) {
    const res = await this.db.tx(async (c) => {
      const o = await this.db.one(
        `SELECT o.*, ST_X(o.delivery_location::geometry) AS lng, ST_Y(o.delivery_location::geometry) AS lat
         FROM orders o WHERE o.id = $1 FOR UPDATE OF o`, [orderId], c);
      if (!o) throw new NotFoundException();
      if (!this.isHandoverOrder(o)) throw new ConflictException(`Order is ${o.status}`);
      if (reason === 'timeout' && o.change_status) return null;
      if (o.change_status) { // the pharmacy gave up while its change waited for the customer: drop that change
        await this.db.query(`UPDATE order_change_requests SET status = 'withdrawn', decided_at = NOW() WHERE order_id = $1 AND status = 'pending'`, [orderId], c);
        await this.db.query(`UPDATE orders SET change_status = NULL, change_requested_at = NULL WHERE id = $1`, [orderId], c);
      }

      const next = o.handover_count >= env.ORDER_HANDOVER_MAX ? null : await this.nextStore(c, o);
      await this.db.query(
        `INSERT INTO order_handovers (order_id, from_store_id, to_store_id, reason, note) VALUES ($1,$2,$3,$4,$5)`,
        [orderId, o.store_id, next?.store_id ?? null, reason, note ?? null], c);
      await this.audit(c, actorUserId, next ? 'order.handover' : 'order.handover_failed', orderId,
        { store_id: o.store_id, reason, note: note ?? null }, next ? { store_id: next.store_id, distance_m: next.distance_m } : null);

      if (!next) {
        await this.orders.transition(orderId, 'rejected', actorUserId,
          'Sorry, no pharmacy could supply these medicines right now. Try again.', c);
        return { from: o.store_id, to: null as string | null, o };
      }

      const store = await this.db.one(`SELECT id, has_own_riders FROM stores WHERE id = $1`, [next.store_id], c);
      const mode = await effectiveDeliveryMode(this.db,
        o.delivery_mode === 'store_rider' && !store.has_own_riders ? 'platform_rider' : o.delivery_mode, c);
      const d = await quoteDelivery(this.db, next.store_id, o.lng, o.lat, mode, c);
      // The new pharmacy's own commission rule, on the bill after discount.
      const terms = await commissionTerms(this.db, next.store_id, c);
      const base = round2(Number(o.subtotal) - Number(o.discount_amount));
      const comm = applyCommission(terms, base);
      const fee = Number(o.delivery_fee);   // the customer keeps the price they agreed to
      await this.db.query(
        `UPDATE orders SET store_id = $2, original_store_id = COALESCE(original_store_id, $3), handover_count = handover_count + 1,
            placed_at = NOW(), accept_minutes = $4, delivery_mode = $5, delivery_distance_m = $6, zone_id = COALESCE($7, zone_id),
            commission_rate = $8, commission_amount = $10, commission_base = $11, commission_source = $12, rider_fee = $9, updated_at = NOW()
         WHERE id = $1`,
        [orderId, next.store_id, o.store_id, env.ORDER_HANDOVER_ACCEPT_MIN, mode, d.distanceM, d.zoneId, comm.rate,
         mode === 'platform_rider' ? riderShare(fee) : 0, comm.amount, base, terms.source], c);
      await this.db.query(
        `INSERT INTO order_status_history (order_id, from_status, to_status, actor_user_id, note) VALUES ($1,'placed','placed',$2,$3)`,
        [orderId, actorUserId, `Pharmacy badli (${reason === 'timeout' ? 'waqt khatam' : 'mana kiya'})`], c);
      return { from: o.store_id, to: next.store_id as string, o };
    });
    if (!res) return { ok: true, moved: false };
    this.rt.toStore(res.from, 'order.withdrawn', { orderId, reason });
    if (res.to) {
      this.rt.toStore(res.to, 'order.new', {
        orderId, orderNumber: res.o.order_number, flow: res.o.order_flow, total: Number(res.o.total_amount), handover: true });
    }
    this.log.log(`order ${orderId} ${reason}: ${res.from} -> ${res.to ?? 'none (closed)'}`);
    return { ok: true, moved: !!res.to };
  }

  /** Nearest open pharmacy that has not had this order yet; a shop that also priced this prescription comes first. */
  private async nextStore(c: PoolClient, o: any) {
    return this.db.one<{ store_id: string; distance_m: number }>(
      `SELECT n.store_id, n.distance_m
       FROM verticals v
       CROSS JOIN LATERAL stores_near($1, $2, v.id, $3) n
       WHERE v.slug = 'pharmacy'
         AND n.store_id <> $4
         AND NOT EXISTS (SELECT 1 FROM order_handovers h WHERE h.order_id = $5 AND h.from_store_id = n.store_id)
       ORDER BY EXISTS (SELECT 1 FROM quotations q WHERE q.request_id = $6 AND q.store_id = n.store_id) DESC, n.distance_m
       LIMIT 1`,
      [o.lng, o.lat, env.ORDER_HANDOVER_RADIUS_M, o.store_id, o.id, o.prescription_request_id], c);
  }

  // ------------------------------------------------------------------
  // Change requests: new pharmacy -> customer
  // ------------------------------------------------------------------
  async requestChange(orderId: string, storeUserId: string, lines: ChangeLine[], note?: string) {
    const clean = lines
      .map((l) => ({ name: String(l.name ?? '').trim().slice(0, 200), label: String(l.label ?? '').trim().slice(0, 60),
        quantity: Math.floor(Number(l.quantity)), unitPrice: round2(Number(l.unitPrice)), note: String(l.note ?? '').trim().slice(0, 300) }))
      .filter((l) => l.name && l.quantity > 0);
    if (!clean.length) throw new BadRequestException(tt('Keep at least one medicine.', 'کم از کم ایک دوا رکھیں۔'));
    if (clean.some((l) => !(l.unitPrice >= 0) || l.unitPrice > 100000 || l.quantity > 500)) throw new BadRequestException(tt('Price or quantity is not valid.', 'قیمت یا تعداد درست نہیں۔'));
    const out = await this.db.tx(async (c) => {
      const o = await this.db.one(`SELECT * FROM orders WHERE id = $1 FOR UPDATE`, [orderId], c);
      if (!o) throw new NotFoundException();
      if (o.status !== 'placed') throw new ConflictException(tt('This order can no longer be changed.', 'یہ آرڈر اب بدلا نہیں جا سکتا۔'));
      if (o.change_status === 'pending') throw new ConflictException(tt('The customer has not answered the previous change yet.', 'پچھلی تبدیلی پر کسٹمر کا جواب ابھی باقی ہے۔'));
      const old = await this.db.query(
        `SELECT product_name, variant_label, quantity, unit_price FROM order_items WHERE order_id = $1 ORDER BY id`, [orderId], c);
      // "Kitne din ki dawai": on a limited-days prescription the new bill may not give more of a medicine
      // than the accepted bill did. A substitute under another name may use other units (goli vs patta),
      // so it is not counted here; the customer sees and approves every changed line.
      const days = o.prescription_request_id ? (await this.db.one<{ supply_days: number | null }>(
        `SELECT supply_days FROM prescription_requests WHERE id = $1`, [o.prescription_request_id], c))?.supply_days : null;
      if (days) {
        const key = (n: string) => n.toLowerCase().replace(/\s+/g, ' ').trim();
        const was = new Map<string, number>();
        for (const x of old.rows) was.set(key(x.product_name), (was.get(key(x.product_name)) ?? 0) + Number(x.quantity));
        const over = clean.filter((l) => was.has(key(l.name)) && l.quantity > was.get(key(l.name))!);
        if (over.length) {
          throw new BadRequestException(tt(`The customer asked for only ${supplyLabel(days)}: you cannot send more than the first bill `, `کسٹمر نے صرف ${supplyLabel(days)} مانگی ہے: پہلے بل سے زیادہ تعداد نہیں بھیج سکتے `)
            + `(${over.map((l) => tt(`${l.name}: more than ${was.get(key(l.name))}`, `${l.name}: ${was.get(key(l.name))} سے زیادہ`)).join(', ')}).`);
        }
      }
      const subtotal = round2(clean.reduce((s, l) => s + l.unitPrice * l.quantity, 0));
      // The order's discount stays the same percent of the new medicine total (never more than the medicines).
      const disc = Number(o.discount_pct ?? 0) > 0 ? rxDiscount(subtotal, Number(o.discount_pct))
        : Math.min(subtotal, Number(o.discount_amount));
      const total = round2(subtotal - disc + Number(o.delivery_fee));
      // Paid online already: the new bill may not cost more than the customer paid, because nothing collects the
      // difference and settlement would credit the shop with money never received.
      if (o.payment_status === 'paid' && total > Number(o.total_amount)) {
        throw new BadRequestException(tt(`This order was paid online (Rs ${Number(o.total_amount)}). The new bill cannot be more than that.`,
          `یہ آرڈر آن لائن ادا ہو چکا (Rs ${Number(o.total_amount)})۔ نیا بل اس سے زیادہ نہیں ہو سکتا۔`));
      }
      const cr = await this.db.one<{ id: string }>(
        `INSERT INTO order_change_requests (order_id, store_id, requested_by, note, old_items, new_items, old_total, new_subtotal, new_total)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [orderId, o.store_id, storeUserId, note?.trim().slice(0, 500) || null, JSON.stringify(old.rows),
         JSON.stringify(clean.map((l) => ({ product_name: l.name, variant_label: l.label, quantity: l.quantity, unit_price: l.unitPrice, note: l.note || null }))),
         o.total_amount, subtotal, total], c);
      await this.db.query(`UPDATE orders SET change_status = 'pending', change_requested_at = NOW(), updated_at = NOW() WHERE id = $1`, [orderId], c);
      await this.audit(c, storeUserId, 'order.change_request', orderId, { total: Number(o.total_amount) }, { total, change_id: cr!.id });
      return { id: cr!.id, customerId: o.customer_id as string, total };
    });
    this.rt.toUser(out.customerId, 'order.change_request', { orderId, changeId: out.id, newTotal: out.total });
    return { ok: true, changeId: out.id, newTotal: out.total };
  }

  /** Customer's answer. Approve = new bill becomes the order and the pharmacy's acceptance stands. */
  async decideChange(orderId: string, changeId: string, customerId: string, approve: boolean) {
    const out = await this.db.tx(async (c) => {
      const o = await this.db.one(`SELECT * FROM orders WHERE id = $1 FOR UPDATE`, [orderId], c);
      if (!o || o.customer_id !== customerId) throw new ForbiddenException();
      const cr = await this.db.one(`SELECT * FROM order_change_requests WHERE id = $1 AND order_id = $2 FOR UPDATE`, [changeId, orderId], c);
      if (!cr || cr.status !== 'pending' || o.status !== 'placed') throw new ConflictException(tt('This change has already been decided.', 'اس تبدیلی کا فیصلہ ہو چکا۔'));
      if (approve && o.payment_status === 'paid' && Number(cr.new_total) > Number(o.total_amount)) {
        throw new ConflictException(tt('This order was paid online; a bill above the paid amount cannot be accepted.', 'یہ آرڈر آن لائن ادا ہو چکا؛ ادا شدہ رقم سے زیادہ بل قبول نہیں ہو سکتا۔'));
      }
      await this.db.query(`UPDATE order_change_requests SET status = $2, decided_at = NOW() WHERE id = $1`, [changeId, approve ? 'approved' : 'declined'], c);
      await this.db.query(`UPDATE orders SET change_status = NULL, change_requested_at = NULL WHERE id = $1`, [orderId], c);
      if (approve) {
        await this.db.query(`DELETE FROM order_items WHERE order_id = $1`, [orderId], c);
        for (const l of cr.new_items as any[]) {
          await this.db.query(
            `INSERT INTO order_items (order_id, product_name, variant_label, unit_type, unit_value, quantity, unit_price, line_total)
             VALUES ($1,$2,$3,'pack',1,$4,$5,$6)`,
            [orderId, l.product_name, l.variant_label || '', l.quantity, l.unit_price, round2(l.unit_price * l.quantity)], c);
        }
        // Same rule as when the order was placed, on the new bill after discount.
        // The discount is what the change bill took off: new medicines + delivery − new total.
        const cur = await this.db.one(`SELECT store_id, delivery_fee FROM orders WHERE id = $1`, [orderId], c);
        const disc = round2(Number(cr.new_subtotal) + Number(cur.delivery_fee) - Number(cr.new_total));
        const terms = await commissionTerms(this.db, cur.store_id, c);
        const base = round2(Number(cr.new_subtotal) - disc);
        const comm = applyCommission(terms, base);
        await this.db.query(
          `UPDATE orders SET subtotal = $2, total_amount = $3, commission_rate = $4, commission_amount = $5, commission_base = $6,
             commission_source = $7, discount_amount = $8, customer_changed = FALSE, updated_at = NOW()
           WHERE id = $1`, [orderId, cr.new_subtotal, cr.new_total, comm.rate, comm.amount, base, terms.source, disc], c);
        await this.orders.transition(orderId, 'accepted', cr.requested_by, 'Customer ne naya bill maan liya', c);
      } else {
        await this.orders.transition(orderId, 'cancelled', customerId, 'Customer did not accept the bill change', c);
      }
      await this.audit(c, customerId, approve ? 'order.change_approved' : 'order.change_declined', orderId, null, { change_id: changeId });
      return { storeId: o.store_id as string };
    });
    this.rt.toStore(out.storeId, 'order.change_decided', { orderId, changeId, approved: approve });
    return { ok: true };
  }

  private audit(c: PoolClient, actor: string | null, action: string, orderId: string, before: unknown, after: unknown) {
    return this.db.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, before, after) VALUES ($1,$2,'order',$3,$4,$5)`,
      [actor, action, orderId, before == null ? null : JSON.stringify(before), after == null ? null : JSON.stringify(after)], c);
  }
}
