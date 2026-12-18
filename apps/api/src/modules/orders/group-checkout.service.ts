import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { rxDiscount, type DeliveryMode, type PaymentMethod } from '@sab/shared';
import { env } from '../../config/env';
import { DatabaseService } from '../../database/database.service';
import { PrescriptionsService } from '../prescriptions/prescriptions.service';
import { OrdersService, type LineIn } from './orders.service';
import { quoteDelivery, round2 } from './pricing';
import { t as tt } from '../../common/i18n';

/**
 * ONE CART, SEVERAL SHOPS, ONE PAYMENT ("multi-shop" / "Meri cart").
 *
 * The customer fills carts at several shops (each shop keeps its own cart, as before) and may also put a
 * pharmacist's prescription bill in the cart. At checkout all of them become ONE order group:
 *   - one sub-order per shop, each a normal order with its own bill number, the shop's own accept / reject,
 *     its own commission and its own ledger settlement, so each shop's account gets exactly its own bill;
 *   - the customer pays once (cash now; an online payment later pays the group total once);
 *   - delivery: the first platform-rider shop pays its normal fee, every further one only MULTI_SHOP_STOP_FEE.
 *     Dispatch asks the rider already carrying one shop's pack first, so one rider can collect from all shops.
 * Medicines keep every rule: prescription-only medicines never enter a shop cart; they come only on a
 * pharmacist's bill (quotation), accepted inside this checkout with the same checks as a single accept.
 */

export interface BasketPart {
  key: string;                         // 'shop:<storeId>' or 'rx:<quotationId>'
  kind: 'shop' | 'rx';
  storeId: string;
  storeName: string;                   // the customer only sees the code name ("Grocery #3FA1")
  typeName: string;
  typeSlug: string;
  color: string;
  quotationId?: string;
  requestId?: string;
  validUntil?: string;
  items: { variantId?: string | null; itemId?: string; name: string; label: string; quantity: number; quotedQuantity?: number; unitPrice: number; lineTotal: number; inStock: boolean }[];
  subtotal: number;
  /** The pharmacy's discount off the medicines (its own bill line); 0 for a shop's cart. */
  discount: number;
  deliveryMode: DeliveryMode;
  deliveryFeeNormal: number | null;    // the fee on its own (null until an address is chosen)
  deliveryFee: number | null;          // what this shop's delivery costs inside the one order
  total: number | null;
  problem: string | null;              // why this shop can't be ordered right now (closed, minimum, expired bill...)
  /** Internal: what checkout needs. */
  _lines?: LineIn[];
  _edits?: { id: string; quantity: number }[];
  _citySlug?: string;
  _cityId?: number;
}

export interface Basket {
  parts: BasketPart[];
  shopCount: number;
  subtotal: number;
  discount: number;
  deliveryFee: number | null;
  deliverySaving: number;
  total: number | null;
  canOrder: boolean;
  stopFee: number;
  maxShops: number;
}

/**
 * Delivery fees inside one multi-shop order. The platform-rider shop with the highest normal fee is the "main
 * trip" and pays it in full; every other platform-rider shop is an extra stop (MULTI_SHOP_STOP_FEE, never more
 * than its own normal fee). A shop that delivers with its own rider, or a pickup, keeps its own fee.
 */
export function planDeliveryFees(parts: { key: string; mode: DeliveryMode; normal: number }[], stopFee: number) {
  const out = new Map<string, number>();
  let lead: string | null = null;
  let best = -1;
  for (const p of parts) if (p.mode === 'platform_rider' && p.normal > best) { best = p.normal; lead = p.key; }
  for (const p of parts) {
    out.set(p.key, p.mode !== 'platform_rider' || p.key === lead ? round2(p.normal) : round2(Math.min(p.normal, stopFee)));
  }
  return out;
}

@Injectable()
export class GroupCheckoutService {
  constructor(private db: DatabaseService, private orders: OrdersService, private rx: PrescriptionsService) {}

