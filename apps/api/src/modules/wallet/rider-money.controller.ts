import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Req, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { z } from 'zod';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Perm, Roles } from '../../common/auth/decorators';
import { maskForRole } from '../../common/security/mask.interceptor';
import { t as tt } from '../../common/i18n';
import { DatabaseService } from '../../database/database.service';
import { RealtimeService } from '../realtime/realtime.service';
import { StorageService } from '../storage/storage.service';
import { audit } from '../backoffice/util';
import { LedgerService } from './ledger.service';

/** Where a rider can send money. 'cash_office' = cash handed over at the SAB KUCH office. */
const METHODS = ['easypaisa', 'jazzcash', 'bank', 'raast', 'cash_office'] as const;
const MAX_PENDING = 5;

const Account = z.object({
  method: z.enum(['easypaisa', 'jazzcash', 'bank', 'raast']),
  title: z.string().trim().min(2).max(60),          // account title, e.g. "SAB KUCH Pvt Ltd"
  number: z.string().trim().min(4).max(40),         // wallet number / IBAN / Raast ID
  bank: z.string().trim().max(40).optional(),       // bank name, for method "bank"
  note: z.string().trim().max(120).optional(),
});
const Settings = z.object({ accounts: z.array(Account).max(6) });

function parse<T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
  const r = schema.safeParse(body);
  if (!r.success) {
    const i = r.error.issues[0];
    throw new BadRequestException({ message: i.message, field: i.path.join('.') });
  }
  return r.data;
}

/**
 * Rider money: the two ways a rider works with money, chosen per rider by the office.
 *
 *  credit  (udhaar)  rider holds customers' cash for the company up to his cash limit and hands it in.
 *  advance (peshgi)  rider keeps a prepaid balance; on each cash order he pays the shop in cash, and the company's
 *                    part (commission + delivery - his share) comes off his balance (LedgerService.settleOrder).
 *
 * Money in, for now by receipt: the rider sends money to one of the company's accounts (listed by the office),
 * then enters the amount, the transaction number and a receipt photo in the app; the office checks its own
 * account and approves (balance goes up) or turns it down with a reason.
 * Later an automatic JazzCash / Easypaisa merchant payment can call LedgerService.approveRiderMoney itself.
 */
@Controller()
export class RiderMoneyController {
  constructor(private db: DatabaseService, private ledger: LedgerService, private storage: StorageService, private rt: RealtimeService) {}

  private async settings(): Promise<{ accounts: z.infer<typeof Account>[] }> {
    const r = await this.db.one(`SELECT value FROM app_settings WHERE key = 'rider_money'`);
    return { accounts: Array.isArray(r?.value?.accounts) ? r.value.accounts : [] };
  }

  private async status(riderId: string) {
    const r = await this.db.one(
      `SELECT r.money_mode, r.min_balance::float AS min_balance, r.cash_in_hand::float AS cash_in_hand, r.cod_limit::float AS cod_limit,
              r.is_verified, r.rider_type, COALESCE(w.balance, 0)::float AS balance, w.id AS wallet_id
       FROM riders r LEFT JOIN wallets w ON w.owner_type = 'rider' AND w.owner_id = r.id WHERE r.id = $1`, [riderId]);
    if (!r) throw new NotFoundException();
    const advance = r.money_mode === 'advance';
    const pending = await this.db.one(
      `SELECT COALESCE(sum(amount), 0)::float AS amount, count(*)::int AS n FROM cod_deposits WHERE rider_id = $1 AND status = 'pending'`, [riderId]);
    return {
      mode: r.money_mode as 'credit' | 'advance',
      balance: r.balance,
      minBalance: r.min_balance,
      cashInHand: r.cash_in_hand,
      codLimit: r.cod_limit,
      pendingAmount: pending.amount,
      pendingCount: pending.n,
      /** Advance: below the minimum no orders come. Credit: at the cash limit no cash orders come. */
      canTakeOrders: advance ? r.balance >= r.min_balance : r.cash_in_hand < r.cod_limit,
      /** Advance: how much to put in to get orders again. */
      needToAdd: advance ? Math.max(0, Math.round((r.min_balance - r.balance) * 100) / 100) : 0,
      walletId: r.wallet_id as string | null,
    };
  }

  // ------------------------------------------------------------------ rider app
  /** "Mera balance": mode, balance, what the company's accounts are, my requests and my latest entries. */
  @Roles('rider') @Get('rider/money')
  async mine(@CurrentUser() u: AuthUser) {
    if (!u.riderId) throw new ForbiddenException();
    const { walletId, ...s } = await this.status(u.riderId);
    const requests = await this.db.query(
      `SELECT id, amount::float AS amount, method, reference_no, purpose, status, office_note, created_at, decided_at
       FROM cod_deposits WHERE rider_id = $1 ORDER BY created_at DESC LIMIT 20`, [u.riderId]);
    const entries = walletId ? await this.db.query(
      `SELECT e.amount::float AS amount, e.entry_type, e.created_at, j.journal_type, o.order_number
       FROM ledger_entries e JOIN ledger_journals j ON j.id = e.journal_id LEFT JOIN orders o ON o.id = j.order_id
       WHERE e.wallet_id = $1 ORDER BY e.id DESC LIMIT 40`, [walletId]) : { rows: [] };
    return { ...s, accounts: (await this.settings()).accounts, methods: METHODS, requests: requests.rows, entries: entries.rows };
  }

