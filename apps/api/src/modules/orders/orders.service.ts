import {
  BadRequestException, ConflictException, ForbiddenException, forwardRef, Inject, Injectable, NotFoundException,
} from '@nestjs/common';
import type { PoolClient } from 'pg';
import { effectiveDeliveryMode, platformRidersOn } from './delivery-switch';
import { ORDER_TRANSITIONS, rxDiscount, type OrderStatus, type PaymentMethod, type DeliveryMode } from '@sab/shared';
import { DatabaseService } from '../../database/database.service';
import { RealtimeService } from '../realtime/realtime.service';
import { LedgerService } from '../wallet/ledger.service';
import { OutboxService } from '../backoffice/outbox.service';
import { DispatchService } from '../dispatch/dispatch.service';
import { applyCommission, commissionTerms, quoteDelivery, resolveCommission, riderShare, round2 } from './pricing';
import { t as tt } from '../../common/i18n';

export interface CheckoutInput {
  storeId: string;
  addressText: string;
  lat: number;
  lng: number;
  paymentMethod: PaymentMethod;
  deliveryMode?: DeliveryMode;
  note?: string;
}

/**
 * One shop's part of a multi-shop order (one cart, one payment). The group decides the delivery fee: the first
 * platform-rider shop pays the normal fee, every further one only the small extra-stop fee (see group-checkout).
 */
export interface GroupPart {
  groupId: string;
  deliveryFee: number;        // what the customer pays for this shop's delivery
  deliveryFeeNormal: number;  // the fee it would have been on its own
}

export interface LineIn {
  variantId: string | null;
  productName: string;
  variantLabel: string;
  unitType: string;
  unitValue: number;
  quantity: number;
  unitPrice: number;
  /** Prescription orders: the quantity on the pharmacist's bill, and the most allowed for the chosen days. */
  quotedQuantity?: number | null;
  supplyMax?: number | null;
}

@Injectable()
export class OrdersService {
  constructor(
    private db: DatabaseService,
    private rt: RealtimeService,
    private ledger: LedgerService,
    private outbox: OutboxService,
    @Inject(forwardRef(() => DispatchService)) private dispatch: DispatchService,
  ) {}

  // ------------------------------------------------------------------
  // FLOW 2: direct cart checkout, stock deducted atomically
  // ------------------------------------------------------------------
  async checkoutCart(customerId: string, inp: CheckoutInput) {
    const result = await this.db.tx(async (c) => {
      const store = await this.assertStoreCanSell(inp.storeId, c);
      const items = await this.db.query(
        `SELECT ci.variant_id, ci.quantity, p.name, p.is_rx_only, v.label, v.unit_type, v.unit_value,
                COALESCE(v.discount_price, v.price) AS unit_price, v.max_per_order
         FROM carts ca JOIN cart_items ci ON ci.cart_id = ca.id
         JOIN product_variants v ON v.id = ci.variant_id JOIN products p ON p.id = v.product_id
         WHERE ca.customer_id = $1 AND ca.store_id = $2 AND v.is_available AND p.is_available`,
        [customerId, inp.storeId], c);
      if (!items.rowCount) throw new BadRequestException(tt('The cart is empty.', 'کارٹ خالی ہے۔'));
      if (items.rows.some((i) => i.is_rx_only)) throw new BadRequestException('Cart has prescription-only items');

      const lines: LineIn[] = items.rows.map((i) => {
        if (i.max_per_order && i.quantity > i.max_per_order) throw new BadRequestException(`Max ${i.max_per_order} of ${i.name}`);
        return {
          variantId: i.variant_id, productName: i.name, variantLabel: i.label, unitType: i.unit_type,
          unitValue: Number(i.unit_value), quantity: i.quantity, unitPrice: Number(i.unit_price),
        };
      });

      const order = await this.insertOrder(c, {
        customerId, store, flow: 'direct_cart', lines, inp,
        deliveryMode: inp.deliveryMode ?? (store.has_own_riders ? 'store_rider' : 'platform_rider'),
      });
      await this.db.query(`DELETE FROM carts WHERE customer_id = $1 AND store_id = $2`, [customerId, inp.storeId], c);
      return order;
    });
    this.afterPlaced(result);
    return result;
  }

