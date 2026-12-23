import { Body, Controller, Get, Param, ParseIntPipe, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import { z } from 'zod';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Roles, Perm } from '../../common/auth/decorators';
import { DatabaseService } from '../../database/database.service';
import { t as tt } from '../../common/i18n';
import { RealtimeService } from '../realtime/realtime.service';
import { rxHolding } from '../orders/timers';

const Verify = z.object({ isVerified: z.boolean() });

/**
 * Admin panel read models (one city at a time) plus store/rider verification.
 * Every write goes to audit_logs.
 */
@Controller('admin')
export class AdminController {
  constructor(private db: DatabaseService, private rt: RealtimeService) {}

  /** Today's numbers for the dashboard. "Today" is Pakistan time. */
  @Perm('dashboard.view') @Get('cities/:cityId/overview')
  async overview(@Param('cityId', ParseIntPipe) cityId: number) {
    const today = `(NOW() AT TIME ZONE 'Asia/Karachi')::date`;
    const o = await this.db.one(
      `SELECT count(*)::int AS orders_today,
              count(*) FILTER (WHERE status = 'delivered')::int AS delivered_today,
              count(*) FILTER (WHERE status IN ('placed','accepted','ready_for_pickup','rider_assigned','picked_up'))::int AS live_orders,
              count(*) FILTER (WHERE status IN ('cancelled','rejected'))::int AS cancelled_today,
              COALESCE(sum(total_amount) FILTER (WHERE status = 'delivered'), 0)::float AS gmv_today,
              COALESCE(sum(commission_amount) FILTER (WHERE status = 'delivered'), 0)::float AS commission_today,
              COALESCE(avg(EXTRACT(EPOCH FROM (delivered_at - placed_at)) / 60) FILTER (WHERE status = 'delivered'), 0)::float AS avg_delivery_min
       FROM orders WHERE city_id = $1 AND (created_at AT TIME ZONE 'Asia/Karachi')::date = ${today}`, [cityId]);
    const rx = await this.db.one(
      `SELECT count(*)::int AS rx_today,
              count(*) FILTER (WHERE status = 'ocr_failed' OR ai_model = 'failed')::int AS ocr_failed,
              count(*) FILTER (WHERE ai_overall_confidence >= 0.85)::int AS ocr_confident,
              count(*) FILTER (WHERE status = 'accepted')::int AS rx_converted,
              count(*) FILTER (WHERE status = 'expired')::int AS rx_expired
       FROM prescription_requests WHERE city_id = $1 AND (created_at AT TIME ZONE 'Asia/Karachi')::date = ${today}`, [cityId]);
    const riders = await this.db.one(
      `SELECT count(*) FILTER (WHERE is_online)::int AS online, count(*) FILTER (WHERE is_online AND is_busy)::int AS busy,
              count(*) FILTER (WHERE NOT is_verified)::int AS awaiting_verification
       FROM riders WHERE city_id = $1`, [cityId]);
    const stores = await this.db.one(
      `SELECT count(*) FILTER (WHERE is_open AND is_verified)::int AS open, count(*) FILTER (WHERE NOT is_verified)::int AS awaiting_verification
       FROM stores WHERE city_id = $1`, [cityId]);
    const hourly = await this.db.query(
      `SELECT EXTRACT(HOUR FROM created_at AT TIME ZONE 'Asia/Karachi')::int AS hour, count(*)::int AS orders
       FROM orders WHERE city_id = $1 AND (created_at AT TIME ZONE 'Asia/Karachi')::date = ${today}
       GROUP BY 1 ORDER BY 1`, [cityId]);
    return { orders: o, prescriptions: rx, riders, stores, hourly: hourly.rows };
  }

