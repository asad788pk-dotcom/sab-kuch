import { maskForRole } from '../../common/security/mask.interceptor';
import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, ParseUUIDPipe, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { assertStoreAccess } from '../../common/auth/auth.guard';
import type { AuthUser } from '../../common/auth/auth.types';
import { can } from '../../common/auth/permissions';
import { CurrentUser, Perm, Roles } from '../../common/auth/decorators';
import { DatabaseService } from '../../database/database.service';
import { LedgerService } from '../wallet/ledger.service';
import { audit, dayRange, pkDateBetween, r2, sendCsv } from './util';
import { t as tt, tSql } from '../../common/i18n';

/** Same window in every sheet: the delivery's Pakistan date. */
const D = (col: string) => pkDateBetween(col, 2, 3);

/**
 * Ledgers (hisaab): a rider's deliveries and money, a business's bills, commission and payouts, and the
 * one-click trail of any order (who picked it up where and when, when it reached the customer).
 * Riders and businesses see only their own; staff with ledger.view see everyone.
 */
@Controller()
export class LedgersController {
  constructor(private db: DatabaseService, private ledger: LedgerService) {}

  // ------------------------------------------------------------------ rider
  /** Rider app "Mera hisaab": today's (or any period's) deliveries, earnings, cash and deposits. */
  @Roles('rider') @Get('rider/ledger')
  async myLedger(@CurrentUser() u: AuthUser, @Query('from') f?: string, @Query('to') t?: string) {
    if (!u.riderId) throw new ForbiddenException();
    return this.riderLedger(u.riderId, dayRange(f, t, 1), false);
  }

  @Perm('ledger.view') @Get('admin/ledgers/riders')
  async riders(@Query('from') f: string, @Query('to') t: string, @Query('format') format: string,
               @CurrentUser() u: AuthUser, @Res() res: Response) {
    const { from, to } = dayRange(f, t, 7);
    const r = await this.db.query(
      `SELECT r.id AS rider_id, u.full_name AS rider, u.phone, r.rider_type, r.is_online, r.cash_in_hand::float AS cash_in_hand,
              COALESCE(x.deliveries, 0) AS deliveries, COALESCE(x.earnings, 0)::float AS earnings, COALESCE(x.cash, 0)::float AS cash_collected,
              x.first_pickup, x.last_delivery, COALESCE(w.balance, 0)::float AS wallet_balance
       FROM riders r JOIN users u ON u.id = r.user_id
       LEFT JOIN wallets w ON w.owner_type = 'rider' AND w.owner_id = r.id
       LEFT JOIN LATERAL (
         SELECT count(*)::int AS deliveries, sum(o.rider_fee) AS earnings,
                sum(CASE WHEN o.payment_method = 'COD' THEN o.total_amount ELSE 0 END) AS cash,
                min(o.picked_up_at) AS first_pickup, max(o.delivered_at) AS last_delivery
         FROM orders o WHERE o.rider_id = r.id AND o.status = 'delivered' AND ${D('o.delivered_at')}) x ON TRUE
       WHERE $1::text IS NOT NULL
       ORDER BY deliveries DESC, rider`, ['x', from, to]);
    if (format === 'csv') return this.csv(u, res, `riders_${from}_${to}`, r.rows, 'export.riders_ledger');
    res.json(maskForRole(u, { from, to, riders: r.rows }));
  }

  @Perm('ledger.view') @Get('admin/ledgers/riders/:riderId')
  async riderDetail(@Param('riderId', ParseUUIDPipe) riderId: string, @Query('from') f: string, @Query('to') t: string,
                    @Query('format') format: string, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const range = dayRange(f, t, 7);
    const out = await this.riderLedger(riderId, range, true);
    if (format === 'csv') return this.csv(u, res, `rider_${out.rider.name ?? riderId}_${range.from}_${range.to}`, out.deliveries, 'export.rider_ledger');
    res.json(maskForRole(u, out));
  }