  // ------------------------------------------------------------------
  // FLOW 1: accepted pharmacist quotation -> order (called inside the accept tx)
  // ------------------------------------------------------------------
  /**
   * edits: the customer's changes to the bill (quotation item id -> new quantity, 0 = remove).
   * Prices stay the pharmacy's; only quantities change. At least one medicine must remain.
   */
  async createFromQuotation(c: PoolClient, customerId: string, quotationId: string, paymentMethod: PaymentMethod,
                            edits?: { id: string; quantity: number }[], group?: GroupPart) {
    const q = await this.db.one(
      `SELECT q.*, r.delivery_address, ST_X(r.delivery_location::geometry) AS lng, ST_Y(r.delivery_location::geometry) AS lat,
              r.id AS request_id
       FROM quotations q JOIN prescription_requests r ON r.id = q.request_id WHERE q.id = $1`, [quotationId], c);
    const store = await this.assertStoreCanSell(q.store_id, c);
    const qi = await this.db.query(
      `SELECT qi.*, v.unit_type, v.unit_value FROM quotation_items qi
       LEFT JOIN product_variants v ON v.id = qi.variant_id
       WHERE qi.quotation_id = $1 AND qi.is_available`, [quotationId], c);
    const want = new Map((edits ?? []).map((e) => [e.id, e.quantity]));
    const known = new Set(qi.rows.map((i) => i.id as string));
    if ([...want.keys()].some((id) => !known.has(id))) throw new BadRequestException(tt('This medicine is not in this bill.', 'یہ دوا اس بل میں نہیں۔'));
    // The customer may raise or lower a quantity at the pharmacist's price (more strips of the same medicine).
    // The order then reaches the pharmacy marked "updated" with the bill's quantity next to the new one, and the
    // pharmacist checks it before accepting (or sends a changed bill, or refuses). Nothing is packed unchecked.
    const kept = qi.rows
      .map((i) => (want.has(i.id) ? { ...i, quoted: Number(i.quantity), quantity: want.get(i.id)! } : { ...i, quoted: Number(i.quantity) }))
      .filter((i) => i.quantity > 0);
    if (!kept.length) throw new BadRequestException(tt('Keep at least one medicine.', 'کم از کم ایک دوا رکھیں۔'));
    const changed = qi.rows.some((i) => want.has(i.id) && want.get(i.id) !== Number(i.quantity));
    const lines: LineIn[] = kept.map((i) => ({
      variantId: i.variant_id, productName: [i.medicine_name, i.strength].filter(Boolean).join(' '),
      variantLabel: i.unit_label, unitType: i.unit_type ?? 'pack', unitValue: Number(i.unit_value ?? 1),
      quantity: i.quantity, unitPrice: Number(i.unit_price),
      quotedQuantity: i.quoted, supplyMax: i.max_quantity == null ? null : Number(i.max_quantity),
    }));
    const order = await this.insertOrder(c, {
      customerId, store, flow: 'prescription_quote', lines, quotationId, requestId: q.request_id,
      deliveryMode: q.delivery_mode,
      quotedDeliveryFee: Number(q.delivery_fee), group, customerChanged: changed, discountPct: Number(q.discount_pct ?? 0),
      inp: { storeId: q.store_id, addressText: q.delivery_address, lat: q.lat, lng: q.lng, paymentMethod },
    });
    return order;
  }

  // ------------------------------------------------------------------
  // FLOW 3: an order from the business's own website (API key) or its SAB KUCH order page
  // ------------------------------------------------------------------
  /**
   * lines: catalog items (variantId) and/or free text lines with the website's own price. Delivery is by
   * the store's own riders unless it uses platform riders. Same stock, commission and history as an app order.
   */
  async createExternal(customerId: string, storeId: string, inp: CheckoutInput, lines: LineIn[],
                       source: 'website' | 'widget', externalRef: string | null) {
    const result = await this.db.tx(async (c) => {
      const store = await this.assertStoreCanSell(storeId, c);
      if (!lines.length) throw new BadRequestException(tt('The order must have at least one item.', 'آرڈر میں کم از کم ایک چیز ہونی چاہیے۔'));
      return this.insertOrder(c, {
        customerId, store, flow: 'direct_cart', lines, inp, source, externalRef,
        deliveryMode: inp.deliveryMode ?? (store.has_own_riders ? 'store_rider' : 'platform_rider'),
      });
    });
    this.afterPlaced(result);
    return result;
  }