  @Perm('orders.view') @Get('cities/:cityId/orders')
  async orders(@Param('cityId', ParseIntPipe) cityId: number, @Query('status') status?: string) {
    const r = await this.db.query(
      `SELECT o.id, o.order_number, o.status, o.order_flow, o.total_amount::float AS total_amount, o.payment_method,
              o.created_at, o.delivered_at, s.store_name, ru.full_name AS rider_name, cu.phone AS customer_phone,
              o.handover_count, o.change_status,
              (SELECT string_agg(fs.store_name || ' (' || CASE h.reason WHEN 'timeout' THEN 'waqt khatam' ELSE 'mana kiya' END || ')', ' → ' ORDER BY h.created_at)
               FROM order_handovers h JOIN stores fs ON fs.id = h.from_store_id WHERE h.order_id = o.id) AS handover_trail
       FROM orders o JOIN stores s ON s.id = o.store_id JOIN users cu ON cu.id = o.customer_id
       LEFT JOIN riders r ON r.id = o.rider_id LEFT JOIN users ru ON ru.id = r.user_id
       WHERE o.city_id = $1 AND ($2::order_status IS NULL OR o.status = $2::order_status)
       ORDER BY o.created_at DESC LIMIT 100`, [cityId, status || null]);
    return r.rows;
  }

  /**
   * Prescriptions (nuskhay) of the last 2 days, before and after they become orders:
   * status, how many pharmacies got it, prices sent, and the order if one was placed.
   */
  @Perm('rx.view') @Get('cities/:cityId/prescriptions')
  async prescriptions(@Param('cityId', ParseIntPipe) cityId: number) {
    const r = await this.db.query(
      `SELECT r.id, r.status, r.kind, r.created_at, r.expires_at, r.delivery_address, r.broadcast_radius_m,
              cu.full_name AS customer_name, cu.phone AS customer_phone,
              jsonb_array_length(COALESCE(r.ai_extracted_data->'medicines','[]'::jsonb)) AS lines,
              (SELECT count(*) FROM prescription_broadcasts b WHERE b.request_id = r.id)::int AS sent_to,
              (SELECT string_agg(s.store_name, ', ' ORDER BY b.distance_m) FROM prescription_broadcasts b JOIN stores s ON s.id = b.store_id
                 WHERE b.request_id = r.id) AS sent_to_names,
              (SELECT count(*) FROM quotations q WHERE q.request_id = r.id AND q.status IN ('sent','accepted'))::int AS quotes,
              o.order_number
       FROM prescription_requests r JOIN users cu ON cu.id = r.customer_id
       LEFT JOIN quotations aq ON aq.id = r.accepted_quotation_id
       LEFT JOIN orders o ON o.quotation_id = aq.id
       WHERE r.city_id = $1 AND r.created_at > NOW() - INTERVAL '2 days'
       ORDER BY r.created_at DESC LIMIT 100`, [cityId]);
    return r.rows;
  }