  private async riderLedger(riderId: string, { from, to }: { from: string; to: string }, staff: boolean) {
    const rider = await this.db.one(
      `SELECT r.id, u.full_name AS name, ${staff ? 'u.phone,' : ''} r.rider_type, r.vehicle_type, r.vehicle_reg_no, r.is_online,
              r.cash_in_hand::float AS cash_in_hand, r.cod_limit::float AS cod_limit, COALESCE(w.balance, 0)::float AS wallet_balance,
              r.money_mode, r.min_balance::float AS min_balance
       FROM riders r JOIN users u ON u.id = r.user_id LEFT JOIN wallets w ON w.owner_type = 'rider' AND w.owner_id = r.id
       WHERE r.id = $1`, [riderId]);
    if (!rider) throw new NotFoundException();
    const del = await this.db.query(
      `SELECT o.id AS order_id, o.order_number, o.payment_method, o.delivery_mode,
              s.store_name AS pickup_from, s.address AS pickup_address,
              o.delivery_address AS dropped_at, o.delivery_distance_m AS distance_m,
              (SELECT min(h.created_at) FROM order_status_history h WHERE h.order_id = o.id AND h.to_status = 'rider_assigned') AS assigned_at,
              o.picked_up_at, o.delivered_at,
              round(EXTRACT(EPOCH FROM (o.delivered_at - o.picked_up_at)) / 60)::int AS ride_minutes,
              CASE WHEN o.payment_method = 'COD' THEN o.total_amount ELSE 0 END::float AS cash_collected,
              o.rider_fee::float AS earning,
              CASE WHEN o.payment_method <> 'COD' THEN 'online'
                   WHEN o.rider_money_mode = 'advance' THEN ${tSql('from balance', 'بیلنس سے کٹا')}
                   WHEN cc.deposit_id IS NULL THEN ${tSql('with the rider', 'رائیڈر کے پاس')} ELSE ${tSql('deposited', 'جمع ہو گیا')} END AS cash_status
       FROM orders o JOIN stores s ON s.id = o.store_id LEFT JOIN cod_collections cc ON cc.order_id = o.id
       WHERE o.rider_id = $1 AND o.status = 'delivered' AND ${D('o.delivered_at')}
       ORDER BY o.delivered_at DESC LIMIT 2000`, [riderId, from, to]);
    const deposits = await this.db.query(
      `SELECT d.id, d.amount::float AS amount, d.method, d.reference_no, d.status, d.created_at, d.verified_at
       FROM cod_deposits d WHERE d.rider_id = $1 AND ${D('d.created_at')} ORDER BY d.created_at DESC`, [riderId, from, to]);
    const paid = await this.db.one(
      `SELECT COALESCE(sum(p.net_amount), 0)::float AS paid FROM payouts p JOIN wallets w ON w.id = p.wallet_id
       WHERE w.owner_type = 'rider' AND w.owner_id = $1 AND p.status = 'paid' AND ${D('p.paid_at')}`, [riderId, from, to]);
    const days = new Map<string, { date: string; deliveries: number; earnings: number; cash_collected: number }>();
    for (const d of del.rows) {
      const day = new Date(new Date(d.delivered_at).getTime() + 5 * 3600_000).toISOString().slice(0, 10);
      const a = days.get(day) ?? { date: day, deliveries: 0, earnings: 0, cash_collected: 0 };
      a.deliveries++; a.earnings = r2(a.earnings + d.earning); a.cash_collected = r2(a.cash_collected + d.cash_collected);
      days.set(day, a);
    }
    const sum = (k: string) => r2(del.rows.reduce((s, x) => s + Number(x[k] ?? 0), 0));
    return {
      from, to, rider,
      summary: {
        deliveries: del.rows.length,
        earnings: sum('earning'),
        cashCollected: sum('cash_collected'),
        depositedVerified: r2(deposits.rows.filter((d) => d.status === 'verified').reduce((s, d) => s + d.amount, 0)),
        depositsPending: r2(deposits.rows.filter((d) => d.status === 'pending').reduce((s, d) => s + d.amount, 0)),
        paidOut: paid?.paid ?? 0,
        /** Cash the rider still has to hand in (all time). */
        cashInHand: rider.cash_in_hand,
        /** Ledger balance: + company owes the rider, - rider holds company cash. */
        balance: rider.wallet_balance,
      },
      days: [...days.values()],
      deliveries: del.rows,
      deposits: deposits.rows,
    };
  }