  /** Price and name of catalog items for an outside order (only this store's, only available ones). */
  async catalogLines(storeId: string, items: { variantId: string; quantity: number }[]): Promise<LineIn[]> {
    if (!items.length) return [];
    const r = await this.db.query(
      `SELECT v.id, p.name, p.is_rx_only, v.label, v.unit_type, v.unit_value, COALESCE(v.discount_price, v.price) AS unit_price
       FROM product_variants v JOIN products p ON p.id = v.product_id
       WHERE v.id = ANY($1::uuid[]) AND p.store_id = $2 AND v.is_available AND p.is_available`,
      [items.map((i) => i.variantId), storeId]);
    const byId = new Map(r.rows.map((x) => [x.id, x]));
    return items.map((i) => {
      const v = byId.get(i.variantId);
      if (!v) throw new BadRequestException({ message: tt('This item was not found in this shop.', 'یہ چیز اس دکان میں نہیں ملی۔'), variantId: i.variantId });
      if (v.is_rx_only) throw new BadRequestException(tt('Prescription medicines cannot be ordered from the website.', 'نسخے والی دوا ویب سائٹ سے نہیں منگوا سکتے۔'));
      return { variantId: v.id, productName: v.name, variantLabel: v.label, unitType: v.unit_type,
               unitValue: Number(v.unit_value), quantity: i.quantity, unitPrice: Number(v.unit_price) };
    });
  }

