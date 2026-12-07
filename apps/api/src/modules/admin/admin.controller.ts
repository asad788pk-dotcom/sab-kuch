import { Body, Controller, Get, Param, ParseIntPipe, ParseUUIDPipe, Patch, Query } from '@nestjs/common';
import { z } from 'zod';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Roles } from '../../common/auth/decorators';
import { DatabaseService } from '../../database/database.service';

const Verify = z.object({ isVerified: z.boolean() });

/**
 * Admin panel read models (one city at a time) plus store/rider verification.
 * Every write goes to audit_logs.
 */
@Controller('admin')
export class AdminController {
  constructor(private db: DatabaseService) {}

  /** Today's numbers for the dashboard. "Today" is Pakistan time. */
  @Roles('admin') @Get('cities/:cityId/overview')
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
              count(*) FILTER (WHERE status = 'ocr_failed')::int AS ocr_failed,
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

  @Roles('admin') @Get('cities/:cityId/orders')
  async orders(@Param('cityId', ParseIntPipe) cityId: number, @Query('status') status?: string) {
    const r = await this.db.query(
      `SELECT o.id, o.order_number, o.status, o.order_flow, o.total_amount::float AS total_amount, o.payment_method,
              o.created_at, o.delivered_at, s.store_name, ru.full_name AS rider_name, cu.phone AS customer_phone
       FROM orders o JOIN stores s ON s.id = o.store_id JOIN users cu ON cu.id = o.customer_id
       LEFT JOIN riders r ON r.id = o.rider_id LEFT JOIN users ru ON ru.id = r.user_id
       WHERE o.city_id = $1 AND ($2::order_status IS NULL OR o.status = $2::order_status)
       ORDER BY o.created_at DESC LIMIT 100`, [cityId, status || null]);
    return r.rows;
  }

  @Roles('admin') @Get('cities/:cityId/riders')
  async riders(@Param('cityId', ParseIntPipe) cityId: number) {
    const r = await this.db.query(
      `SELECT r.id, u.full_name, u.phone, r.rider_type, r.vehicle_type, r.is_verified, r.is_online, r.is_busy,
              r.cash_in_hand::float AS cash_in_hand, r.cod_limit::float AS cod_limit, r.rating_avg::float AS rating_avg,
              r.location_updated_at,
              (SELECT count(*) FROM orders o WHERE o.rider_id = r.id AND o.status = 'delivered'
                 AND (o.delivered_at AT TIME ZONE 'Asia/Karachi')::date = (NOW() AT TIME ZONE 'Asia/Karachi')::date)::int AS delivered_today
       FROM riders r JOIN users u ON u.id = r.user_id WHERE r.city_id = $1
       ORDER BY r.is_online DESC, u.full_name`, [cityId]);
    return r.rows;
  }

  @Roles('admin') @Get('cities/:cityId/stores')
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

  @Roles('admin') @Patch('stores/:id/verify')
  verifyStore(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    return this.setVerified('stores', 'store', id, Verify.parse(body).isVerified, u);
  }

  @Roles('admin') @Patch('riders/:id/verify')
  verifyRider(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    return this.setVerified('riders', 'rider', id, Verify.parse(body).isVerified, u);
  }

  /**
   * Audit log, newest first, keyset-paged by id (pass the last id as beforeId).
   * Filters: entityType (zone, store, rider, city_vertical, payout...), action prefix, actor phone/name.
   */
  @Roles('admin') @Get('audit')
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