  // ------------------------------------------------------------------ business (store / pharmacy / provider)
  /** Partner panel "Hisaab": bills, commission, what the company owes now, payouts and collections, for a period. */
  @Roles('vendor') @Get('stores/:storeId/ledger')
  async myStoreLedger(@Param('storeId', ParseUUIDPipe) storeId: string, @CurrentUser() u: AuthUser,
                      @Query('from') f: string, @Query('to') t: string, @Query('format') format: string, @Res() res: Response) {
    assertStoreAccess(u, storeId);
    const range = dayRange(f, t, 30);
    const out = await this.storeLedger(storeId, range);
    if (format === 'csv') return sendCsv(res, `hisaab_${range.from}_${range.to}`, out.orders);
    res.json(out);
  }

  @Perm('ledger.view') @Get('admin/ledgers/stores')
  async stores(@Query('from') f: string, @Query('to') t: string, @Query('format') format: string,
               @CurrentUser() u: AuthUser, @Res() res: Response) {
    const { from, to } = dayRange(f, t, 7);
    const r = await this.db.query(
      `SELECT s.id AS store_id, s.store_name, v.name AS business_type, s.has_own_riders,
              COALESCE(x.orders, 0) AS orders, COALESCE(x.bills, 0)::float AS bills, COALESCE(x.commission, 0)::float AS commission,
              COALESCE(b.jobs, 0) AS service_jobs, COALESCE(b.commission, 0)::float AS service_commission,
              COALESCE(w.balance, 0)::float AS balance_now,
              (SELECT COALESCE(sum(p.net_amount), 0)::float FROM payouts p WHERE p.wallet_id = w.id AND p.status IN ('draft','approved','processing')) AS payout_pending
       FROM stores s JOIN verticals v ON v.id = s.vertical_id
       LEFT JOIN wallets w ON w.owner_type = 'store' AND w.owner_id = s.id
       LEFT JOIN LATERAL (SELECT count(*)::int AS orders, sum(o.subtotal - o.discount_amount) AS bills, sum(o.commission_amount) AS commission
                          FROM orders o WHERE o.store_id = s.id AND o.status = 'delivered' AND ${D('o.delivered_at')}) x ON TRUE
       LEFT JOIN LATERAL (SELECT count(*)::int AS jobs, sum(sb.commission_amount) AS commission
                          FROM service_bookings sb WHERE sb.store_id = s.id AND sb.status = 'completed' AND ${D('sb.completed_at')}) b ON TRUE
       WHERE $1::text IS NOT NULL
       ORDER BY bills DESC, s.store_name`, ['x', from, to]);
    if (format === 'csv') return this.csv(u, res, `businesses_${from}_${to}`, r.rows, 'export.stores_ledger');
    res.json(maskForRole(u, { from, to, stores: r.rows }));
  }

  @Perm('ledger.view') @Get('admin/ledgers/stores/:storeId')
  async storeDetail(@Param('storeId', ParseUUIDPipe) storeId: string, @Query('from') f: string, @Query('to') t: string,
                    @Query('format') format: string, @CurrentUser() u: AuthUser, @Res() res: Response) {
    const range = dayRange(f, t, 30);
    const out = await this.storeLedger(storeId, range);
    if (format === 'csv') return this.csv(u, res, `business_${out.store.store_name}_${range.from}_${range.to}`, out.orders, 'export.store_ledger');
    res.json(maskForRole(u, out));
  }

