import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { pii, scrubPii } from '../../common/security/pii';
import { DatabaseService } from '../../database/database.service';
import { t as tt } from '../../common/i18n';

export type BankOwner = 'customer' | 'store' | 'rider';
export interface Bank { method: 'bank' | 'jazzcash' | 'easypaisa' | 'raast'; bankName: string | null; title: string; number: string }

const opt = (max: number) => z.preprocess((v) => (v === '' || v == null ? undefined : v), z.string().trim().max(max).optional());

/**
 * Bank / mobile-wallet fields, flat so they work in a JSON body and in a multipart form (pharmacy / shop / rider forms).
 *   bankMethod     bank | jazzcash | easypaisa | raast
 *   bankName       e.g. Meezan Bank (needed for "bank")
 *   accountTitle   name on the account
 *   accountNumber  IBAN (PK36MEZN0001234567890123) or account number; mobile number for JazzCash / Easypaisa; Raast ID
 */
export const BankFields = z.object({
  bankMethod: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.enum(['bank', 'jazzcash', 'easypaisa', 'raast']).optional()),
  bankName: opt(80),
  accountTitle: opt(120),
  accountNumber: opt(40),
});
export type BankInput = z.infer<typeof BankFields>;

const bad = (message: string, field: string) => new BadRequestException({ message, field });

/** Checks and tidies the bank fields. null = nothing given (allowed only when not required). */
export function readBank(a: BankInput, required: boolean): Bank | null {
  const any = a.bankMethod || a.bankName || a.accountTitle || a.accountNumber;
  if (!any) {
    if (required) throw bad(tt('Enter a bank or JazzCash/Easypaisa account to receive money', 'پیسے لینے کے لیے بینک یا JazzCash/Easypaisa اکاؤنٹ لکھیں'), 'accountNumber');
    return null;
  }
  const method = a.bankMethod ?? 'bank';
  if (!a.accountTitle || a.accountTitle.length < 3) throw bad(tt('Enter the name on the account (account title)', 'اکاؤنٹ کس نام پر ہے (اکاؤنٹ ٹائٹل) لکھیں'), 'accountTitle');
  const raw = (a.accountNumber ?? '').replace(/[\s-]/g, '').toUpperCase();
  if (!raw) throw bad(tt('Enter the account number', 'اکاؤنٹ نمبر لکھیں'), 'accountNumber');
  let number: string;
  const mobile = /^(?:\+?92|0)?(3\d{9})$/.exec(raw);
  const iban = /^PK\d{2}[A-Z]{4}[0-9A-Z]{16}$/.test(raw);
  if (method === 'jazzcash' || method === 'easypaisa') {
    if (!mobile) throw bad(tt('For JazzCash / Easypaisa enter the account\'s mobile number (03xx xxxxxxx)', 'JazzCash / Easypaisa کے لیے اکاؤنٹ والا موبائل نمبر لکھیں (03xx xxxxxxx)'), 'accountNumber');
    number = '0' + mobile[1];
  } else if (method === 'raast') {
    if (mobile) number = '0' + mobile[1];
    else if (iban) number = raw;
    else throw bad(tt('Enter a Raast ID (mobile number) or IBAN', 'راست آئی ڈی (موبائل نمبر) یا IBAN لکھیں'), 'accountNumber');
  } else {
    if (!a.bankName || a.bankName.length < 2) throw bad(tt('Enter the bank name (e.g. Meezan Bank, HBL)', 'بینک کا نام لکھیں (جیسے Meezan Bank، HBL)'), 'bankName');
    if (raw.startsWith('PK') && !iban) throw bad(tt('An IBAN has 24 characters: PK, 2 digits, 4-letter bank code, 16 digits', 'IBAN کے 24 حروف ہوتے ہیں: PK، 2 ہندسے، 4 حروف بینک کوڈ، 16 ہندسے'), 'accountNumber');
    if (!iban && !/^\d{6,20}$/.test(raw)) throw bad(tt('Enter the account number as digits only (6 to 20) or the full IBAN (PK...)', 'اکاؤنٹ نمبر صرف ہندسے (6 سے 20) یا پورا IBAN (PK...) لکھیں'), 'accountNumber');
    number = raw;
  }
  return { method, bankName: method === 'bank' ? a.bankName! : a.bankName ?? null, title: a.accountTitle, number };
}

const masked = (last4: string) => `•••• ${last4}`;