  // ------------------------------------------------------------------
  // The whole cart (all shops + prescription bills), with delivery for an address if given
  // ------------------------------------------------------------------
  async basket(customerId: string, at?: { lat: number; lng: number }, c?: PoolClient): Promise<Basket> {
    const parts: BasketPart[] = [];

    // 1. Shop carts
    const rows = await this.db.query(
      `SELECT ca.store_id, partner_alias(s.id) AS store_name, v.name AS type_name, v.slug AS type_slug, v.color,
              s.is_open, s.is_verified, v.is_active AND COALESCE(cv.is_active, FALSE) AS live, s.has_own_riders,
              COALESCE(cv.min_order_amount, 0) AS min_order, ci.slug AS city_slug, s.city_id,
              ci2.variant_id, ci2.quantity, p.name, p.is_rx_only, v2.label, v2.unit_type, v2.unit_value, v2.max_per_order,
              COALESCE(v2.discount_price, v2.price) AS unit_price, (v2.is_available AND p.is_available) AS available,
              (NOT v2.track_stock OR v2.stock_quantity >= ci2.quantity) AS in_stock
       FROM carts ca JOIN cart_items ci2 ON ci2.cart_id = ca.id
       JOIN stores s ON s.id = ca.store_id JOIN verticals v ON v.id = s.vertical_id JOIN cities ci ON ci.id = s.city_id
       LEFT JOIN city_verticals cv ON cv.city_id = s.city_id AND cv.vertical_id = s.vertical_id
       JOIN product_variants v2 ON v2.id = ci2.variant_id JOIN products p ON p.id = v2.product_id
       WHERE ca.customer_id = $1
       ORDER BY ca.updated_at DESC, p.name`, [customerId], c);
    const byStore = new Map<string, any[]>();
    for (const r of rows.rows) byStore.set(r.store_id, [...(byStore.get(r.store_id) ?? []), r]);
    for (const [storeId, rs] of byStore) {
      const s = rs[0];
      const items = rs.map((r) => ({
        variantId: r.variant_id as string, name: r.name as string, label: (r.label ?? '') as string, quantity: Number(r.quantity),
        unitPrice: Number(r.unit_price), lineTotal: round2(Number(r.unit_price) * Number(r.quantity)), inStock: !!r.in_stock && !!r.available,
      }));
      const subtotal = round2(items.reduce((t, i) => t + i.lineTotal, 0));
      let problem: string | null = null;
      if (!s.is_verified || !s.live) problem = tt('This shop is not taking orders right now.', 'یہ دکان ابھی آرڈر نہیں لے رہی۔');
      else if (!s.is_open) problem = tt('The shop is closed right now.', 'دکان ابھی بند ہے۔');
      else if (rs.some((r) => r.is_rx_only)) problem = tt('Prescription medicines cannot go in the cart. Upload the prescription.', 'نسخے والی دوا کارٹ میں نہیں آ سکتی۔ نسخہ اپ لوڈ کریں۔');
      else if (items.some((i) => !i.inStock)) problem = tt('Some items are out of stock. Remove them.', 'کچھ چیزیں ختم ہو گئیں۔ انہیں ہٹا دیں۔');
      else if (rs.some((r) => r.max_per_order && Number(r.quantity) > Number(r.max_per_order))) problem = tt('An item\'s quantity is over the limit.', 'کسی چیز کی تعداد حد سے زیادہ ہے۔');
      else if (subtotal < Number(s.min_order)) problem = tt(`Buy at least Rs ${Number(s.min_order)} from this shop.`, `اس دکان سے کم از کم Rs ${Number(s.min_order)} کا سامان لیں۔`);
      parts.push({
        key: `shop:${storeId}`, kind: 'shop', storeId, storeName: s.store_name, typeName: s.type_name, typeSlug: s.type_slug, color: s.color,
        items, subtotal, discount: 0, deliveryMode: s.has_own_riders ? 'store_rider' : 'platform_rider',
        deliveryFeeNormal: null, deliveryFee: null, total: null, problem, _citySlug: s.city_slug, _cityId: s.city_id,
        _lines: rs.map((r) => ({
          variantId: r.variant_id, productName: r.name, variantLabel: r.label, unitType: r.unit_type,
          unitValue: Number(r.unit_value), quantity: Number(r.quantity), unitPrice: Number(r.unit_price),
        })),
      });
    }

    // 2. Prescription bills the customer put in the cart (pharmacist-approved; a changed quantity is shown to the pharmacist as an update)
    const qs = await this.db.query(
      `SELECT bq.quotation_id, bq.request_id, bq.items AS edits, q.store_id, q.status, q.valid_until, q.delivery_fee, q.delivery_mode,
              q.discount_pct,
              r.status AS r_status, partner_alias(q.store_id) AS store_name, v.name AS type_name, v.slug AS type_slug, v.color,
              ci.slug AS city_slug, s.city_id, s.is_open,
              ${at ? 'ST_Distance(r.delivery_location, ST_SetSRID(ST_MakePoint($2,$3),4326)::geography)::int' : 'NULL::int'} AS away_m
       FROM basket_quotations bq JOIN quotations q ON q.id = bq.quotation_id JOIN prescription_requests r ON r.id = bq.request_id
       JOIN stores s ON s.id = q.store_id JOIN verticals v ON v.id = s.vertical_id JOIN cities ci ON ci.id = s.city_id
       WHERE bq.customer_id = $1 ORDER BY bq.added_at`, at ? [customerId, at.lng, at.lat] : [customerId], c);
    for (const q of qs.rows) {
      const qi = await this.db.query(
        `SELECT id, medicine_name, strength, unit_label, quantity, unit_price FROM quotation_items
         WHERE quotation_id = $1 AND is_available ORDER BY id`, [q.quotation_id], c);
      const edits: { id: string; quantity: number }[] = Array.isArray(q.edits) ? q.edits : [];
      const want = new Map(edits.map((e) => [e.id, e.quantity]));
      const items = qi.rows
        .map((i) => ({ ...i, quantity: want.has(i.id) ? Number(want.get(i.id)) : Number(i.quantity), quoted: Number(i.quantity) }))
        .filter((i) => i.quantity > 0)
        .map((i) => ({
          itemId: i.id as string, name: [i.medicine_name, i.strength].filter(Boolean).join(' '), label: (i.unit_label ?? '') as string,
          quantity: i.quantity, quotedQuantity: i.quoted, unitPrice: Number(i.unit_price), lineTotal: round2(Number(i.unit_price) * i.quantity), inStock: true,
        }));
      let problem: string | null = null;
      if (q.status !== 'sent' || q.r_status !== 'quoted') problem = tt('This bill is closed now. Remove it from the cart.', 'یہ بل اب بند ہو چکا۔ کارٹ سے ہٹا دیں۔');
      else if (new Date(q.valid_until) < new Date()) problem = tt('This bill\'s time has run out. Send the prescription again.', 'اس بل کا وقت ختم ہو گیا۔ نسخہ دوبارہ بھیجیں۔');
      else if (!q.is_open) problem = tt('The pharmacy is closed right now.', 'فارمیسی ابھی بند ہے۔');
      else if (!items.length) problem = tt('Keep at least one medicine.', 'کم از کم ایک دوا رکھیں۔');
      else if (q.away_m != null && q.away_m > 2000) problem = tt('This prescription\'s address differs from the address you chose.', 'اس نسخے کا پتہ آپ کے چنے ہوئے پتے سے الگ ہے۔');
      const rxSub = round2(items.reduce((t, i) => t + i.lineTotal, 0));
      parts.push({
        key: `rx:${q.quotation_id}`, kind: 'rx', storeId: q.store_id, storeName: q.store_name, typeName: q.type_name,
        typeSlug: q.type_slug, color: q.color, quotationId: q.quotation_id, requestId: q.request_id,
        validUntil: new Date(q.valid_until).toISOString(), items,
        subtotal: rxSub, discount: rxDiscount(rxSub, Number(q.discount_pct ?? 0)), deliveryMode: q.delivery_mode,
        deliveryFeeNormal: Number(q.delivery_fee), deliveryFee: null, total: null, problem,
        _edits: edits, _citySlug: q.city_slug, _cityId: q.city_id,
      });
    }

    // 3. Delivery for the chosen address
    if (at) {
      for (const p of parts) {
        if (p.kind === 'rx') continue;   // the pharmacy's own quoted fee
        const d = await quoteDelivery(this.db, p.storeId, at.lng, at.lat, p.deliveryMode, c);
        p.deliveryFeeNormal = d.deliveryFee;
      }
      const fees = planDeliveryFees(
        parts.filter((p) => !p.problem).map((p) => ({ key: p.key, mode: p.deliveryMode, normal: p.deliveryFeeNormal ?? 0 })),
        env.MULTI_SHOP_STOP_FEE);
      for (const p of parts) {
        p.deliveryFee = fees.get(p.key) ?? p.deliveryFeeNormal;
        p.total = round2(p.subtotal - p.discount + (p.deliveryFee ?? 0));
      }
    }

    const ok = parts.filter((p) => !p.problem);
    const subtotal = round2(ok.reduce((t, p) => t + p.subtotal, 0));
    const discount = round2(ok.reduce((t, p) => t + p.discount, 0));
    const deliveryFee = at ? round2(ok.reduce((t, p) => t + (p.deliveryFee ?? 0), 0)) : null;
    const normal = at ? round2(ok.reduce((t, p) => t + (p.deliveryFeeNormal ?? 0), 0)) : 0;
    return {
      parts, shopCount: parts.length, subtotal, discount, deliveryFee,
      deliverySaving: at && deliveryFee != null ? round2(normal - deliveryFee) : 0,
      total: deliveryFee == null ? null : round2(subtotal - discount + deliveryFee),
      canOrder: ok.length > 0 && ok.length <= env.MULTI_SHOP_MAX_SHOPS,
      stopFee: env.MULTI_SHOP_STOP_FEE, maxShops: env.MULTI_SHOP_MAX_SHOPS,
    };
  }