  /**
   * "Yeh nuskha kis pharmacy ko gaya, aur kis ko kyun nahi?" Every store of the city with its distance
   * to the customer and the first reason it did not get the prescription.
   */
  @Perm('rx.view') @Get('prescriptions/:id/reach')
  async reach(@Param('id', ParseUUIDPipe) id: string) {
    const r = await this.db.one(
      `SELECT id, city_id, status, expires_at, broadcast_radius_m, (status IN ('broadcasted','quoted') AND expires_at > NOW()) AS live
       FROM prescription_requests WHERE id = $1`, [id]);
    if (!r) return { stores: [] };
    const s = await this.db.query(
      `SELECT s.id, s.store_name, v.slug AS vertical, s.kyc_status, s.is_verified, s.is_open, s.service_radius_m,
              ST_Distance(s.location, r.delivery_location)::int AS distance_m,
              LEAST(r.broadcast_radius_m, s.service_radius_m) AS reach_m,
              COALESCE(cv.is_active, FALSE) AND v.is_active AS vertical_on,
              b.store_id IS NOT NULL AS got, b.seen_at, b.declined_at, COALESCE(${rxHolding('b')}, FALSE) AS holding,
              q.status AS quote_status, q.total_amount::float AS quote_total
       FROM prescription_requests r
       JOIN stores s ON s.city_id = r.city_id
       JOIN verticals v ON v.id = s.vertical_id
       LEFT JOIN city_verticals cv ON cv.city_id = s.city_id AND cv.vertical_id = s.vertical_id
       LEFT JOIN prescription_broadcasts b ON b.request_id = r.id AND b.store_id = s.id
       LEFT JOIN quotations q ON q.request_id = r.id AND q.store_id = s.id
       WHERE r.id = $1
       ORDER BY (b.store_id IS NOT NULL) DESC, (v.slug = 'pharmacy') DESC, ST_Distance(s.location, r.delivery_location)`, [id]);
    const km = (m: number) => `${(m / 1000).toFixed(1)} km`;
    // One pharmacy at a time: the line is the same order offerNext uses (open panel first, then nearest).
    const online = new Set(this.rt.onlineStoreIds());
    const held = s.rows.some((x) => x.holding);
    const line = s.rows
      .filter((x) => !x.got && x.vertical === 'pharmacy' && x.is_verified && x.vertical_on && x.is_open && x.distance_m <= x.reach_m)
      .sort((a, b) => Number(online.has(b.id)) - Number(online.has(a.id)) || a.distance_m - b.distance_m)
      .map((x) => x.id);
    const stores = s.rows.map((x) => {
      let reason: string;
      if (x.got) reason = x.quote_status ? tt(`Price sent (Rs ${x.quote_total})`, `قیمت بھیجی (Rs ${x.quote_total})`) : x.declined_at ? tt('Received, pharmacy declined', 'مل گیا، فارمیسی نے منع کیا') : x.holding ? tt('Received, waiting for the price', 'مل گیا، قیمت کا انتظار') : tt('Received, but its time ran out without an answer', 'مل گیا، مگر جواب کے بغیر وقت ختم ہو گیا');
      else if (x.vertical !== 'pharmacy') reason = tt(`Not a pharmacy (category: ${x.vertical})`, `فارمیسی نہیں (کیٹیگری: ${x.vertical})`);
      else if (!x.is_verified) reason = tt(`Not approved (${x.kyc_status})`, `منظور نہیں ہوئی (${x.kyc_status})`);
      else if (!x.vertical_on) reason = tt('Medicine is switched off in this city', 'اس شہر میں دوا کا خانہ بند ہے');
      else if (!x.is_open) reason = tt('Shop is closed ("Open shop" not pressed)', 'دکان بند ہے ("دکان کھولیں" نہیں دبایا)');
      else if (x.distance_m > x.reach_m) reason = tt(`Too far: customer is ${km(x.distance_m)} away, shop delivers only up to ${km(x.reach_m)}`, `دور ہے: کسٹمر ${km(x.distance_m)} پر، دکان صرف ${km(x.reach_m)} تک ڈیلیور کرتی ہے`);
      else if (r.live) {
        const n = line.indexOf(x.id) + 1;
        reason = n === 1 && !held
          ? tt('Gets it within a few seconds', 'چند سیکنڈ میں مل جائے گا')
          : tt(`In line, number ${n}: gets it when the pharmacy before it says no or its 1 minute ends`,
               `قطار میں نمبر ${n}: پہلے والی فارمیسی منع کرے یا اس کا 1 منٹ ختم ہو تو ملے گا`);
      }
      else reason = tt('The prescription was already closed', 'نسخہ بند ہو چکا تھا');
      if (x.vertical === 'pharmacy') reason += online.has(x.id) ? tt(' · panel open now', ' · پینل ابھی کھلا ہے') : tt(' · panel not open now', ' · پینل ابھی کھلا نہیں');
      return { ...x, reason };
    });
    return { request: r, stores };
  }

  @Perm('people.view') @Get('cities/:cityId/riders')
  async riders(@Param('cityId', ParseIntPipe) cityId: number) {
    const r = await this.db.query(
      `SELECT r.id, u.full_name, u.phone, r.rider_type, r.vehicle_type, r.is_verified, r.is_online, r.is_busy,
              r.cash_in_hand::float AS cash_in_hand, r.cod_limit::float AS cod_limit, r.rating_avg::float AS rating_avg,
              r.location_updated_at, r.money_mode, r.min_balance::float AS min_balance,
              (SELECT COALESCE(w.balance, 0)::float FROM wallets w WHERE w.owner_type = 'rider' AND w.owner_id = r.id) AS balance,
              ST_Y(r.current_location::geometry) AS lat, ST_X(r.current_location::geometry) AS lng,
              (SELECT count(*) FROM orders o WHERE o.rider_id = r.id AND o.status = 'delivered'
                 AND (o.delivered_at AT TIME ZONE 'Asia/Karachi')::date = (NOW() AT TIME ZONE 'Asia/Karachi')::date)::int AS delivered_today
       FROM riders r JOIN users u ON u.id = r.user_id WHERE r.city_id = $1
       ORDER BY r.is_online DESC, u.full_name`, [cityId]);
    return r.rows;
  }