  /**
   * multipart/form-data: amount, method, referenceNo (transaction ID), sentFrom (optional: the number/account paid from),
   * receipt (photo / screenshot). A transaction number can be used once. Cash at the office needs no number or photo.
   */
  @Roles('rider') @Post('rider/money/requests')
  @UseInterceptors(FileInterceptor('receipt', { limits: { fileSize: 8 * 1024 * 1024 } }))
  async send(@UploadedFile() file: Express.Multer.File | undefined, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    if (!u.riderId) throw new ForbiddenException();
    const b = parse(z.object({
      amount: z.coerce.number().min(100, tt('The smallest amount is Rs 100.', 'کم از کم رقم 100 روپے ہے۔')).max(500_000),
      method: z.enum(METHODS),
      referenceNo: z.string().trim().max(60).optional(),
      sentFrom: z.string().trim().max(60).optional(),
    }), body);
    const ref = (b.referenceNo ?? '').replace(/\s+/g, '');
    if (b.method !== 'cash_office') {
      if (ref.length < 4) throw new BadRequestException({ message: tt('Write the transaction number (TID) from the payment message.', 'ادائیگی کے پیغام والا ٹرانزیکشن نمبر (TID) لکھیں۔'), field: 'referenceNo' });
      if (!file) throw new BadRequestException({ message: tt('Add a photo or screenshot of the receipt.', 'رسید کی تصویر یا اسکرین شاٹ لگائیں۔'), field: 'receipt' });
    }
    const st = await this.status(u.riderId);
    if (st.pendingCount >= MAX_PENDING) {
      throw new ConflictException(tt(`You already have ${MAX_PENDING} requests waiting for the office. Wait until they are checked.`, `آپ کی ${MAX_PENDING} درخواستیں پہلے سے دفتر کے پاس ہیں۔ ان کے چیک ہونے کا انتظار کریں۔`));
    }
    const proof = file ? await this.storage.put(`rider-money/${u.riderId}`, file.buffer, file.mimetype) : null;
    const row = await this.db.tx(async (c) => {
      if (ref) {
        // One transaction number, one credit: the same TID can't be sent twice (by anyone), unless it was turned down.
        await this.db.query(`SELECT pg_advisory_xact_lock(hashtext('rider-money-ref:' || $1))`, [`${b.method}:${ref.toLowerCase()}`], c);
        const dup = await this.db.one(
          `SELECT 1 FROM cod_deposits WHERE method = $1 AND lower(reference_no) = lower($2) AND status <> 'rejected'`,
          [b.method, ref], c);
        if (dup) throw new ConflictException({ message: tt('This transaction number has already been sent.', 'یہ ٹرانزیکشن نمبر پہلے بھیجا جا چکا ہے۔'), field: 'referenceNo' });
      }
      return this.db.one(
        `INSERT INTO cod_deposits (rider_id, amount, method, reference_no, proof_url, purpose, sent_from)
         VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id, amount::float AS amount, method, reference_no, purpose, status, created_at`,
        [u.riderId, b.amount, b.method, ref || null, proof, st.mode === 'advance' ? 'topup' : 'deposit', b.sentFrom || null], c);
    });
    return row;
  }

  // ------------------------------------------------------------------ admin panel "Rider money"
  @Perm('finance.view') @Get('admin/rider-money')
  async board(@CurrentUser() u: AuthUser) {
    const riders = await this.db.query(
      `SELECT r.id, u.full_name, u.phone, r.money_mode, r.min_balance::float AS min_balance, r.cash_in_hand::float AS cash_in_hand,
              r.cod_limit::float AS cod_limit, r.is_online, r.is_verified, COALESCE(w.balance, 0)::float AS balance,
              (SELECT count(*)::int FROM cod_deposits d WHERE d.rider_id = r.id AND d.status = 'pending') AS pending
       FROM riders r JOIN users u ON u.id = r.user_id LEFT JOIN wallets w ON w.owner_type = 'rider' AND w.owner_id = r.id
       WHERE r.rider_type = 'platform' ORDER BY pending DESC, r.money_mode DESC, u.full_name`);
    const reqs = await this.db.query(
      `SELECT d.id, d.rider_id, u.full_name AS rider, u.phone, r.money_mode, d.amount::float AS amount, d.method, d.reference_no,
              d.sent_from, d.purpose, d.status, d.proof_url, d.office_note, d.created_at, d.decided_at, du.full_name AS decided_by_name
       FROM cod_deposits d JOIN riders r ON r.id = d.rider_id JOIN users u ON u.id = r.user_id LEFT JOIN users du ON du.id = d.decided_by
       WHERE d.status = 'pending' OR d.created_at > NOW() - INTERVAL '30 days'
       ORDER BY (d.status = 'pending') DESC, d.created_at DESC LIMIT 200`);
    const requests = await Promise.all(reqs.rows.map(async ({ proof_url, ...x }) => ({
      ...x, receipt_url: proof_url ? await this.storage.signedUrl(proof_url, 1800) : null,
    })));
    return maskForRole(u, { riders: riders.rows, requests, settings: await this.settings() });
  }