  /** Customer view of the basket: no internal fields. */
  static publicBasket(b: Basket) {
    return { ...b, parts: b.parts.map(({ _lines, _edits, _citySlug, _cityId, ...p }) => p) };
  }

  // ------------------------------------------------------------------
  // Put a pharmacist's bill in the cart / take it out
  // ------------------------------------------------------------------
  async addQuotation(customerId: string, quotationId: string, edits?: { id: string; quantity: number }[]) {
    const q = await this.db.one(
      `SELECT q.id, q.status, q.valid_until, q.request_id, r.customer_id, r.status AS r_status
       FROM quotations q JOIN prescription_requests r ON r.id = q.request_id WHERE q.id = $1`, [quotationId]);
    if (!q || q.customer_id !== customerId) throw new NotFoundException();
    if (q.status !== 'sent' || q.r_status !== 'quoted' || new Date(q.valid_until) < new Date()) {
      throw new ConflictException(tt('This bill\'s time has run out or it is closed.', 'اس بل کا وقت ختم ہو گیا یا یہ بند ہو چکا۔'));
    }
    if (edits?.length) {
      const qi = await this.db.query(`SELECT id, quantity FROM quotation_items WHERE quotation_id = $1 AND is_available`, [quotationId]);
      const max = new Map(qi.rows.map((i) => [i.id, Number(i.quantity)]));
      for (const e of edits) {
        if (!max.has(e.id)) throw new BadRequestException(tt('This medicine is not in this bill.', 'یہ دوا اس بل میں نہیں۔'));
      }
      if (!qi.rows.some((i) => (edits.find((e) => e.id === i.id)?.quantity ?? Number(i.quantity)) > 0)) {
        throw new BadRequestException(tt('Keep at least one medicine.', 'کم از کم ایک دوا رکھیں۔'));
      }
    }
    // One pharmacy's bill per prescription: putting another one in replaces the first.
    await this.db.query(
      `INSERT INTO basket_quotations (customer_id, quotation_id, request_id, items) VALUES ($1, $2, $3, $4)
       ON CONFLICT (customer_id, request_id) DO UPDATE SET quotation_id = EXCLUDED.quotation_id, items = EXCLUDED.items, added_at = NOW()`,
      [customerId, quotationId, q.request_id, edits?.length ? JSON.stringify(edits) : null]);
    return { ok: true };
  }

