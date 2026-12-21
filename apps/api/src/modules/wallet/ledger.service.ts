import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../../database/database.service';
import { RealtimeService } from '../realtime/realtime.service';
import { round2 } from '../orders/pricing';

/**
 * Double-entry ledger. Sign convention: a wallet's balance is what the PLATFORM OWES that party.
 *   store  +  => we owe the store (paid out weekly)
 *   rider  -  => rider holds our COD cash;  rider + => we owe rider earnings
 *   gateway_clearing - => JazzCash/Easypaisa/bank holds customer money for us
 *   platform_bank    - => cash in our bank;  platform_revenue + => our income
 * Every journal sums to zero (enforced by a DB constraint trigger).
 */
@Injectable()
export class LedgerService {
  constructor(private db: DatabaseService, private rt: RealtimeService) {}

  async walletId(c: PoolClient, ownerType: 'store' | 'rider' | 'customer', ownerId: string): Promise<string> {
    const w = await this.db.one(
      `INSERT INTO wallets (owner_type, owner_id) VALUES ($1, $2)
       ON CONFLICT (owner_type, owner_id) DO UPDATE SET owner_type = EXCLUDED.owner_type RETURNING id`,
      [ownerType, ownerId], c);
    return w.id;
  }

  async systemWallet(c: PoolClient, code: 'platform_revenue' | 'gateway_clearing' | 'platform_bank'): Promise<string> {
    const w = await this.db.one(`SELECT id FROM wallets WHERE system_code = $1`, [code], c);
    if (!w) throw new Error(`System wallet ${code} missing: run seeds`);
    return w.id;
  }

  /** Post a balanced journal. Idempotent by key: a second call is a no-op. */
  async post(c: PoolClient, j: {
    type: string; key: string; orderId?: string; description?: string; createdBy?: string;
    entries: { walletId: string; amount: number; entryType: string }[];
  }): Promise<string | null> {
    const entries = j.entries.filter((e) => round2(e.amount) !== 0);
    const sum = round2(entries.reduce((s, e) => s + round2(e.amount), 0));
    if (sum !== 0) throw new Error(`Unbalanced journal ${j.key}: ${sum}`);
    const journal = await this.db.one(
      `INSERT INTO ledger_journals (journal_type, order_id, idempotency_key, description, created_by)
       VALUES ($1,$2,$3,$4,$5) ON CONFLICT (idempotency_key) DO NOTHING RETURNING id`,
      [j.type, j.orderId ?? null, j.key, j.description ?? null, j.createdBy ?? null], c);
    if (!journal) return null; // already posted
    for (const e of entries) {
      await this.db.query(
        `INSERT INTO ledger_entries (journal_id, wallet_id, amount, entry_type) VALUES ($1,$2,$3,$4)`,
        [journal.id, e.walletId, round2(e.amount), e.entryType], c);
    }
    return journal.id;
  }