  /** Credit or advance for one rider, his minimum balance (advance) and cash limit (credit). */
  @Perm('finance.act') @Patch('admin/riders/:id/money')
  async setMode(@Param('id', ParseUUIDPipe) id: string, @Body() raw: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const b = parse(z.object({
      mode: z.enum(['credit', 'advance']).optional(),
      minBalance: z.coerce.number().min(0).max(1_000_000).optional(),
      codLimit: z.coerce.number().min(0).max(10_000_000).optional(),
    }), raw);
    const out = await this.db.tx(async (c) => {
      const before = await this.db.one(
        `SELECT money_mode, min_balance::float AS min_balance, cod_limit::float AS cod_limit, rider_type FROM riders WHERE id = $1 FOR UPDATE`, [id], c);
      if (!before) throw new NotFoundException();
      if (before.rider_type !== 'platform') throw new BadRequestException(tt('A shop\'s own rider is paid by the shop.', 'دکان کا اپنا رائیڈر دکان کے حساب سے چلتا ہے۔'));
      const after = await this.db.one(
        `UPDATE riders SET money_mode = COALESCE($2, money_mode), min_balance = COALESCE($3, min_balance), cod_limit = COALESCE($4, cod_limit)
         WHERE id = $1 RETURNING money_mode, min_balance::float AS min_balance, cod_limit::float AS cod_limit`,
        [id, b.mode ?? null, b.minBalance ?? null, b.codLimit ?? null], c);
      const { rider_type, ...was } = before;
      await audit(this.db, c, u.sub, 'rider.money_mode', 'rider', id, was, after, req.ip);
      return after;
    });
    this.rt.toRider(id, 'rider.money', { mode: out.money_mode });
    return out;
  }

  @Perm('finance.act') @Post('admin/rider-money/requests/:id/approve')
  async approve(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const r = await this.ledger.approveRiderMoney(id, u.sub);
    if (!r.ok) throw new ConflictException(tt('This request has already been decided.', 'اس درخواست کا فیصلہ پہلے ہو چکا ہے۔'));
    const d = await this.db.one(`SELECT rider_id, amount::float AS amount, method, reference_no FROM cod_deposits WHERE id = $1`, [id]);
    await audit(this.db, null, u.sub, 'rider.money_approve', 'cod_deposit', id, { status: 'pending' }, { status: 'verified', ...d }, req.ip);
    return { ok: true };
  }

  @Perm('finance.act') @Post('admin/rider-money/requests/:id/reject')
  async reject(@Param('id', ParseUUIDPipe) id: string, @Body() raw: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const b = parse(z.object({ note: z.string().trim().min(3, tt('Write why, so the rider knows.', 'وجہ لکھیں تاکہ رائیڈر کو پتہ چلے۔')).max(200) }), raw ?? {});
    const d = await this.db.one(
      `UPDATE cod_deposits SET status = 'rejected', office_note = $2, decided_by = $3, decided_at = NOW()
       WHERE id = $1 AND status = 'pending' RETURNING rider_id, amount::float AS amount, method, reference_no`, [id, b.note, u.sub]);
    if (!d) throw new ConflictException(tt('This request has already been decided.', 'اس درخواست کا فیصلہ پہلے ہو چکا ہے۔'));
    await audit(this.db, null, u.sub, 'rider.money_reject', 'cod_deposit', id, { status: 'pending' }, { status: 'rejected', note: b.note, ...d }, req.ip);
    this.rt.toRider(d.rider_id, 'rider.money', { requestId: id, status: 'rejected', amount: d.amount, note: b.note });
    return { ok: true };
  }

  /** The company's own accounts riders send money to. Shown in every rider's app, so every change is logged. */
  @Perm('finance.act') @Put('admin/rider-money/settings')
  async saveSettings(@Body() raw: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const b = parse(Settings, raw);
    const before = await this.settings();
    await this.db.query(
      `INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ('rider_money', $1::jsonb, $2, NOW())
       ON CONFLICT (key) DO UPDATE SET value = app_settings.value || $1::jsonb, updated_by = $2, updated_at = NOW()`,
      [JSON.stringify({ accounts: b.accounts }), u.sub]);
    await audit(this.db, null, u.sub, 'rider.money_accounts', 'setting', 'rider_money', before, b, req.ip);
    return { ok: true };
  }
}