  private async storeLedger(storeId: string, { from, to }: { from: string; to: string }) {
    const store = await this.db.one(
      `SELECT s.id, s.store_name, v.name AS business_type, v.kind, s.has_own_riders, COALESCE(w.balance, 0)::float AS balance_now, w.id AS wallet_id
       FROM stores s JOIN verticals v ON v.id = s.vertical_id LEFT JOIN wallets w ON w.owner_type = 'store' AND w.owner_id = s.id
       WHERE s.id = $1`, [storeId]);
    if (!store) throw new NotFoundException();
    // No customer name, number or address here: the business sees its orders by number only.
    const orders = await this.db.query(
      `SELECT o.order_number, o.delivered_at, o.payment_method, o.delivery_mode,
              (o.subtotal - o.discount_amount)::float AS bill, o.commission_rate::float AS commission_percent,
              o.commission_amount::float AS commission,
              (o.subtotal - o.discount_amount - o.commission_amount
                 + CASE WHEN o.delivery_mode = 'platform_rider' AND o.rider_id IS NOT NULL THEN 0 ELSE o.delivery_fee END)::float AS your_share,
              CASE WHEN o.payment_method <> 'COD' THEN 'company'
                   WHEN cc.rider_id IS NULL THEN ${tSql('with you', 'آپ کے پاس')}
                   WHEN o.rider_money_mode = 'advance' THEN ${tSql('paid to you in cash by the rider', 'رائیڈر نے آپ کو نقد دیا')}
                   WHEN cc.deposit_id IS NULL THEN ${tSql('with the rider', 'رائیڈر کے پاس')} ELSE ${tSql('company', 'کمپنی')} END AS cash_with
       FROM orders o LEFT JOIN cod_collections cc ON cc.order_id = o.id
       WHERE o.store_id = $1 AND o.status = 'delivered' AND ${D('o.delivered_at')}
       ORDER BY o.delivered_at DESC LIMIT 2000`, [storeId, from, to]);
    const jobs = await this.db.query(
      `SELECT booking_number, completed_at, final_amount::float AS bill, commission_amount::float AS commission
       FROM service_bookings WHERE store_id = $1 AND status = 'completed' AND ${D('completed_at')} ORDER BY completed_at DESC LIMIT 2000`,
      [storeId, from, to]);
    const payouts = await this.db.query(
      `SELECT p.id, p.period_start, p.period_end, p.net_amount::float AS amount, p.status, p.paid_at, p.transfer_ref
       FROM payouts p WHERE p.wallet_id = $1 ORDER BY p.period_start DESC LIMIT 30`, [store.wallet_id]);
    const collections = await this.db.query(
      `SELECT amount::float AS amount, method, reference_no, created_at FROM store_collections WHERE store_id = $1
       ORDER BY created_at DESC LIMIT 30`, [storeId]);
    const sum = (rows: any[], k: string) => r2(rows.reduce((s, x) => s + Number(x[k] ?? 0), 0));
    const pending = payouts.rows.filter((p) => ['draft', 'approved', 'processing'].includes(p.status));
    const { wallet_id, ...pub } = store;
    return {
      from, to, store: pub,
      summary: {
        orders: orders.rows.length,
        bills: sum(orders.rows, 'bill'),
        commission: sum(orders.rows, 'commission'),
        yourShare: sum(orders.rows, 'your_share'),
        serviceJobs: jobs.rows.length,
        serviceBills: sum(jobs.rows, 'bill'),
        serviceCommission: sum(jobs.rows, 'commission'),
        /** Cash the business itself collected (own rider / service visit) in this period. */
        cashAtBusiness: r2(orders.rows.filter((o) => o.cash_with === tt('with you', 'آپ کے پاس')).reduce((s, o) => s + o.bill, 0) + sum(jobs.rows, 'bill')),
        /** + company owes the business now; - the business owes the company commission. */
        balanceNow: store.balance_now,
        payoutSheetsPending: sum(pending, 'amount'),
        paidOutInPeriod: r2(payouts.rows.filter((p) => p.status === 'paid' && p.paid_at && String(new Date(p.paid_at).toISOString()).slice(0, 10) >= from).reduce((s, p) => s + p.amount, 0)),
      },
      orders: orders.rows,
      serviceJobs: jobs.rows,
      payouts: payouts.rows,
      collections: collections.rows,
    };
  }