  /**
   * Settle a delivered order. S = subtotal - discount, D = delivery fee, T = S + D, C = commission, F = rider fee.
   *
   *  COD + platform rider : rider -T (holds cash) +F ; store +(S-C) ; platform +(C + D - F)
   *  COD + store rider    : store -T +(S-C) +D  (= -C, store kept cash, owes our commission) ; platform +C
   *  Online + platform    : gateway -T ; rider +F ; store +(S-C) ; platform +(C + D - F)
   *  Online + store rider : gateway -T ; store +(S-C) +D ; platform +C
   *
   *  COD + platform rider on ADVANCE balance (orders.rider_money_mode = 'advance'): the rider paid the store its
   *  share (S-C) in cash at pickup and kept the customer's whole amount T, so
   *    rider -T +(S-C) +F  (= -(C + D - F): the company's part comes off his prepaid balance) ;
   *    store +(S-C) -(S-C) (= 0, nothing to pay out) ; platform +(C + D - F).
   *  No cash-in-hand and no cash limit: the cash he holds is his own.
   */
  async settleOrder(orderId: string, c: PoolClient) {
    const o = await this.db.one(`SELECT * FROM orders WHERE id = $1`, [orderId], c);
    const S = round2(Number(o.subtotal) - Number(o.discount_amount));
    const D = Number(o.delivery_fee), T = Number(o.total_amount), C = Number(o.commission_amount);
    const platformRider = o.delivery_mode === 'platform_rider' && o.rider_id;
    const F = platformRider ? Number(o.rider_fee) : 0;

    const storeW = await this.walletId(c, 'store', o.store_id);
    const revenueW = await this.systemWallet(c, 'platform_revenue');
    const entries: { walletId: string; amount: number; entryType: string }[] = [
      { walletId: storeW, amount: S - C + (platformRider ? 0 : D), entryType: 'sale_net_of_commission' },
      { walletId: revenueW, amount: C + (platformRider ? D - F : 0), entryType: 'commission_and_delivery' },
    ];

    const advance = o.payment_method === 'COD' && platformRider && o.rider_money_mode === 'advance';
    if (advance) {
      const riderW = await this.walletId(c, 'rider', o.rider_id);
      entries.push({ walletId: riderW, amount: -T, entryType: 'cod_collected' });
      entries.push({ walletId: riderW, amount: S - C, entryType: 'paid_store_cash' });
      entries.push({ walletId: riderW, amount: F, entryType: 'rider_earning' });
      entries.push({ walletId: storeW, amount: -(S - C), entryType: 'paid_in_cash_by_rider' });
      // Recorded for the order trail, already settled: nothing for the rider to hand in.
      await this.db.query(
        `INSERT INTO cod_collections (order_id, rider_id, store_id, amount, settled_at) VALUES ($1,$2,$3,$4,NOW()) ON CONFLICT DO NOTHING`,
        [orderId, o.rider_id, o.store_id, T], c);
    } else if (o.payment_method === 'COD') {
      if (platformRider) {
        const riderW = await this.walletId(c, 'rider', o.rider_id);
        entries.push({ walletId: riderW, amount: -T, entryType: 'cod_collected' });
        entries.push({ walletId: riderW, amount: F, entryType: 'rider_earning' });
        const r = await this.db.one(
          `UPDATE riders SET cash_in_hand = cash_in_hand + $2 WHERE id = $1 RETURNING cash_in_hand, cod_limit`, [o.rider_id, T], c);
        if (Number(r.cash_in_hand) >= Number(r.cod_limit)) {
          this.rt.toRider(o.rider_id, 'rider.cod_limit_reached', { cashInHand: Number(r.cash_in_hand), limit: Number(r.cod_limit) });
        }
      } else {
        entries.push({ walletId: storeW, amount: -T, entryType: 'cod_collected_by_store' });
      }
      await this.db.query(
        `INSERT INTO cod_collections (order_id, rider_id, store_id, amount) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
        [orderId, platformRider ? o.rider_id : null, o.store_id, T], c);
    } else {
      entries.push({ walletId: await this.systemWallet(c, 'gateway_clearing'), amount: -T, entryType: 'online_payment' });
      if (platformRider) entries.push({ walletId: await this.walletId(c, 'rider', o.rider_id), amount: F, entryType: 'rider_earning' });
    }

    await this.post(c, { type: 'order_settlement', key: `settle:${orderId}`, orderId, entries });
    if (advance) await this.warnLowBalance(c, o.rider_id);
  }

  /** Advance rider: tell the app when the balance has gone below his minimum (no new orders until he tops up). */
  async warnLowBalance(c: PoolClient, riderId: string) {
    const r = await this.db.one(
      `SELECT r.min_balance::float AS min_balance, COALESCE(w.balance, 0)::float AS balance FROM riders r
       LEFT JOIN wallets w ON w.owner_type = 'rider' AND w.owner_id = r.id WHERE r.id = $1 AND r.money_mode = 'advance'`, [riderId], c);
    if (r && r.balance < r.min_balance) this.rt.toRider(riderId, 'rider.balance_low', { balance: r.balance, minBalance: r.min_balance });
  }

  /**
   * The office approves money a rider sent (credit rider handing in cash, or advance rider topping up).
   * Both are the same ledger entry: rider +amount, company bank -amount. A credit rider's cash-in-hand drops too.
   * A future JazzCash / Easypaisa merchant callback calls this same function once the gateway confirms the payment.
   */
  async approveRiderMoney(depositId: string, actorUserId: string | null) {
    return this.db.tx(async (c) => {
      const d = await this.db.one(
        `UPDATE cod_deposits SET status = 'verified', verified_by = $2, verified_at = NOW(), decided_by = $2, decided_at = NOW()
         WHERE id = $1 AND status = 'pending' RETURNING *`, [depositId, actorUserId], c);
      if (!d) return { ok: false };
      const riderW = await this.walletId(c, 'rider', d.rider_id);
      await this.post(c, {
        type: 'cod_deposit', key: `cod_deposit:${d.id}`, createdBy: actorUserId ?? undefined,
        description: d.purpose === 'topup' ? 'Balance top-up' : 'Cash handed in',
        entries: [
          { walletId: riderW, amount: Number(d.amount), entryType: d.purpose === 'topup' ? 'balance_topup' : 'cod_deposit' },
          { walletId: await this.systemWallet(c, 'platform_bank'), amount: -Number(d.amount), entryType: d.purpose === 'topup' ? 'balance_topup' : 'cod_deposit' },
        ],
      });
      await this.db.query(`UPDATE riders SET cash_in_hand = GREATEST(0, cash_in_hand - $2) WHERE id = $1`, [d.rider_id, d.amount], c);
      // Mark oldest unsettled COD collections as covered by this deposit (FIFO)
      await this.db.query(
        `WITH x AS (
           SELECT id, SUM(amount) OVER (ORDER BY collected_at) AS running FROM cod_collections
           WHERE rider_id = $1 AND deposit_id IS NULL AND settled_at IS NULL)
         UPDATE cod_collections cc SET deposit_id = $2, settled_at = NOW()
         FROM x WHERE cc.id = x.id AND x.running <= $3`, [d.rider_id, d.id, d.amount], c);
      const w = await this.db.one(`SELECT balance::float AS balance FROM wallets WHERE id = $1`, [riderW], c);
      this.rt.toRider(d.rider_id, 'rider.money', { requestId: d.id, status: 'verified', amount: Number(d.amount), balance: Number(w?.balance ?? 0) });
      return { ok: true };
    });
  }

  /** Admin verifies cash a rider deposited (office / bank / Raast). Kept for the old endpoint. */
  verifyCodDeposit(depositId: string, adminUserId: string) {
    return this.approveRiderMoney(depositId, adminUserId);
  }
}
