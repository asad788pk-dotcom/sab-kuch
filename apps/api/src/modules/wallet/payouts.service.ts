import { Injectable } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DatabaseService } from '../../database/database.service';
import { LedgerService } from './ledger.service';
import { BankService } from '../registration/bank';

/**
 * Weekly vendor / rider payout sheets.
 * Draft every Monday 06:00 PKT for the previous Mon-Sun; admin reviews, approves, and marks paid with the
 * bank/Raast transfer reference. Marking paid posts the ledger journal (wallet -> platform_bank).
 */
@Injectable()
export class PayoutsService {
  constructor(private db: DatabaseService, private ledger: LedgerService) {}

  @Cron('0 6 * * 1', { timeZone: 'Asia/Karachi' })
  async generateWeeklyDrafts(): Promise<{ periodStart: string; created: number }> {
    const r = await this.db.query(
      `WITH period AS (
         SELECT (date_trunc('week', NOW() AT TIME ZONE 'Asia/Karachi') - INTERVAL '7 days')::date AS ps,
                (date_trunc('week', NOW() AT TIME ZONE 'Asia/Karachi') - INTERVAL '1 day')::date  AS pe)
       INSERT INTO payouts (wallet_id, payout_account_id, period_start, period_end, gross_sales, commission, cod_held, net_amount)
       SELECT w.id, pa.id, p.ps, p.pe,
              COALESCE(SUM(o.subtotal - o.discount_amount) FILTER (WHERE o.store_id = w.owner_id), 0),
              COALESCE(SUM(o.commission_amount) FILTER (WHERE o.store_id = w.owner_id), 0),
              COALESCE(SUM(o.total_amount) FILTER (WHERE o.store_id = w.owner_id AND o.payment_method = 'COD'
                                                   AND o.delivery_mode <> 'platform_rider'), 0),
              w.balance - pend.amount                       -- net = what we owe them now, minus sheets not yet paid
       FROM wallets w CROSS JOIN period p
       -- An earlier week's sheet that is still open already covers part of the balance: never pay that part twice.
       CROSS JOIN LATERAL (SELECT COALESCE(SUM(p2.net_amount), 0) AS amount FROM payouts p2
                           WHERE p2.wallet_id = w.id AND p2.status IN ('draft', 'approved', 'processing')) pend
       LEFT JOIN payout_accounts pa ON pa.wallet_id = w.id AND pa.is_default
       LEFT JOIN orders o ON o.store_id = w.owner_id AND o.status = 'delivered'
            AND (o.delivered_at AT TIME ZONE 'Asia/Karachi')::date BETWEEN p.ps AND p.pe
       WHERE w.owner_type IN ('store', 'rider') AND w.balance - pend.amount > 0
         -- An advance-balance rider's balance is his own prepaid money for future orders, not earnings to pay out.
         AND NOT EXISTS (SELECT 1 FROM riders ar WHERE w.owner_type = 'rider' AND ar.id = w.owner_id AND ar.money_mode = 'advance')
       GROUP BY w.id, pa.id, p.ps, p.pe, pend.amount
       ON CONFLICT (wallet_id, period_start, period_end) DO NOTHING
       RETURNING period_start`);
    const ps = await this.db.one(
      `SELECT to_char(date_trunc('week', NOW() AT TIME ZONE 'Asia/Karachi') - INTERVAL '7 days', 'YYYY-MM-DD') AS ps`);
    return { periodStart: ps.ps, created: r.rowCount ?? 0 };
  }

  /**
   * Payout sheet for the admin panel (export to CSV/Excel on the frontend).
   * The bank account comes from the registration form (bank_accounts); the whole number only for staff with bank.view.
   */
  async sheet(periodStart: string, fullBank = false) {
    const r = await this.db.query(
      `SELECT p.*, w.owner_type, COALESCE(s.store_name, u.full_name) AS payee,
              COALESCE(ba.method, pa.method::text) AS method, COALESCE(ba.account_title, pa.account_title) AS account_title,
              ba.bank_name, ba.number_sealed, ba.number_last4, ba.checked_at AS bank_checked_at, pa.account_number AS old_account_number
       FROM payouts p JOIN wallets w ON w.id = p.wallet_id
       LEFT JOIN stores s ON w.owner_type = 'store' AND s.id = w.owner_id
       LEFT JOIN riders r ON w.owner_type = 'rider' AND r.id = w.owner_id
       LEFT JOIN users u ON u.id = r.user_id
       LEFT JOIN payout_accounts pa ON pa.id = p.payout_account_id
       LEFT JOIN bank_accounts ba ON ba.owner_kind::text = w.owner_type::text AND ba.owner_id = w.owner_id
       WHERE p.period_start = $1 ORDER BY w.owner_type, payee`, [periodStart]);
    return r.rows.map(({ number_sealed, number_last4, old_account_number, ...row }) => ({
      ...row,
      account_number: number_sealed
        ? (fullBank ? BankService.openSealed(number_sealed) : `•••• ${number_last4}`)
        : (old_account_number ? (fullBank ? old_account_number : `•••• ${String(old_account_number).slice(-4)}`) : null),
    }));
  }

  async approve(payoutId: string, adminUserId: string) {
    return this.db.tx(async (c) => {
      const p = await this.db.one(
        `UPDATE payouts SET status = 'approved', approved_by = $2 WHERE id = $1 AND status = 'draft' RETURNING id, net_amount, status`,
        [payoutId, adminUserId], c);
      if (p) {
        await this.db.query(
          `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, before, after) VALUES ($1,'payout.approve','payout',$2,$3,$4)`,
          [adminUserId, payoutId, { status: 'draft' }, p], c);
      }
      return { ok: !!p };
    });
  }

  async markPaid(payoutId: string, adminUserId: string, transferRef: string) {
    return this.db.tx(async (c) => {
      const p = await this.db.one(`SELECT * FROM payouts WHERE id = $1 AND status IN ('approved','processing') FOR UPDATE`, [payoutId], c);
      if (!p) return { ok: false };
      const journalId = await this.ledger.post(c, {
        type: 'payout', key: `payout:${p.id}`, createdBy: adminUserId,
        entries: [
          { walletId: p.wallet_id, amount: -Number(p.net_amount), entryType: 'payout' },
          { walletId: await this.ledger.systemWallet(c, 'platform_bank'), amount: Number(p.net_amount), entryType: 'payout' },
        ],
      });
      await this.db.query(
        `UPDATE payouts SET status = 'paid', paid_at = NOW(), transfer_ref = $2, journal_id = $3 WHERE id = $1`,
        [payoutId, transferRef, journalId], c);
      await this.db.query(
        `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, before, after) VALUES ($1,'payout.paid','payout',$2,$3,$4)`,
        [adminUserId, payoutId, { status: p.status }, { status: 'paid', net_amount: p.net_amount, transfer_ref: transferRef }], c);
      return { ok: true };
    });
  }
}