  async removeQuotation(customerId: string, quotationId: string) {
    await this.db.query(`DELETE FROM basket_quotations WHERE customer_id = $1 AND quotation_id = $2`, [customerId, quotationId]);
    return { ok: true };
  }

  // ------------------------------------------------------------------
  // Checkout: every chosen shop becomes a sub-order of one group, in one transaction
  // ------------------------------------------------------------------
  async place(customerId: string, inp: {
    addressText: string; lat: number; lng: number; paymentMethod: PaymentMethod; note?: string; parts?: string[];
  }) {
    const res = await this.db.tx(async (c) => {
      // One checkout at a time per customer (a double tap must not make two groups).
      await this.db.query(`SELECT pg_advisory_xact_lock(hashtext('group-checkout:' || $1))`, [customerId], c);
      const b = await this.basket(customerId, { lat: inp.lat, lng: inp.lng }, c);
      const chosen = b.parts.filter((p) => !inp.parts?.length || inp.parts.includes(p.key));
      if (!chosen.length) throw new BadRequestException(tt('The cart is empty.', 'کارٹ خالی ہے۔'));
      if (chosen.length > env.MULTI_SHOP_MAX_SHOPS) {
        throw new BadRequestException(tt(`At most ${env.MULTI_SHOP_MAX_SHOPS} shops in one order. Take the rest in the next order.`, `ایک آرڈر میں زیادہ سے زیادہ ${env.MULTI_SHOP_MAX_SHOPS} دکانیں۔ باقی اگلے آرڈر میں لیں۔`));
      }
      const bad = chosen.find((p) => p.problem);
      if (bad) throw new BadRequestException(`${bad.storeName}: ${bad.problem}`);
      // The fee plan for exactly the shops being ordered now.
      const fees = planDeliveryFees(chosen.map((p) => ({ key: p.key, mode: p.deliveryMode, normal: p.deliveryFeeNormal ?? 0 })),
        env.MULTI_SHOP_STOP_FEE);

      const first = chosen[0];
      const g = await this.db.one(
        `INSERT INTO order_groups (group_number, customer_id, city_id, delivery_address, delivery_location, payment_method, customer_note)
         VALUES (next_group_number($1), $2, $3, $4, ST_SetSRID(ST_MakePoint($5,$6),4326)::geography, $7, $8)
         RETURNING id, group_number`,
        [first._citySlug, customerId, first._cityId, inp.addressText, inp.lng, inp.lat, inp.paymentMethod, inp.note ?? null], c);

      const shopOrders: any[] = [];
      const rxAccepted: Awaited<ReturnType<PrescriptionsService['acceptQuotationTx']>>[] = [];
      for (const p of chosen) {
        const group = { groupId: g.id, deliveryFee: fees.get(p.key)!, deliveryFeeNormal: p.deliveryFeeNormal ?? 0 };
        try {
          if (p.kind === 'shop') {
            const store = await this.orders.assertStoreCanSell(p.storeId, c);
            const o = await this.orders.insertOrder(c, {
              customerId, store, flow: 'direct_cart', lines: p._lines!, deliveryMode: p.deliveryMode, group,
              inp: { storeId: p.storeId, addressText: inp.addressText, lat: inp.lat, lng: inp.lng, paymentMethod: inp.paymentMethod, note: inp.note },
            });
            await this.db.query(`DELETE FROM carts WHERE customer_id = $1 AND store_id = $2`, [customerId, p.storeId], c);
            shopOrders.push(o);
          } else {
            rxAccepted.push(await this.rx.acceptQuotationTx(c, customerId, p.quotationId!, inp.paymentMethod,
              p._edits?.length ? p._edits : undefined, group));
          }
        } catch (e: any) {
          // Name the shop so the customer knows which part to fix; the whole checkout is rolled back.
          const status = typeof e?.getStatus === 'function' ? e.getStatus() : 500;
          const body = typeof e?.getResponse === 'function' ? e.getResponse() : null;
          const msg = body?.code === 'OUT_OF_STOCK' ? tt(`${body.name} is out of stock.`, `${body.name} ختم ہو گیا۔`)
            : typeof body?.message === 'string' ? body.message : typeof body === 'string' ? body : e?.message;
          if (status < 500) throw new BadRequestException(`${p.storeName}: ${msg}`);
          throw e;
        }
      }
      const t = await this.db.one(
        `UPDATE order_groups g SET shop_count = x.n, subtotal = x.sub, delivery_fee = x.fee, delivery_saving = GREATEST(0, x.normal - x.fee),
                total_amount = x.total, updated_at = NOW()
         FROM (SELECT count(*)::int AS n, COALESCE(sum(subtotal),0) AS sub, COALESCE(sum(delivery_fee),0) AS fee,
                      COALESCE(sum(COALESCE(delivery_fee_normal, delivery_fee)),0) AS normal, COALESCE(sum(total_amount),0) AS total
               FROM orders WHERE group_id = $1) x
         WHERE g.id = $1 RETURNING g.total_amount, g.shop_count, g.delivery_saving`, [g.id], c);
      return { g, t, shopOrders, rxAccepted };
    });
    for (const o of res.shopOrders) this.orders.afterPlaced(o);
    for (const r of res.rxAccepted) this.rx.afterQuotationAccepted(r);
    return {
      groupId: res.g.id, groupNumber: res.g.group_number, total: Number(res.t.total_amount), shopCount: res.t.shop_count,
      deliverySaving: Number(res.t.delivery_saving),
      orders: [...res.shopOrders, ...res.rxAccepted.map((r) => r.order)].map((o) => ({ id: o.id, orderNumber: o.order_number, status: o.status })),
    };
  }