  /** Shared insert: freezes prices + commission, deducts stock, writes items + history. */
  async insertOrder(c: PoolClient, a: {
    customerId: string; store: any; flow: 'direct_cart' | 'prescription_quote'; lines: LineIn[];
    inp: CheckoutInput; deliveryMode: DeliveryMode; quotationId?: string; requestId?: string; quotedDeliveryFee?: number;
    source?: 'app' | 'website' | 'widget'; externalRef?: string | null; group?: GroupPart; customerChanged?: boolean;
    /** The pharmacy's percent off the medicines (from its bill); the same percent holds if quantities change. */
    discountPct?: number;
  }) {
    // 1. Stock: conditional decrement, fails if anyone else bought the last unit first.
    for (const l of a.lines) {
      if (!l.variantId) continue;
      const ok = await this.db.one(
        `UPDATE product_variants SET stock_quantity = stock_quantity - $2, updated_at = NOW()
         WHERE id = $1 AND (NOT track_stock OR stock_quantity >= $2) RETURNING stock_quantity`,
        [l.variantId, l.quantity], c);
      if (!ok) throw new ConflictException({ code: 'OUT_OF_STOCK', variantId: l.variantId, name: l.productName,
        message: tt(`${l.productName} is not in stock in this quantity. Lower the quantity.`, `${l.productName} اتنی تعداد میں موجود نہیں۔ تعداد کم کریں۔`) });
    }

    // SAB KUCH riders switched off (pilot): the shop delivers this order itself.
    a = { ...a, deliveryMode: await effectiveDeliveryMode(this.db, a.deliveryMode, c) };

    // 2. Money
    const subtotal = round2(a.lines.reduce((s, l) => s + l.unitPrice * l.quantity, 0));
    if (subtotal < Number(a.store.min_order_amount ?? 0)) throw new BadRequestException(`Minimum order is Rs ${a.store.min_order_amount}`);
    const d = await quoteDelivery(this.db, a.store.id, a.inp.lng, a.inp.lat, a.deliveryMode, c);
    const deliveryFee = a.group ? a.group.deliveryFee : (a.quotedDeliveryFee ?? d.deliveryFee);
    // The rider's share comes from the fee the customer actually pays (a pharmacy quote may differ from the zone fee).
    const platform = a.deliveryMode === 'platform_rider';
    const riderFee = platform ? riderShare(deliveryFee) : 0;
    // Multi-shop order: a rider who carries only this shop's pack (no other stop of the group) earns the full fee.
    const riderFeeSolo = platform && a.group ? riderShare(a.group.deliveryFeeNormal) : null;
    // The pharmacy's discount is its own bill line; commission is on what the pharmacy actually charges.
    const discountPct = Number(a.discountPct ?? 0);
    const discount = rxDiscount(subtotal, discountPct);
    const { rate, amount: commission, base: commissionBase, source: commissionSource } =
      await resolveCommission(this.db, a.store.id, subtotal, c, discount);
    const total = round2(subtotal - discount + deliveryFee);
    const status: OrderStatus = a.inp.paymentMethod === 'COD' ? 'placed' : 'pending_payment';

    // 3. Order
    const order = await this.db.one(
      `INSERT INTO orders (order_number, customer_id, store_id, vertical_id, city_id, zone_id, order_flow,
          prescription_request_id, quotation_id, delivery_address, delivery_location, delivery_distance_m, delivery_mode,
          status, subtotal, delivery_fee, total_amount, commission_rate, commission_amount, rider_fee, payment_method, customer_note,
          source, external_ref, commission_base, commission_source, group_id, rider_fee_solo, delivery_fee_normal, customer_changed,
          discount_pct, discount_amount)
       VALUES (next_order_number($1), $2, $3, $4, $5, $6, $7, $8, $9, $10,
          ST_SetSRID(ST_MakePoint($11,$12),4326)::geography, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27,
          $28, $29, $30, $31, $32, $33)
       RETURNING id, order_number, status, total_amount, delivery_otp, customer_changed`,
      [a.store.city_slug, a.customerId, a.store.id, a.store.vertical_id, a.store.city_id, d.zoneId, a.flow,
       a.requestId ?? null, a.quotationId ?? null, a.inp.addressText, a.inp.lng, a.inp.lat, d.distanceM, a.deliveryMode,
       status, subtotal, deliveryFee, total, rate, commission, riderFee, a.inp.paymentMethod, a.inp.note ?? null,
       a.source ?? 'app', a.externalRef ?? null, commissionBase, commissionSource,
       a.group?.groupId ?? null, riderFeeSolo, a.group ? a.group.deliveryFeeNormal : null, !!a.customerChanged,
       discountPct, discount], c);

    for (const l of a.lines) {
      await this.db.query(
        `INSERT INTO order_items (order_id, variant_id, product_name, variant_label, unit_type, unit_value, quantity, unit_price, line_total,
           quoted_quantity, supply_max)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [order.id, l.variantId, l.productName, l.variantLabel, l.unitType, l.unitValue, l.quantity, l.unitPrice,
         round2(l.unitPrice * l.quantity), l.quotedQuantity ?? null, l.supplyMax ?? null], c);
      if (l.variantId) {
        await this.db.query(
          `INSERT INTO inventory_movements (variant_id, delta, reason, order_id) VALUES ($1, $2, 'sale', $3)`,
          [l.variantId, -l.quantity, order.id], c);
      }
    }
    await this.db.query(
      `INSERT INTO order_status_history (order_id, to_status, actor_user_id) VALUES ($1, $2, $3)`,
      [order.id, status, a.customerId], c);
    return { ...order, storeId: a.store.id, customerId: a.customerId, flow: a.flow, subtotal, discount, deliveryFee };
  }

  /**
   * The customer said yes to the pharmacy's own bill, as it stands: the pharmacy already agreed to these medicines
   * and prices, so it does not have to accept again. The order goes straight to packing (ORDER_PACK_MIN).
   * Only when the customer changed quantities does the pharmacist still check and accept it first.
   * Call inside the transaction that placed the order (or that marked it paid). Returns the order's status now.
   */
  async startPackingIfAgreed(c: PoolClient, orderId: string): Promise<OrderStatus> {
    const o = await this.db.one(
      `SELECT status, order_flow, customer_changed, change_status FROM orders WHERE id = $1`, [orderId], c);
    if (!o) return 'placed';
    if (o.status !== 'placed' || o.order_flow !== 'prescription_quote' || o.customer_changed || o.change_status) return o.status;
    await this.transition(orderId, 'accepted', null, 'Customer ne pharmacy ka bill maan liya: packing shuru', c);
    return 'accepted';
  }

  /** Call after COMMIT: notify the store (only once the order is actually payable). */
  afterPlaced(o: { id: string; order_number: string; status: string; total_amount: string; storeId: string; flow: string;
                   customer_changed?: boolean }) {
    if (o.status !== 'placed' && !(o.status === 'accepted' && o.flow === 'prescription_quote')) return;
    this.rt.toStore(o.storeId, 'order.new',
      { orderId: o.id, orderNumber: o.order_number, flow: o.flow, total: Number(o.total_amount), updated: !!o.customer_changed,
        packNow: o.status === 'accepted' });
  }

  // ------------------------------------------------------------------
  // Status machine
  // ------------------------------------------------------------------
  async transition(orderId: string, to: OrderStatus, actorUserId: string | null, note?: string, c?: PoolClient) {
    const run = async (tx: PoolClient) => {
      const o = await this.db.one(`SELECT * FROM orders WHERE id = $1 FOR UPDATE`, [orderId], tx);
      if (!o) throw new NotFoundException();
      if (!ORDER_TRANSITIONS[o.status as OrderStatus].includes(to)) {
        throw new ConflictException(`Cannot move order from ${o.status} to ${to}`);
      }
      const ts: Partial<Record<OrderStatus, string>> = { accepted: 'accepted_at', picked_up: 'picked_up_at', delivered: 'delivered_at' };
      await this.db.query(
        `UPDATE orders SET status = $2::order_status, updated_at = NOW() ${ts[to] ? `, ${ts[to]} = NOW()` : ''},
           cancel_reason = CASE WHEN $2::text IN ('cancelled','rejected') THEN $3 ELSE cancel_reason END
         WHERE id = $1`, [orderId, to, note ?? null], tx);
      await this.db.query(
        `INSERT INTO order_status_history (order_id, from_status, to_status, actor_user_id, note) VALUES ($1,$2,$3,$4,$5)`,
        [orderId, o.status, to, actorUserId, note ?? null], tx);
      if (to === 'cancelled' || to === 'rejected') await this.restock(orderId, tx);
      return o;
    };
    const o = c ? await run(c) : await this.db.tx(run);
    this.rt.toOrder(orderId, 'order.status', { orderId, status: to, at: new Date().toISOString(), note });
    this.rt.toUser(o.customer_id, 'order.status', { orderId, status: to, at: new Date().toISOString(), note });
    return { ok: true };
  }

  /**
   * Multi-shop order: the customer cancelled a shop's part. If no part still open pays the full ("main trip")
   * delivery fee, the open part with the highest normal fee becomes the main trip and pays its normal fee, so
   * cancelling the main shop cannot keep the extra-stop discount on the others. A part that a rider already
   * took, or that was paid online, is left as it is (the company carries the difference there).
   * Returns the order whose fee went up, if any.
   */
  async replanGroupDelivery(groupId: string, c: PoolClient): Promise<{ orderId: string; customerId: string; fee: number; status: OrderStatus } | null> {
    await this.db.query(`SELECT id FROM order_groups WHERE id = $1 FOR UPDATE`, [groupId], c);
    const parts = (await this.db.query(
      `SELECT id, customer_id, status, rider_id, payment_status, delivery_fee, delivery_fee_normal, total_amount
       FROM orders WHERE group_id = $1 AND delivery_mode = 'platform_rider' AND status NOT IN ('cancelled','rejected')
       FOR UPDATE`, [groupId], c)).rows;
    if (!parts.length) return null;
    if (parts.some((p) => p.delivery_fee_normal == null || Number(p.delivery_fee) >= Number(p.delivery_fee_normal))) return null;
    const open = parts
      .filter((p) => ['pending_payment', 'placed', 'accepted', 'ready_for_pickup'].includes(p.status) && !p.rider_id && p.payment_status !== 'paid')
      .sort((a, b) => Number(b.delivery_fee_normal) - Number(a.delivery_fee_normal));
    const lead = open[0];
    if (!lead) return null;
    const fee = Number(lead.delivery_fee_normal);
    const diff = round2(fee - Number(lead.delivery_fee));
    if (diff <= 0) return null;
    const notice = `The other shop's part of this order was cancelled, so this shop is now the main delivery trip. Delivery fee is Rs ${fee} (was Rs ${Number(lead.delivery_fee)}).`;
    await this.db.query(
      `UPDATE orders SET delivery_fee = $2, total_amount = total_amount + $3, rider_fee = $4,
         customer_notice = TRIM(BOTH E'\n' FROM COALESCE(customer_notice, '') || E'\n' || $5), updated_at = NOW()
       WHERE id = $1`, [lead.id, fee, diff, riderShare(fee), notice], c);
    await this.db.query(
      `UPDATE order_groups g SET delivery_fee = x.fee, delivery_saving = GREATEST(0, x.normal - x.fee), total_amount = x.total, updated_at = NOW()
       FROM (SELECT COALESCE(sum(delivery_fee),0) AS fee, COALESCE(sum(COALESCE(delivery_fee_normal, delivery_fee)),0) AS normal,
                    COALESCE(sum(total_amount),0) AS total
             FROM orders WHERE group_id = $1 AND status NOT IN ('cancelled','rejected')) x
       WHERE g.id = $1`, [groupId], c);
    return { orderId: lead.id, customerId: lead.customer_id, fee, status: lead.status as OrderStatus };
  }

  /** Customer cancels one order; in a multi-shop order the delivery fees of the other shops are planned again. */
  async cancelByCustomer(orderId: string, customerId: string, reason?: string) {
    const moved = await this.db.tx(async (c) => {
      const o = await this.db.one(`SELECT group_id FROM orders WHERE id = $1`, [orderId], c);
      await this.transition(orderId, 'cancelled', customerId, reason, c);
      return o?.group_id ? this.replanGroupDelivery(o.group_id, c) : null;
    });
    if (moved) this.rt.toUser(moved.customerId, 'order.status', { orderId: moved.orderId, status: moved.status, at: new Date().toISOString(),
      note: `Delivery fee is now Rs ${moved.fee}` });
    return { ok: true };
  }

  /**
   * Pharmacy accepts an order the customer updated, but has less of a medicine whose quantity the customer raised.
   * It sends what it has: never less than its own bill said (a cut below the bill needs the customer's yes through
   * "Bill badlein"), never more than the customer asked. The bill, stock and commission follow; the customer is told.
   */
  async acceptWithTrims(orderId: string, actorUserId: string, trims: { itemId: string; quantity: number }[]) {
    if (!trims.length) return this.transition(orderId, 'accepted', actorUserId);
    let note = '';
    await this.db.tx(async (c) => {
      const o = await this.db.one(`SELECT * FROM orders WHERE id = $1 FOR UPDATE`, [orderId], c);
      if (!o) throw new NotFoundException();
      if (o.status !== 'placed') throw new ConflictException(tt('This order has already moved ahead.', 'یہ آرڈر پہلے ہی آگے بڑھ چکا۔'));
      if (!o.customer_changed) throw new BadRequestException(tt('The customer did not change quantities in this order.', 'اس آرڈر میں کسٹمر نے تعداد نہیں بدلی۔'));
      if (o.payment_status === 'paid') throw new BadRequestException(tt('Paid online already: use "Change bill" to lower quantities.', 'آن لائن پیسے مل چکے: تعداد کم کرنے کے لیے "بل بدلیں" استعمال کریں۔'));
      const items = (await this.db.query(`SELECT * FROM order_items WHERE order_id = $1 FOR UPDATE`, [orderId], c)).rows;
      const lines: string[] = [];
      const seen = new Set<string>();
      for (const t of trims) {
        const it = items.find((i) => String(i.id) === String(t.itemId));
        if (!it || seen.has(String(it.id))) throw new BadRequestException(tt('This medicine is not in this order.', 'یہ دوا اس آرڈر میں نہیں۔'));
        seen.add(String(it.id));
        const now = Number(it.quantity);
        const quoted = it.quoted_quantity == null ? null : Number(it.quoted_quantity);
        if (quoted == null || now <= quoted) throw new BadRequestException(tt(`${it.product_name}: the customer did not raise this quantity.`, `${it.product_name}: کسٹمر نے اس کی تعداد نہیں بڑھائی۔`));
        const q = Number(t.quantity);
        if (!Number.isInteger(q) || q < quoted || q >= now) {
          throw new BadRequestException(tt(`${it.product_name}: enter ${quoted} to ${now - 1} (the bill had ${quoted}).`, `${it.product_name}: ${quoted} سے ${now - 1} تک لکھیں (بل میں ${quoted} تھی)۔`));
        }
        const back = now - q;
        await this.db.query(`UPDATE order_items SET quantity = $2, line_total = $3 WHERE id = $1`,
          [it.id, q, round2(Number(it.unit_price) * q)], c);
        if (it.variant_id) {
          await this.db.query(`UPDATE product_variants SET stock_quantity = stock_quantity + $2 WHERE id = $1`, [it.variant_id, back], c);
          await this.db.query(`INSERT INTO inventory_movements (variant_id, delta, reason, order_id) VALUES ($1,$2,'cancel_restock',$3)`,
            [it.variant_id, back, orderId], c);
        }
        const name = [it.product_name, it.variant_label].filter(Boolean).join(' ');
        lines.push(q === quoted
          ? `${name}: you raised it from ${quoted} to ${now}, but that much is not in stock. The earlier quantity ${quoted} is being sent.`
          : `${name}: you raised it from ${quoted} to ${now}, the pharmacy has only ${q}. ${q} is being sent.`);
      }
      const sub = round2(items.reduce((t, i) => {
        const tr = trims.find((x) => String(x.itemId) === String(i.id));
        return t + Number(i.unit_price) * (tr ? Number(tr.quantity) : Number(i.quantity));
      }, 0));
      // The pharmacy's discount stays the same percent of the new medicine total.
      const disc = Number(o.discount_pct ?? 0) > 0 ? rxDiscount(sub, Number(o.discount_pct)) : Number(o.discount_amount ?? 0);
      const newTotal = round2(sub - disc + Number(o.delivery_fee));
      const terms = await commissionTerms(this.db, o.store_id, c);
      const base = round2(sub - disc);
      const comm = applyCommission(terms, base);
      note = lines.join('\n') + `\nNew bill: Rs ${newTotal}.`;
      await this.db.query(
        `UPDATE orders SET subtotal = $2, discount_amount = $9, total_amount = $3, commission_rate = $4, commission_amount = $5,
           commission_base = $6, commission_source = $7, customer_notice = $8, updated_at = NOW()
         WHERE id = $1`, [orderId, sub, newTotal, comm.rate, comm.amount, base, terms.source, note, disc], c);
      if (o.group_id) {
        await this.db.query(
          `UPDATE order_groups g SET subtotal = x.sub, total_amount = x.total, updated_at = NOW()
           FROM (SELECT COALESCE(sum(subtotal),0) AS sub, COALESCE(sum(total_amount),0) AS total FROM orders WHERE group_id = $1) x
           WHERE g.id = $1`, [o.group_id], c);
      }
      await this.db.query(
        `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, before, after) VALUES ($1,'order.qty_trimmed','order',$2,$3,$4)`,
        [actorUserId, orderId, JSON.stringify({ subtotal: Number(o.subtotal) }), JSON.stringify({ subtotal: sub, trims })], c);
      await this.transition(orderId, 'accepted', actorUserId, note, c);
    });
    return { ok: true, notice: note };
  }

  private async restock(orderId: string, c: PoolClient) {
    const items = await this.db.query(`SELECT variant_id, quantity FROM order_items WHERE order_id = $1 AND variant_id IS NOT NULL`, [orderId], c);
    for (const i of items.rows) {
      await this.db.query(`UPDATE product_variants SET stock_quantity = stock_quantity + $2 WHERE id = $1`, [i.variant_id, i.quantity], c);
      await this.db.query(
        `INSERT INTO inventory_movements (variant_id, delta, reason, order_id) VALUES ($1,$2,'cancel_restock',$3)`,
        [i.variant_id, i.quantity, orderId], c);
    }
  }

  /**
   * Vendor marks the order packed: kick off delivery based on the chosen mode. A rider the pharmacy called while
   * packing already has the order, so it goes straight to "rider_assigned"; otherwise a rider is called now.
   */
  async markReady(orderId: string, actorUserId: string) {
    await this.transition(orderId, 'ready_for_pickup', actorUserId);
    const o = await this.db.one(
      `SELECT o.delivery_mode, o.rider_id, r.user_id AS rider_user_id FROM orders o LEFT JOIN riders r ON r.id = o.rider_id WHERE o.id = $1`, [orderId]);
    if (o.rider_id) await this.transition(orderId, 'rider_assigned', o.rider_user_id, 'Rider pehle se aa raha tha');
    else if (o.delivery_mode === 'platform_rider') {
      // SAB KUCH riders switched off after this order was made: the shop delivers it with its own rider.
      if (await platformRidersOn(this.db)) await this.dispatch.requestPlatformRider(orderId);
      else await this.db.query(`UPDATE orders SET delivery_mode = 'store_rider', rider_fee = 0 WHERE id = $1 AND rider_id IS NULL`, [orderId]);
    }
  }

  // ------------------------------------------------------------------
  // Delivery confirmation with the customer's 4-digit OTP
  // ------------------------------------------------------------------
  async confirmDelivery(riderUserId: string, orderId: string, otp: string) {
    if (!/^\d{4}$/.test(otp)) throw new BadRequestException(tt('The code has 4 digits.', 'کوڈ 4 ہندسوں کا ہوتا ہے۔'));
    const out = await this.db.tx(async (c) => {
      const o = await this.db.one(
        `SELECT o.*, r.user_id AS rider_user_id FROM orders o LEFT JOIN riders r ON r.id = o.rider_id
         WHERE o.id = $1 FOR UPDATE OF o`, [orderId], c);
      if (!o) throw new NotFoundException();
      if (o.rider_user_id !== riderUserId) throw new ForbiddenException(tt('This order is not yours.', 'یہ آرڈر آپ کا نہیں۔'));
      if (o.status !== 'picked_up') throw new ConflictException(`Order is ${o.status}`);
      if (o.delivery_otp_attempts >= 5) throw new ForbiddenException(tt('Too many wrong codes. Contact support.', 'بہت دفعہ غلط کوڈ۔ سپورٹ سے رابطہ کریں۔'));
      // A wrong code is counted here, under the row lock, so many tries sent at once cannot all pass the limit.
      if (o.delivery_otp !== otp) return { wrong: await this.countWrongOtp(orderId, c) };
      await this.transition(orderId, 'delivered', riderUserId, undefined, c);
      if (o.payment_method === 'COD') {
        await this.db.query(`UPDATE orders SET payment_status = 'paid' WHERE id = $1`, [orderId], c);
      }
      await this.ledger.settleOrder(orderId, c);       // commission, store share, rider earning, COD liability
      await this.outbox.emit(c, 'order.delivered', { order: o.order_number });
      // Free again unless the rider still carries another pack (one rider, several shops of one order).
      if (o.rider_id) {
        await this.db.query(
          `UPDATE riders SET is_busy = EXISTS (SELECT 1 FROM orders x WHERE x.rider_id = $1 AND x.id <> $2
                                                 AND x.status IN ('rider_assigned','picked_up'))
           WHERE id = $1`, [o.rider_id, orderId], c);
      }
      return o;
    });
    if ('wrong' in out) this.wrongDeliveryOtp(out.wrong);
    return { ok: true, orderId: out.id };
  }

  /** Counts one wrong delivery code inside the caller's locked transaction; returns the new count. */
  private async countWrongOtp(orderId: string, c: PoolClient): Promise<number> {
    const r = await this.db.one(
      `UPDATE orders SET delivery_otp_attempts = delivery_otp_attempts + 1 WHERE id = $1 RETURNING delivery_otp_attempts`, [orderId], c);
    return Number(r?.delivery_otp_attempts ?? 5);
  }

  /** Reports a wrong delivery code (5 wrong = locked). */
  private wrongDeliveryOtp(attempts: number): never {
    const left = Math.max(0, 5 - attempts);
    throw new BadRequestException(left > 0
      ? tt(`Wrong code. Check it and enter it again (${left} tries left).`, `کوڈ غلط ہے۔ دوبارہ چیک کر کے لکھیں (${left} کوشش باقی)۔`)
      : tt('Too many wrong codes. Contact support.', 'بہت دفعہ غلط کوڈ۔ سپورٹ سے رابطہ کریں۔'));
  }

  /** For store_rider orders the store confirms with the OTP itself (vendor panel). */
  async confirmDeliveryByStore(actorUserId: string, orderId: string, otp: string) {
    const res = await this.db.tx(async (c) => {
      const o = await this.db.one(`SELECT * FROM orders WHERE id = $1 FOR UPDATE`, [orderId], c);
      if (o.delivery_mode === 'platform_rider') throw new ForbiddenException('Platform rider must confirm');
      if (o.delivery_otp_attempts >= 5) throw new ForbiddenException(tt('Too many wrong codes. Contact support.', 'بہت دفعہ غلط کوڈ۔ سپورٹ سے رابطہ کریں۔'));
      if (o.delivery_otp !== otp) return { wrong: await this.countWrongOtp(orderId, c) };
      if (o.status === 'ready_for_pickup') await this.transition(orderId, 'picked_up', actorUserId, undefined, c);
      await this.transition(orderId, 'delivered', actorUserId, undefined, c);
      if (o.payment_method === 'COD') await this.db.query(`UPDATE orders SET payment_status='paid' WHERE id=$1`, [orderId], c);
      await this.ledger.settleOrder(orderId, c);
      await this.outbox.emit(c, 'order.delivered', { order: o.order_number });
      return { ok: true as const, wrong: undefined as number | undefined };
    });
    if (res.wrong !== undefined) this.wrongDeliveryOtp(res.wrong);
    return { ok: true };
  }

  async assertStoreCanSell(storeId: string, c: PoolClient) {
    const s = await this.db.one(
      `SELECT s.*, ci.slug AS city_slug, cv.min_order_amount
       FROM stores s JOIN cities ci ON ci.id = s.city_id
       JOIN verticals v ON v.id = s.vertical_id AND v.is_active
       JOIN city_verticals cv ON cv.city_id = s.city_id AND cv.vertical_id = s.vertical_id AND cv.is_active
       WHERE s.id = $1 AND s.is_verified`, [storeId], c);
    if (!s) throw new BadRequestException(tt('This service is not in your city yet.', 'یہ سروس ابھی آپ کے شہر میں نہیں۔'));
    if (!s.is_open) throw new BadRequestException(tt('The shop is closed right now.', 'دکان ابھی بند ہے۔'));
    return s;
  }
}