  @Perm('people.view') @Get('cities/:cityId/stores')
  async stores(@Param('cityId', ParseIntPipe) cityId: number) {
    const r = await this.db.query(
      `SELECT s.id, s.store_name, v.name AS vertical, s.phone, s.address, s.license_or_reg_no, s.license_expiry,
              s.is_verified, s.is_open, s.commission_rate::float AS commission_rate, s.rating_avg::float AS rating_avg,
              (SELECT count(*) FROM store_staff st WHERE st.store_id = s.id AND st.role = 'pharmacist' AND st.is_active)::int AS pharmacists,
              ST_Y(s.location::geometry) AS lat, ST_X(s.location::geometry) AS lng
       FROM stores s JOIN verticals v ON v.id = s.vertical_id WHERE s.city_id = $1
       ORDER BY s.is_verified, s.store_name`, [cityId]);
    return r.rows;
  }

  @Perm('kyc.decide') @Patch('stores/:id/verify')
  verifyStore(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    return this.setVerified('stores', 'store', id, Verify.parse(body).isVerified, u);
  }

  @Perm('kyc.decide') @Patch('riders/:id/verify')
  verifyRider(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    return this.setVerified('riders', 'rider', id, Verify.parse(body).isVerified, u);
  }

  /**
   * Audit log, newest first, keyset-paged by id (pass the last id as beforeId).
   * Filters: entityType (zone, store, rider, city_vertical, payout...), action prefix, actor phone/name.
   */
  @Perm('audit.view') @Get('audit')
  async audit(
    @Query('entityType') entityType?: string, @Query('action') action?: string, @Query('actor') actor?: string,
    @Query('beforeId') beforeId?: string, @Query('limit') limit?: string,
  ) {
    const n = Math.min(Math.max(Number(limit) || 50, 1), 200);
    const r = await this.db.query(
      `SELECT a.id::text AS id, a.action, a.entity_type, a.entity_id, a.before, a.after, a.created_at,
              u.full_name AS actor_name, u.phone AS actor_phone, u.role AS actor_role
       FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_user_id
       WHERE ($1::text IS NULL OR a.entity_type = $1)
         AND ($2::text IS NULL OR a.action LIKE $2 || '%')
         AND ($3::text IS NULL OR u.phone LIKE '%' || $3 || '%' OR u.full_name ILIKE '%' || $3 || '%')
         AND ($4::bigint IS NULL OR a.id < $4)
       ORDER BY a.id DESC LIMIT $5`,
      [entityType || null, action || null, actor || null, beforeId && /^\d+$/.test(beforeId) ? beforeId : null, n]);
    const rows = r.rows;
    return { rows, nextBeforeId: rows.length === n ? rows[rows.length - 1].id : null };
  }

  private setVerified(table: 'stores' | 'riders', entity: string, id: string, isVerified: boolean, u: AuthUser) {
    return this.db.tx(async (c) => {
      // An unverified rider must also go offline so dispatch stops offering them jobs.
      const extra = table === 'riders' ? `, is_online = is_online AND $2` : '';
      const after = await this.db.one(`UPDATE ${table} SET is_verified = $2, kyc_status = CASE WHEN $2 THEN 'approved' ELSE kyc_status END${extra} WHERE id = $1 RETURNING id, is_verified`, [id, isVerified], c);
      await this.db.query(
        `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, before, after) VALUES ($1, $2, $3, $4, $5, $6)`,
        [u.sub, `${entity}.verify`, entity, id, { is_verified: !isVerified }, after], c);
      return after;
    });
  }
}