  // ------------------------------------------------------------------
  // Customer views of a placed multi-shop order: one total, one bill per shop
  // ------------------------------------------------------------------
  async mine(customerId: string) {
    const r = await this.db.query(
      `SELECT g.id, g.group_number, g.total_amount, g.shop_count, g.payment_method, g.created_at,
              (SELECT json_agg(json_build_object('status', o.status) ORDER BY o.created_at) FROM orders o WHERE o.group_id = g.id) AS parts
       FROM order_groups g WHERE g.customer_id = $1 ORDER BY g.created_at DESC LIMIT 20`, [customerId]);
    return r.rows.map((g) => ({ ...g, total_amount: Number(g.total_amount), status: groupStatus((g.parts ?? []).map((p: any) => p.status)) }));
  }

  async view(customerId: string, groupId: string) {
    const g = await this.db.one(
      `SELECT id, group_number, customer_id, delivery_address, payment_method, payment_status, shop_count, subtotal, delivery_fee,
              delivery_saving, total_amount, customer_note, created_at
       FROM order_groups WHERE id = $1`, [groupId]);
    if (!g) throw new NotFoundException();
    if (g.customer_id !== customerId) throw new ForbiddenException();
    delete g.customer_id;
    const os = await this.db.query(
      `SELECT o.id, o.order_number, o.status, o.order_flow, o.subtotal, o.discount_amount, o.delivery_fee, o.total_amount, o.delivery_mode,
              partner_alias(COALESCE(o.original_store_id, o.store_id)) AS store_name, v.name AS type_name, v.color,
              CASE WHEN o.status IN ('rider_assigned','picked_up','ready_for_pickup') THEN o.delivery_otp END AS delivery_otp,
              o.rider_id IS NOT NULL AS has_rider,
              (SELECT json_agg(json_build_object('name', i.product_name, 'label', i.variant_label, 'quantity', i.quantity,
                                                 'unit_price', i.unit_price, 'line_total', i.line_total) ORDER BY i.id)
               FROM order_items i WHERE i.order_id = o.id) AS items
       FROM orders o JOIN verticals v ON v.id = o.vertical_id WHERE o.group_id = $1 ORDER BY o.created_at, o.order_number`, [groupId]);
    // Same rider for several shops: the customer sees one rider coming with several packs.
    const live = os.rows.filter((o) => !['cancelled', 'rejected'].includes(o.status));
    const due = live.reduce((t, o) => t + Number(o.total_amount), 0);
    return {
      ...g, subtotal: Number(g.subtotal), delivery_fee: Number(g.delivery_fee), delivery_saving: Number(g.delivery_saving),
      discount: round2(os.rows.reduce((t, o) => t + Number(o.discount_amount ?? 0), 0)),
      total_amount: Number(g.total_amount), amount_due: round2(due),
      status: groupStatus(os.rows.map((o) => o.status)),
      orders: os.rows.map((o) => ({
        ...o, subtotal: Number(o.subtotal), discount_amount: Number(o.discount_amount ?? 0), delivery_fee: Number(o.delivery_fee), total_amount: Number(o.total_amount),
        items: (o.items ?? []).map((i: any) => ({ ...i, unit_price: Number(i.unit_price), line_total: Number(i.line_total) })),
      })),
    };
  }