  // ------------------------------------------------------------------ order trail
  /** One click: everything about one order, in time order. Money split only for finance staff. */
  @Perm('orders.view') @Get('admin/orders/:id/trail')
  async trail(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    const o = await this.db.one(
      `SELECT o.id, o.order_number, o.status, o.order_flow, o.source, o.payment_method, o.delivery_mode, o.created_at, o.placed_at,
              o.accepted_at, o.picked_up_at, o.delivered_at, o.cancel_reason, o.delivery_address, o.delivery_distance_m,
              o.subtotal::float AS subtotal, o.discount_amount::float AS discount, o.delivery_fee::float AS delivery_fee,
              o.total_amount::float AS total, o.commission_rate::float AS commission_percent, o.commission_amount::float AS commission,
              o.commission_source, o.rider_fee::float AS rider_fee, COALESCE(o.rider_money_mode, 'credit') AS rider_money_mode,
              cu.full_name AS customer_name, cu.phone AS customer_phone,
              s.id AS store_id, s.store_name, s.address AS store_address, s.phone AS store_phone, partner_alias(s.id) AS shown_to_customer_as,
              r.id AS rider_id, ru.full_name AS rider_name, ru.phone AS rider_phone, r.vehicle_reg_no,
              cc.collected_at AS cash_collected_at, cc.deposit_id IS NOT NULL AS cash_deposited, cc.settled_at AS cash_settled_at
       FROM orders o JOIN users cu ON cu.id = o.customer_id JOIN stores s ON s.id = o.store_id
       LEFT JOIN riders r ON r.id = o.rider_id LEFT JOIN users ru ON ru.id = r.user_id
       LEFT JOIN cod_collections cc ON cc.order_id = o.id
       WHERE o.id = $1`, [id]);
    if (!o) throw new NotFoundException();
    const steps = await this.db.query(
      `SELECT h.from_status, h.to_status, h.note, h.created_at, u.full_name AS by_name, u.role AS by_role
       FROM order_status_history h LEFT JOIN users u ON u.id = h.actor_user_id WHERE h.order_id = $1 ORDER BY h.created_at, h.id`, [id]);
    const moves = await this.db.query(
      `SELECT h.reason, h.created_at, fs.store_name AS from_store, ts.store_name AS to_store
       FROM order_handovers h JOIN stores fs ON fs.id = h.from_store_id LEFT JOIN stores ts ON ts.id = h.to_store_id
       WHERE h.order_id = $1 ORDER BY h.created_at`, [id]);
    const items = await this.db.query(`SELECT product_name, variant_label, quantity, unit_price::float AS unit_price, line_total::float AS line_total FROM order_items WHERE order_id = $1 ORDER BY id`, [id]);
    const tickets = await this.db.query(
      `SELECT id, ticket_number, status, category, subject, created_at FROM support_tickets WHERE order_id = $1 ORDER BY created_at`, [id]);
    const notes = await this.db.query(
      `SELECT n.kind, n.body, n.created_at, u.full_name AS author FROM order_notes n LEFT JOIN users u ON u.id = n.author_user_id
       WHERE n.order_id = $1 ORDER BY n.id`, [id]);
    const out: Record<string, unknown> = { ...o, steps: steps.rows, handovers: moves.rows, items: items.rows, tickets: tickets.rows, notes: notes.rows };
    if (!can(u, 'finance.view')) {
      for (const k of ['commission_percent', 'commission', 'commission_source', 'rider_fee']) delete out[k];
    } else {
      const S = r2(o.subtotal - o.discount);
      const platformRider = o.delivery_mode === 'platform_rider' && o.rider_id;
      out.money = {
        customerPaid: o.total,
        businessShare: r2(S - o.commission + (platformRider ? 0 : o.delivery_fee)),
        riderEarning: platformRider ? o.rider_fee : 0,
        companyIncome: r2(o.commission + (platformRider ? o.delivery_fee - o.rider_fee : 0)),
      };
    }
    return out;
  }

