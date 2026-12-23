import { can } from '../../common/auth/permissions';
import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { z } from 'zod';
import { pageNo } from '../../common/paging';
import { assertStoreAccess } from '../../common/auth/auth.guard';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Roles, Perm } from '../../common/auth/decorators';
import { DatabaseService } from '../../database/database.service';
import { LedgerService } from './ledger.service';
import { commissionTerms, nextCommissionChange } from '../orders/pricing';
import { PayoutsService } from './payouts.service';

@Controller()
export class WalletController {
  constructor(private db: DatabaseService, private ledger: LedgerService, private payouts: PayoutsService) {}

  /** Vendor: balance + statement */
  @Roles('vendor') @Get('stores/:storeId/wallet')
  async storeWallet(@Param('storeId', ParseUUIDPipe) storeId: string, @CurrentUser() u: AuthUser, @Query('page') page = '1') {
    assertStoreAccess(u, storeId);
    return this.statement('store', storeId, pageNo(page));
  }

  /**
   * Vendor "Hisaab": per delivered order what part is the pharmacy's (bill minus commission; delivery only when
   * its own rider delivered), where the customer's cash is now (rider / company / the shop itself),
   * and how much the company owes the shop (= wallet balance, paid out weekly).
   */
  @Roles('vendor') @Get('stores/:storeId/account')
  async storeAccount(@Param('storeId', ParseUUIDPipe) storeId: string, @CurrentUser() u: AuthUser) {
    assertStoreAccess(u, storeId);
    const rows = await this.db.query(
      `SELECT o.id, o.order_number, o.delivered_at, o.delivery_mode, o.payment_method,
              (o.subtotal - o.discount_amount)::float AS bill, o.delivery_fee::float AS delivery_fee,
              o.total_amount::float AS customer_paid, o.commission_amount::float AS commission,
              (o.subtotal - o.discount_amount - o.commission_amount
                 + CASE WHEN o.delivery_mode = 'platform_rider' AND o.rider_id IS NOT NULL THEN 0 ELSE o.delivery_fee END)::float AS your_share,
              CASE WHEN o.payment_method <> 'COD' THEN 'company'
                   WHEN cc.rider_id IS NULL OR o.rider_money_mode = 'advance' THEN 'shop'
                   WHEN cc.deposit_id IS NULL THEN 'rider'
                   ELSE 'company' END AS cash_with,
              (o.payment_method = 'COD' AND o.rider_money_mode = 'advance' AND o.delivery_mode = 'platform_rider') AS paid_by_rider
       FROM orders o LEFT JOIN cod_collections cc ON cc.order_id = o.id
       WHERE o.store_id = $1 AND o.status = 'delivered'
       ORDER BY o.delivered_at DESC LIMIT 200`, [storeId]);
    const w = await this.db.one(`SELECT balance FROM wallets WHERE owner_type = 'store' AND owner_id = $1`, [storeId]);
    const paid = await this.db.one(
      `SELECT COALESCE(SUM(p.net_amount), 0)::float AS paid FROM payouts p JOIN wallets w ON w.id = p.wallet_id
       WHERE w.owner_type = 'store' AND w.owner_id = $1 AND p.status = 'paid'`, [storeId]);
    const sum = (f: (r: any) => number) => Math.round(rows.rows.reduce((a, r) => a + f(r), 0) * 100) / 100;
    const platform = (r: any) => r.cash_with !== 'shop';
    return {
      summary: {
        orders: rows.rows.length,
        bills: sum((r) => r.bill),
        commission: sum((r) => r.commission),
        yourShare: sum((r) => r.your_share),
        /** Your share of orders whose cash is still with a SAB KUCH rider (not yet deposited). */
        withRiders: sum((r) => (r.cash_with === 'rider' ? r.your_share : 0)),
        /** Your share of orders whose cash reached the company (or was paid online). */
        withCompany: sum((r) => (r.cash_with === 'company' ? r.your_share : 0)),
        /** Own-rider COD: the shop collected the customer's money itself (advance-balance rider: the shop's share, paid in cash at pickup). */
        cashAtShop: sum((r) => (r.cash_with === 'shop' ? (r.paid_by_rider ? r.your_share : r.customer_paid) : 0)),
        /** Delivery charges collected by SAB KUCH riders: not the shop's money. */
        deliveryNotYours: sum((r) => (platform(r) && r.delivery_mode === 'platform_rider' ? r.delivery_fee : 0)),
        /** What the company owes the shop now (negative = shop owes commission on own-rider cash). */
        pendingPayout: Number(w?.balance ?? 0),
        paidOut: Number(paid?.paid ?? 0),
      },
      /** The shop's commission rule now, and the next planned change (e.g. 0% at launch, 5% from 1 March). */
      commission: await this.shopCommission(storeId),
      orders: rows.rows,
    };
  }