  /** Cancel every shop's part that no shop has started yet; parts already being packed stay (the customer is told). */
  async cancel(customerId: string, groupId: string, reason?: string) {
    const g = await this.db.one(`SELECT customer_id FROM order_groups WHERE id = $1`, [groupId]);
    if (!g) throw new NotFoundException();
    if (g.customer_id !== customerId) throw new ForbiddenException();
    const os = await this.db.query(`SELECT id, status FROM orders WHERE group_id = $1`, [groupId]);
    let cancelled = 0, started = 0;
    for (const o of os.rows) {
      if (['pending_payment', 'placed'].includes(o.status)) { await this.orders.transition(o.id, 'cancelled', customerId, reason); cancelled++; }
      else if (!['cancelled', 'rejected', 'delivered'].includes(o.status)) started++;
    }
    // Parts already being packed stay: one of them may now be the main delivery trip.
    if (cancelled && started) await this.db.tx((c) => this.orders.replanGroupDelivery(groupId, c));
    return { ok: true, cancelled, started,
      message: started ? tt(`${started} shop(s) have started work; contact the helpline to cancel them.`, `${started} دکان(وں) نے کام شروع کر دیا، انہیں کینسل کرنے کے لیے ہیلپ لائن سے رابطہ کریں۔`) : undefined };
  }
}

/** One word for the whole order, from its shops' statuses. */
export function groupStatus(statuses: string[]) {
  const open = statuses.filter((s) => !['cancelled', 'rejected'].includes(s));
  if (!open.length) return 'cancelled';
  if (open.every((s) => s === 'delivered')) return 'delivered';
  if (open.some((s) => s === 'delivered')) return 'partly_delivered';
  if (open.some((s) => ['rider_assigned', 'picked_up'].includes(s))) return 'on_the_way';
  if (open.some((s) => ['accepted', 'preparing', 'ready_for_pickup'].includes(s))) return 'preparing';
  if (open.every((s) => s === 'pending_payment')) return 'pending_payment';
  return 'placed';
}
