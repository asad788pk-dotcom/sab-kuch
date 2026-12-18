import { BadRequestException, Body, Controller, Get, NotFoundException, Param, ParseIntPipe, Patch, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import type { AuthUser } from '../../common/auth/auth.types';
import { can } from '../../common/auth/permissions';
import { CurrentUser, Perm } from '../../common/auth/decorators';
import { DatabaseService } from '../../database/database.service';
import { applyCommission, commissionTerms, nextCommissionChange } from '../orders/pricing';
import { audit, dayRange, pkDateBetween, r2, sendCsv } from './util';
import { t as tt } from '../../common/i18n';

const money = z.coerce.number().min(0).max(10_000_000);
const NewPlan = z.object({
  scope: z.enum(['all', 'type', 'store']),
  verticalId: z.coerce.number().int().positive().optional(),
  storeId: z.string().uuid().optional(),
  cityId: z.coerce.number().int().positive().nullable().optional(),
  commissionType: z.enum(['percent', 'fixed']),
  rate: z.coerce.number().min(0).max(99.99).default(0),
  fixedAmount: money.default(0),
  minAmount: money.nullable().optional(),
  maxAmount: money.nullable().optional(),
  validFrom: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
  validTo: z.string().datetime({ offset: true }).or(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).nullable().optional(),
  note: z.string().trim().max(300).optional(),
}).superRefine((p, ctx) => {
  if (p.scope === 'type' && !p.verticalId) ctx.addIssue({ code: 'custom', message: tt('Choose the business type.', 'کاروبار کی قسم چنیں۔') });
  if (p.scope === 'store' && !p.storeId) ctx.addIssue({ code: 'custom', message: tt('Choose a business.', 'کاروبار چنیں۔') });
  if (p.minAmount != null && p.maxAmount != null && p.minAmount > p.maxAmount) ctx.addIssue({ code: 'custom', message: tt('Minimum cannot be larger than maximum.', 'کم سے کم، زیادہ سے زیادہ سے بڑا نہیں ہو سکتا۔') });
  if (p.commissionType === 'percent' && !(p.rate >= 0)) ctx.addIssue({ code: 'custom', message: tt('Enter the percent.', 'فیصد لکھیں۔') });
});

/** A plain date is the start of that day in Pakistan. */
const asTime = (v?: string | null) => (v == null ? null : /^\d{4}-\d{2}-\d{2}$/.test(v) ? `${v}T00:00:00+05:00` : v);

/**
 * Admin > Commission: the one form that drives all commission math.
 * A plan is never edited in place: a change is a new plan (the old one is ended), so every past order keeps the
 * rule it was made with and the history shows who changed what and when.
 */
@Controller('admin/commission')
export class CommissionController {
  constructor(private db: DatabaseService) {}

  /** Every business type with the rule in force now, and every plan (current, upcoming, ended). */
  @Perm('finance.view') @Get()
  async overview(@Query('storeId') storeId?: string) {
    const types = await this.db.query(
      `SELECT v.id, v.name, v.name_ur, v.slug, v.kind, v.is_active, v.commission_type, v.default_commission_rate::float AS default_rate,
              v.commission_fixed::float AS default_fixed,
              (SELECT count(*)::int FROM stores s WHERE s.vertical_id = v.id) AS businesses
       FROM verticals v ORDER BY v.display_order, v.id`);
    const plans = await this.db.query(
      `SELECT p.id::int, p.scope, p.vertical_id, p.store_id, p.city_id, p.commission_type, p.rate::float AS rate,
              p.fixed_amount::float AS fixed_amount, p.min_amount::float AS min_amount, p.max_amount::float AS max_amount,
              p.valid_from, p.valid_to, p.note, p.is_active, p.created_at, p.ended_at,
              v.name AS type_name, s.store_name, cu.full_name AS created_by_name, eu.full_name AS ended_by_name,
              CASE WHEN NOT p.is_active THEN 'off'
                   WHEN p.valid_from > NOW() THEN 'upcoming'
                   WHEN p.valid_to IS NOT NULL AND p.valid_to <= NOW() THEN 'ended'
                   ELSE 'active' END AS state
       FROM commission_plans p LEFT JOIN verticals v ON v.id = COALESCE(p.vertical_id, (SELECT vertical_id FROM stores WHERE id = p.store_id))
       LEFT JOIN stores s ON s.id = p.store_id
       LEFT JOIN users cu ON cu.id = p.created_by LEFT JOIN users eu ON eu.id = p.ended_by
       WHERE ($1::uuid IS NULL OR p.store_id = $1::uuid)
       ORDER BY p.is_active DESC, p.valid_from DESC, p.id DESC LIMIT 300`, [storeId && /^[0-9a-f-]{36}$/i.test(storeId) ? storeId : null]);
    return { types: types.rows, plans: plans.rows };
  }

  /** What a business pays right now, and on a sample bill (the form's "check karein" button). */
  @Perm('finance.view') @Get('preview')
  async preview(@Query('storeId') storeId: string, @Query('amount') amount = '1000') {
    if (!/^[0-9a-f-]{36}$/i.test(String(storeId ?? ''))) throw new BadRequestException(tt('Choose a business.', 'کاروبار چنیں۔'));
    const s = await this.db.one(`SELECT id, store_name FROM stores WHERE id = $1`, [storeId]);
    if (!s) throw new NotFoundException();
    const bill = Math.max(0, Math.min(10_000_000, Number(amount) || 0));
    const t = await commissionTerms(this.db, storeId);
    const out = applyCommission(t, bill);
    const next = await nextCommissionChange(this.db, storeId);
    const later = next ? { from: next.from, rule: next.terms, commission: applyCommission(next.terms, bill).amount } : null;
    return { store: s.store_name, rule: t, bill, commission: out.amount, effectivePercent: out.rate, businessGets: r2(bill - out.amount), next: later };
  }

  @Perm('commission.manage') @Post('plans')
  async create(@Body() raw: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const p = NewPlan.parse(raw);
    const from = asTime(p.validFrom) ?? new Date().toISOString();
    const to = asTime(p.validTo ?? null);
    if (to && Date.parse(to) <= Date.parse(from)) throw new BadRequestException(tt('The end date must be after the start date.', 'ختم ہونے کی تاریخ شروع سے بعد کی ہو۔'));
    return this.db.tx(async (c) => {
      if (p.scope === 'all') {
        // nothing to look up: every business
      } else if (p.scope === 'store') {
        const s = await this.db.one(`SELECT id FROM stores WHERE id = $1`, [p.storeId], c);
        if (!s) throw new NotFoundException(tt('Business not found.', 'کاروبار نہیں ملا۔'));
      } else {
        const v = await this.db.one(`SELECT id FROM verticals WHERE id = $1`, [p.verticalId], c);
        if (!v) throw new NotFoundException(tt('Business type not found.', 'کاروبار کی قسم نہیں ملی۔'));
      }
      const row = await this.db.one(
        `INSERT INTO commission_plans (scope, vertical_id, store_id, city_id, commission_type, rate, fixed_amount, min_amount, max_amount,
                                       valid_from, valid_to, note, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id::int, valid_from, valid_to`,
        [p.scope, p.scope === 'type' ? p.verticalId : null, p.scope === 'store' ? p.storeId : null, p.scope === 'store' ? null : p.cityId ?? null,
         p.commissionType, p.commissionType === 'percent' ? p.rate : 0, p.commissionType === 'fixed' ? p.fixedAmount : 0,
         p.minAmount ?? null, p.maxAmount ?? null, from, to, p.note ?? null, u.sub], c);
      await audit(this.db, c, u.sub, 'commission.plan_add', 'commission_plan', String(row.id), null, { ...p, validFrom: from, validTo: to }, req.ip);
      return { ok: true, id: row.id };
    });
  }

  /** End a plan now (or switch it off). It stays in the history; orders already made keep their commission. */
  @Perm('commission.manage') @Patch('plans/:id')
  async end(@Param('id', ParseIntPipe) id: number, @Body() raw: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const b = z.object({ action: z.enum(['end_now', 'switch_off']) }).parse(raw ?? {});
    return this.db.tx(async (c) => {
      const before = await this.db.one(`SELECT * FROM commission_plans WHERE id = $1 FOR UPDATE`, [id], c);
      if (!before) throw new NotFoundException();
      const after = b.action === 'switch_off'
        ? await this.db.one(`UPDATE commission_plans SET is_active = FALSE, ended_by = $2, ended_at = NOW() WHERE id = $1 RETURNING is_active, valid_to`, [id, u.sub], c)
        : await this.db.one(
          `UPDATE commission_plans SET valid_to = GREATEST(valid_from + INTERVAL '1 second', NOW()), ended_by = $2, ended_at = NOW()
           WHERE id = $1 RETURNING is_active, valid_to`, [id, u.sub], c);
      await audit(this.db, c, u.sub, `commission.plan_${b.action}`, 'commission_plan', String(id),
        { is_active: before.is_active, valid_to: before.valid_to }, after, req.ip);
      return { ok: true };
    });
  }

  /**
   * Commission earned in a period: per business type and per business (orders + service jobs).
   * ?format=csv gives the sheet.
   */
  @Perm('finance.view') @Get('report')
  async report(@Query('from') f: string, @Query('to') t: string, @Query('format') format: string,
               @CurrentUser() u: AuthUser, @Res() res: Response) {
    const { from, to } = dayRange(f, t, 30);
    const r = await this.db.query(
      `WITH o AS (
         SELECT store_id, count(*)::int AS orders, sum(subtotal - discount_amount) AS bills, sum(commission_amount) AS commission
         FROM orders WHERE status = 'delivered' AND ${pkDateBetween('delivered_at', 1, 2)} GROUP BY store_id),
       b AS (
         SELECT store_id, count(*)::int AS jobs, sum(final_amount) AS bills, sum(commission_amount) AS commission
         FROM service_bookings WHERE status = 'completed' AND ${pkDateBetween('completed_at', 1, 2)} GROUP BY store_id)
       SELECT s.id AS store_id, s.store_name, v.name AS business_type,
              COALESCE(o.orders, 0) AS orders, COALESCE(b.jobs, 0) AS service_jobs,
              round(COALESCE(o.bills, 0) + COALESCE(b.bills, 0), 2)::float AS bills,
              round(COALESCE(o.commission, 0) + COALESCE(b.commission, 0), 2)::float AS commission
       FROM stores s JOIN verticals v ON v.id = s.vertical_id
       LEFT JOIN o ON o.store_id = s.id LEFT JOIN b ON b.store_id = s.id
       WHERE o.store_id IS NOT NULL OR b.store_id IS NOT NULL
       ORDER BY commission DESC`, [from, to]);
    const byType = new Map<string, { business_type: string; orders: number; service_jobs: number; bills: number; commission: number }>();
    for (const x of r.rows) {
      const a = byType.get(x.business_type) ?? { business_type: x.business_type, orders: 0, service_jobs: 0, bills: 0, commission: 0 };
      a.orders += x.orders; a.service_jobs += x.service_jobs; a.bills = r2(a.bills + x.bills); a.commission = r2(a.commission + x.commission);
      byType.set(x.business_type, a);
    }
    if (format === 'csv') {
      if (!can(u, 'export.run')) throw new BadRequestException(tt('No permission to download sheets.', 'شیٹ نکالنے کی اجازت نہیں۔'));
      await audit(this.db, null, u.sub, 'export.commission', 'export', `${from}..${to}`, null, { rows: r.rowCount });
      sendCsv(res, `commission_${from}_${to}`, r.rows, ['business_type', 'store_name', 'orders', 'service_jobs', 'bills', 'commission']);
      return;
    }
    const total = [...byType.values()].reduce((s, x) => r2(s + x.commission), 0);
    res.json({ from, to, total, byType: [...byType.values()], byBusiness: r.rows });
  }
}