  private async shopCommission(storeId: string) {
    const plain = (t: { type: string; rate: number; fixed: number; min: number | null; max: number | null }) =>
      ({ type: t.type, rate: Number(t.rate), fixed: Number(t.fixed), min: t.min, max: t.max });
    const now = await commissionTerms(this.db, storeId);
    const next = await nextCommissionChange(this.db, storeId);
    return { now: plain(now), next: next ? { from: next.from, ...plain(next.terms) } : null };
  }

  /** Rider: earnings + COD cash in hand */
  @Roles('rider') @Get('rider/wallet')
  async riderWallet(@CurrentUser() u: AuthUser, @Query('page') page = '1') {
    const r = await this.db.one(`SELECT cash_in_hand, cod_limit, is_online, money_mode, min_balance FROM riders WHERE id = $1`, [u.riderId]);
    return { ...r, ...(await this.statement('rider', u.riderId!, pageNo(page))) };
  }

  /** Rider: "I deposited Rs X at the office / via Raast" (admin verifies) */
  @Roles('rider') @Post('rider/cod-deposits')
  async createDeposit(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = z.object({
      amount: z.number().positive().max(1_000_000),
      method: z.string().trim().min(2).max(30),
      referenceNo: z.string().trim().max(60).optional(),
      proofUrl: z.string().trim().max(500).optional(),
    }).parse(body);
    return this.db.one(
      `INSERT INTO cod_deposits (rider_id, amount, method, reference_no, proof_url) VALUES ($1,$2,$3,$4,$5) RETURNING id, status`,
      [u.riderId, b.amount, b.method, b.referenceNo ?? null, b.proofUrl ?? null]);
  }

  // ---------------- Admin ----------------
  @Perm('finance.view') @Get('admin/cod/riders')
  async codBoard() {
    const r = await this.db.query(
      `SELECT r.id, u.full_name, u.phone, r.cash_in_hand, r.cod_limit,
              (SELECT MIN(collected_at) FROM cod_collections cc WHERE cc.rider_id = r.id AND cc.deposit_id IS NULL AND cc.settled_at IS NULL) AS oldest_unsettled
       FROM riders r JOIN users u ON u.id = r.user_id WHERE r.cash_in_hand > 0 ORDER BY r.cash_in_hand DESC`);
    return r.rows;
  }

  @Perm('finance.act') @Post('admin/cod-deposits/:id/verify')
  verifyDeposit(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.ledger.verifyCodDeposit(id, u.sub);
  }

  @Perm('finance.view') @Get('admin/payouts')
  sheet(@Query('periodStart') periodStart: string, @CurrentUser() u: AuthUser) {
    return this.payouts.sheet(periodStart, can(u, 'bank.view'));
  }

  /** Same as the Monday 06:00 job, on demand (e.g. the server was off on Monday morning). Safe to repeat. */
  @Perm('finance.act') @Post('admin/payouts/generate')
  async generate(@CurrentUser() u: AuthUser) {
    const r = await this.payouts.generateWeeklyDrafts();
    await this.db.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, before, after) VALUES ($1,'payout.generate','payout',$2,NULL,$3)`,
      [u.sub, r.periodStart, r]);
    return r;
  }

  @Perm('finance.act') @Post('admin/payouts/:id/approve')
  approve(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.payouts.approve(id, u.sub);
  }

  @Perm('finance.act') @Post('admin/payouts/:id/paid')
  paid(@Param('id', ParseUUIDPipe) id: string, @Body() raw: unknown, @CurrentUser() u: AuthUser) {
    const b = z.object({ transferRef: z.string().trim().min(3).max(80) }).parse(raw ?? {});
    return this.payouts.markPaid(id, u.sub, b.transferRef);
  }

  private async statement(ownerType: 'store' | 'rider', ownerId: string, page: number) {
    const w = await this.db.one(`SELECT id, balance FROM wallets WHERE owner_type = $1 AND owner_id = $2`, [ownerType, ownerId]);
    if (!w) return { balance: 0, entries: [] };
    const e = await this.db.query(
      `SELECT e.amount, e.entry_type, e.created_at, j.journal_type, o.order_number
       FROM ledger_entries e JOIN ledger_journals j ON j.id = e.journal_id LEFT JOIN orders o ON o.id = j.order_id
       WHERE e.wallet_id = $1 ORDER BY e.id DESC LIMIT 50 OFFSET $2`, [w.id, (page - 1) * 50]);
    return { balance: Number(w.balance), entries: e.rows };
  }
}
