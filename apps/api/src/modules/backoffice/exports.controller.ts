import { BadRequestException, Controller, ForbiddenException, Get, NotFoundException, Param, ParseUUIDPipe, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import type { AuthUser } from '../../common/auth/auth.types';
import { can, MASKED_ROLES, STAFF_ROLE_LIST } from '../../common/auth/permissions';
import { CurrentUser, Perm } from '../../common/auth/decorators';
import { maskForRole, maskValue } from '../../common/security/mask.interceptor';
import { DatabaseService } from '../../database/database.service';
import { audit, dayRange, pkDateBetween, sendCsv } from './util';
import { t as tt } from '../../common/i18n';

const KINDS = ['riders', 'businesses', 'customers', 'staff', 'orders', 'bookings', 'tickets', 'commission'] as const;
type Kind = (typeof KINDS)[number];
const PII = /(phone|cnic)/i;

/**
 * One-click sheets (CSV, opens in Excel) for every kind of person and record, plus one person's full file.
 * Every download is written to the audit log with who took it.
 */
@Controller('admin')
export class ExportsController {
  constructor(private db: DatabaseService) {}

  @Perm('export.run') @Get('export/:kind')
  async sheet(@Param('kind') kind: string, @Query('from') f: string, @Query('to') t: string,
              @CurrentUser() u: AuthUser, @Req() req: Request, @Res() res: Response) {
    if (!(KINDS as readonly string[]).includes(kind)) throw new BadRequestException(tt('This sheet does not exist.', 'یہ شیٹ موجود نہیں۔'));
    const { from, to } = dayRange(f, t, 30);
    const rows = this.protect(u, await this.rows(kind as Kind, from, to));
    await audit(this.db, null, u.sub, `export.${kind}`, 'export', `${kind}:${from}:${to}`, null, { rows: rows.length }, req.ip);
    sendCsv(res, `${kind}_${from}_${to}`, rows);
  }

  /** Everything about one person on one page: who they are, their orders / jobs / deliveries, money and complaints. */
  @Perm('people.view') @Get('people/:userId/file')
  async file(@Param('userId', ParseUUIDPipe) userId: string, @Query('format') format: string,
             @CurrentUser() u: AuthUser, @Req() req: Request, @Res() res: Response) {
    const p = await this.db.one(
      `SELECT u.id, u.full_name, u.phone, u.email, u.role, u.is_active, u.created_at, u.last_login_at, c.name AS city
       FROM users u LEFT JOIN cities c ON c.id = u.city_id WHERE u.id = $1`, [userId]);
    if (!p) throw new NotFoundException();
    const isStaff = (STAFF_ROLE_LIST as readonly string[]).includes(p.role);
    if (isStaff && !can(u, 'staff.manage')) throw new ForbiddenException(tt('Only the owner can see the staff file.', 'اسٹاف کی فائل صرف مالک دیکھ سکتا ہے۔'));
    const out: Record<string, any> = { person: p };
    if (p.role === 'customer') {
      out.orders = (await this.db.query(
        `SELECT o.order_number, o.status, o.created_at, o.delivered_at, o.total_amount::float AS total, o.payment_method,
                s.store_name AS business, v.name AS business_type
         FROM orders o JOIN stores s ON s.id = o.store_id JOIN verticals v ON v.id = o.vertical_id
         WHERE o.customer_id = $1 ORDER BY o.created_at DESC LIMIT 500`, [userId])).rows;
      out.bookings = (await this.db.query(
        `SELECT b.booking_number, b.status, b.created_at, b.completed_at, b.final_amount::float AS amount, s.store_name AS provider
         FROM service_bookings b LEFT JOIN stores s ON s.id = b.store_id WHERE b.customer_id = $1 ORDER BY b.created_at DESC LIMIT 500`, [userId])).rows;
    }
    if (p.role === 'rider') {
      const r = await this.db.one(`SELECT id, rider_type, vehicle_type, vehicle_reg_no, is_verified, cash_in_hand::float AS cash_in_hand FROM riders WHERE user_id = $1`, [userId]);
      out.rider = r;
      if (r) out.deliveries = (await this.db.query(
        `SELECT o.order_number, s.store_name AS pickup_from, o.picked_up_at, o.delivered_at, o.rider_fee::float AS earning,
                CASE WHEN o.payment_method = 'COD' THEN o.total_amount ELSE 0 END::float AS cash
         FROM orders o JOIN stores s ON s.id = o.store_id WHERE o.rider_id = $1 AND o.status = 'delivered'
         ORDER BY o.delivered_at DESC LIMIT 500`, [r.id])).rows;
    }
    if (p.role === 'vendor') {
      out.businesses = (await this.db.query(
        `SELECT s.id, s.store_name, v.name AS business_type, s.kyc_status, s.is_open, COALESCE(w.balance, 0)::float AS balance_now,
                (SELECT count(*)::int FROM orders o WHERE o.store_id = s.id AND o.status = 'delivered') AS delivered_orders,
                (SELECT COALESCE(sum(o.commission_amount), 0)::float FROM orders o WHERE o.store_id = s.id AND o.status = 'delivered') AS commission_total
         FROM stores s JOIN verticals v ON v.id = s.vertical_id LEFT JOIN wallets w ON w.owner_type = 'store' AND w.owner_id = s.id
         WHERE s.owner_user_id = $1 OR EXISTS (SELECT 1 FROM store_staff ss WHERE ss.store_id = s.id AND ss.user_id = $1)`, [userId])).rows;
    }
    out.complaints = (await this.db.query(
      `SELECT ticket_number, status, category, subject, created_at, resolved_at FROM support_tickets
       WHERE user_id = $1 OR created_by = $1 ORDER BY created_at DESC LIMIT 200`, [userId])).rows;
    await audit(this.db, null, u.sub, 'person.file', 'user', userId, null, { format: format === 'csv' ? 'csv' : 'view' }, req.ip);
    if (format === 'csv') {
      if (!can(u, 'export.run')) throw new ForbiddenException(tt('No permission to download sheets.', 'شیٹ نکالنے کی اجازت نہیں۔'));
      const list: Record<string, unknown>[] = out.orders ?? out.deliveries ?? out.businesses ?? out.bookings ?? [];
      return sendCsv(res, `person_${(p.full_name ?? 'file').replace(/\s+/g, '_')}`, this.protect(u, list.length ? list : [p]));
    }
    // Sent by hand, so the masking interceptor never sees it: mask here (call center gets phones half hidden).
    res.json(maskForRole(u, out));
  }

  private async rows(kind: Kind, from: string, to: string): Promise<Record<string, unknown>[]> {
    const q = (sql: string, p: unknown[] = []) => this.db.query(sql, p).then((r) => r.rows);
    switch (kind) {
      case 'riders':
        return q(`SELECT u.full_name AS name, u.phone, r.rider_type, r.vehicle_type, r.vehicle_reg_no, r.is_verified, r.is_online,
                         r.cash_in_hand::float AS cash_in_hand, COALESCE(w.balance, 0)::float AS balance, u.created_at AS joined,
                         (SELECT count(*)::int FROM orders o WHERE o.rider_id = r.id AND o.status = 'delivered' AND ${pkDateBetween('o.delivered_at', 1, 2)}) AS deliveries_in_period
                  FROM riders r JOIN users u ON u.id = r.user_id LEFT JOIN wallets w ON w.owner_type = 'rider' AND w.owner_id = r.id
                  ORDER BY u.full_name`, [from, to]);
      case 'businesses':
        return q(`SELECT s.store_name, v.name AS business_type, s.phone, s.address, s.kyc_status, s.is_verified, s.is_open, s.has_own_riders,
                         s.commission_rate::float AS own_commission_percent, COALESCE(w.balance, 0)::float AS balance,
                         ou.full_name AS owner, ou.phone AS owner_phone, s.created_at AS joined,
                         (SELECT count(*)::int FROM orders o WHERE o.store_id = s.id AND o.status = 'delivered' AND ${pkDateBetween('o.delivered_at', 1, 2)}) AS orders_in_period
                  FROM stores s JOIN verticals v ON v.id = s.vertical_id LEFT JOIN users ou ON ou.id = s.owner_user_id
                  LEFT JOIN wallets w ON w.owner_type = 'store' AND w.owner_id = s.id ORDER BY v.name, s.store_name`, [from, to]);
      case 'customers':
        return q(`SELECT u.full_name AS name, u.phone, c.name AS city, u.is_active, u.created_at AS joined, u.last_login_at,
                         (SELECT count(*)::int FROM orders o WHERE o.customer_id = u.id) AS orders_total,
                         (SELECT COALESCE(sum(o.total_amount), 0)::float FROM orders o WHERE o.customer_id = u.id AND o.status = 'delivered') AS spent_total
                  FROM users u LEFT JOIN cities c ON c.id = u.city_id WHERE u.role = 'customer' ORDER BY u.created_at DESC LIMIT 50000`);
      case 'staff':
        return q(`SELECT u.full_name AS name, u.phone, u.role, u.is_active, u.created_at AS joined, u.last_login_at
                  FROM users u WHERE u.role = ANY($1::user_role[]) ORDER BY u.role, u.full_name`, [STAFF_ROLE_LIST]);
      case 'orders':
        return q(`SELECT o.order_number, o.status, o.created_at, o.delivered_at, v.name AS business_type, s.store_name AS business,
                         ru.full_name AS rider, o.payment_method, o.delivery_mode, o.subtotal::float AS subtotal,
                         o.discount_amount::float AS discount, o.delivery_fee::float AS delivery_fee, o.total_amount::float AS total,
                         o.commission_rate::float AS commission_percent, o.commission_amount::float AS commission, o.rider_fee::float AS rider_fee
                  FROM orders o JOIN stores s ON s.id = o.store_id JOIN verticals v ON v.id = o.vertical_id
                  LEFT JOIN riders r ON r.id = o.rider_id LEFT JOIN users ru ON ru.id = r.user_id
                  WHERE ${pkDateBetween('o.created_at', 1, 2)} ORDER BY o.created_at DESC LIMIT 50000`, [from, to]);
      case 'bookings':
        return q(`SELECT b.booking_number, b.status, b.created_at, b.completed_at, v.name AS business_type, s.store_name AS provider,
                         b.visit_fee::float AS visit_fee, b.final_amount::float AS amount, b.commission_amount::float AS commission
                  FROM service_bookings b JOIN verticals v ON v.id = b.vertical_id LEFT JOIN stores s ON s.id = b.store_id
                  WHERE ${pkDateBetween('b.created_at', 1, 2)} ORDER BY b.created_at DESC LIMIT 50000`, [from, to]);
      case 'tickets':
        return q(`SELECT t.ticket_number, t.channel, t.party, t.category, t.priority, t.status, t.subject, t.created_at,
                         t.due_at, t.first_reply_at, t.resolved_at, (t.resolved_at > t.due_at OR (t.resolved_at IS NULL AND t.due_at < NOW())) AS late,
                         o.order_number, au.full_name AS assigned_to
                  FROM support_tickets t LEFT JOIN orders o ON o.id = t.order_id LEFT JOIN users au ON au.id = t.assigned_to
                  WHERE ${pkDateBetween('t.created_at', 1, 2)} ORDER BY t.created_at DESC LIMIT 50000`, [from, to]);
      case 'commission':
        return q(`SELECT o.order_number, o.delivered_at, v.name AS business_type, s.store_name AS business,
                         (o.subtotal - o.discount_amount)::float AS bill, o.commission_rate::float AS percent,
                         o.commission_amount::float AS commission, o.commission_source AS rule
                  FROM orders o JOIN stores s ON s.id = o.store_id JOIN verticals v ON v.id = o.vertical_id
                  WHERE o.status = 'delivered' AND ${pkDateBetween('o.delivered_at', 1, 2)} ORDER BY o.delivered_at DESC LIMIT 50000`, [from, to]);
    }
  }

  /** Call-center and marketing logins never get full numbers, even in a file. */
  private protect(u: AuthUser, rows: Record<string, unknown>[]) {
    if (!MASKED_ROLES.includes(u.role)) return rows;
    return rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, PII.test(k) && typeof v === 'string' ? maskValue(v) : v])));
  }
}