/**
 * Where a customer, shop or rider gets paid (or refunded). The whole number is locked in the database and is
 * shown only to the owner, admins and the accounts team, one at a time, and every look is written in audit_logs.
 */
@Injectable()
export class BankService {
  constructor(private db: DatabaseService) {}

  /** Save (or replace) one account. A change clears the office's "checked" mark. */
  async save(c: PoolClient, kind: BankOwner, ownerId: string, b: Bank, actorId: string) {
    const before = await this.db.one(
      `SELECT method, bank_name, account_title, number_last4, checked_at FROM bank_accounts WHERE owner_kind = $1 AND owner_id = $2`,
      [kind, ownerId], c);
    const last4 = b.number.slice(-4);
    const same = before && before.method === b.method && before.number_last4 === last4 && before.account_title === b.title
      && (before.bank_name ?? null) === (b.bankName ?? null);
    await this.db.query(
      `INSERT INTO bank_accounts (owner_kind, owner_id, method, bank_name, account_title, number_sealed, number_last4, set_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (owner_kind, owner_id) DO UPDATE SET method = EXCLUDED.method, bank_name = EXCLUDED.bank_name,
         account_title = EXCLUDED.account_title, number_sealed = EXCLUDED.number_sealed, number_last4 = EXCLUDED.number_last4,
         set_by = EXCLUDED.set_by, updated_at = NOW(),
         checked_at = CASE WHEN $9 THEN bank_accounts.checked_at ELSE NULL END,
         checked_by = CASE WHEN $9 THEN bank_accounts.checked_by ELSE NULL END`,
      [kind, ownerId, b.method, b.bankName, b.title, pii.seal(b.number), last4, actorId, !!same], c);
    await this.db.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, before, after) VALUES ($1,'bank.set',$2,$3,$4,$5)`,
      [actorId, kind === 'customer' ? 'user' : kind, ownerId, before ? scrubPii(before) : null,
       { method: b.method, bank_name: b.bankName, account_title: b.title, number_last4: last4 }], c);
    return { changed: !!before && !same };
  }

  /** What lists and the person's own screens show: no whole number. */
  async masked(kind: BankOwner, ownerId: string, c?: PoolClient) {
    const r = await this.db.one(
      `SELECT method, bank_name, account_title, number_last4, checked_at, updated_at FROM bank_accounts WHERE owner_kind = $1 AND owner_id = $2`,
      [kind, ownerId], c);
    return r ? { method: r.method, bank_name: r.bank_name, account_title: r.account_title, number_masked: masked(r.number_last4),
                 checked: !!r.checked_at, updated_at: r.updated_at } : null;
  }

  /** The whole number for one account (admin / accounts only; the caller checks the permission). Logged. */
  async reveal(kind: BankOwner, ownerId: string, actorId: string) {
    const r = await this.db.one(
      `SELECT method, bank_name, account_title, number_sealed, checked_at FROM bank_accounts WHERE owner_kind = $1 AND owner_id = $2`,
      [kind, ownerId]);
    if (!r) throw new NotFoundException(tt('No bank account has been given for this yet.', 'اس کا بینک اکاؤنٹ ابھی نہیں دیا گیا۔'));
    await this.db.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id) VALUES ($1,'bank.reveal',$2,$3)`,
      [actorId, kind === 'customer' ? 'user' : kind, ownerId]);
    return { method: r.method, bank_name: r.bank_name, account_title: r.account_title, account_number: pii.open(r.number_sealed), checked: !!r.checked_at };
  }

  /** Office marks the account as checked (e.g. after a Rs 1 test transfer). */
  async markChecked(kind: BankOwner, ownerId: string, actorId: string) {
    const r = await this.db.one(
      `UPDATE bank_accounts SET checked_at = NOW(), checked_by = $3 WHERE owner_kind = $1 AND owner_id = $2 RETURNING id`, [kind, ownerId, actorId]);
    if (!r) throw new NotFoundException(tt('No bank account has been given for this yet.', 'اس کا بینک اکاؤنٹ ابھی نہیں دیا گیا۔'));
    await this.db.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id) VALUES ($1,'bank.checked',$2,$3)`,
      [actorId, kind === 'customer' ? 'user' : kind, ownerId]);
    return this.masked(kind, ownerId);
  }

  /** Whole number for the payout sheet (accounts team), or null when there is none. */
  static openSealed(sealed: string | null): string | null {
    if (!sealed) return null;
    try { return pii.open(sealed); } catch { return null; }
  }
}