  // ------------------------------------------------------------------ collections (wasooli)
  /**
   * Businesses that owe the company: own-rider or service businesses keep the customer's cash, so their wallet
   * goes below zero by our commission. This is the sheet the office collects from.
   */
  @Perm('finance.view') @Get('admin/collections')
  async owed() {
    const owe = await this.db.query(
      `SELECT s.id AS store_id, s.store_name, v.name AS business_type, s.phone AS business_phone, (-w.balance)::float AS owes,
              (SELECT max(created_at) FROM store_collections sc WHERE sc.store_id = s.id) AS last_collected_at
       FROM wallets w JOIN stores s ON w.owner_type = 'store' AND s.id = w.owner_id JOIN verticals v ON v.id = s.vertical_id
       WHERE w.balance < 0 ORDER BY w.balance`);
    const recent = await this.db.query(
      `SELECT sc.id, s.store_name, sc.amount::float AS amount, sc.method, sc.reference_no, sc.note, sc.created_at, u.full_name AS by_name
       FROM store_collections sc JOIN stores s ON s.id = sc.store_id LEFT JOIN users u ON u.id = sc.created_by
       ORDER BY sc.created_at DESC LIMIT 50`);
    return { owed: owe.rows, total: r2(owe.rows.reduce((s, x) => s + x.owes, 0)), recent: recent.rows };
  }

  @Perm('finance.act') @Post('admin/collections')
  async collect(@Body() raw: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const b = z.object({
      storeId: z.string().uuid(),
      amount: z.number().positive().max(10_000_000),
      method: z.string().trim().min(2).max(30),
      referenceNo: z.string().trim().max(60).optional(),
      note: z.string().trim().max(300).optional(),
    }).parse(raw);
    return this.db.tx(async (c) => {
      const s = await this.db.one(`SELECT id FROM stores WHERE id = $1`, [b.storeId], c);
      if (!s) throw new NotFoundException();
      const w = await this.ledger.walletId(c, 'store', b.storeId);
      const bal = await this.db.one(`SELECT balance FROM wallets WHERE id = $1 FOR UPDATE`, [w], c);
      if (Number(bal.balance) + b.amount > 0.009) {
        throw new BadRequestException(tt(`This business owes only Rs ${r2(-Number(bal.balance))}. Do not enter a larger amount here.`, `اس کاروبار کا صرف Rs ${r2(-Number(bal.balance))} بقایا ہے۔ زیادہ رقم یہاں نہ لکھیں۔`));
      }
      const col = await this.db.one(
        `INSERT INTO store_collections (store_id, amount, method, reference_no, note, created_by) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [b.storeId, b.amount, b.method, b.referenceNo ?? null, b.note ?? null, u.sub], c);
      // The business's debt goes down; the money is now in our bank / office cash.
      const journal = await this.ledger.post(c, {
        type: 'store_collection', key: `collection:${col.id}`, createdBy: u.sub,
        description: `Wasooli ${b.method}${b.referenceNo ? ' ' + b.referenceNo : ''}`,
        entries: [
          { walletId: w, amount: b.amount, entryType: 'commission_collected' },
          { walletId: await this.ledger.systemWallet(c, 'platform_bank'), amount: -b.amount, entryType: 'commission_collected' },
        ],
      });
      await this.db.query(`UPDATE store_collections SET journal_id = $2 WHERE id = $1`, [col.id, journal], c);
      await audit(this.db, c, u.sub, 'collection.add', 'store', b.storeId, { balance: Number(bal.balance) }, b, req.ip);
      return { ok: true, id: col.id };
    });
  }

  // ------------------------------------------------------------------ helpers
  private async csv(u: AuthUser, res: Response, name: string, rows: Record<string, unknown>[], action: string) {
    if (!can(u, 'export.run')) throw new ForbiddenException(tt('No permission to download sheets.', 'شیٹ نکالنے کی اجازت نہیں۔'));
    await audit(this.db, null, u.sub, action, 'export', name, null, { rows: rows.length });
    sendCsv(res, name, rows);
  }
}
