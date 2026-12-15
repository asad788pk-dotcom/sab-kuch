'use client';
import { useState } from 'react';
import { hasPerm } from '@/lib/api';
import { adminApi, type BankKind, type BankMasked } from '@/lib/admin';
import { Pill } from './ui';
import { tx } from '@/lib/lang';

const METHOD: Record<string, string> = { bank: tx('Bank', 'بینک'), jazzcash: tx('JazzCash', 'جاز کیش'), easypaisa: tx('Easypaisa', 'ایزی پیسہ'), raast: tx('Raast', 'راست') };
const SOURCE: Record<string, string> = { app: tx('Self, from the app', 'ایپ سے خود'), web: tx('Self, from the website', 'ویب سائٹ سے خود'), partner: tx('Self, from the partner panel', 'پارٹنر پینل سے خود'), rider: tx('Self, from the rider app', 'رائیڈر ایپ سے خود'), office: tx('Created by office', 'دفتر نے بنایا') };

/** Where the sign-up came from, and whether the mobile number was checked by an SMS code. */
export function SignupBadge({ source, verified }: { source?: string | null; verified?: boolean }) {
  if (!source && verified === undefined) return null;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {source && <Pill tone="brand">{SOURCE[source] ?? source}</Pill>}
      {verified === false && <Pill tone="warn">{tx('Number not checked', 'نمبر چیک نہیں ہوا')}</Pill>}
    </span>
  );
}

/**
 * A payout / refund account: masked by default. "Poora number" (owner, admin, accounts) shows it once and is logged;
 * "Check ho gaya" marks that the office checked it (e.g. a Rs 1 test transfer reached the right name).
 */
export function BankBox({ kind, id, bank }: { kind: BankKind; id: string; bank?: BankMasked | null }) {
  const [b, setB] = useState(bank ?? null);
  const [full, setFull] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [f, setF] = useState({ bankMethod: 'bank', bankName: '', accountTitle: '', accountNumber: '' });
  const canSee = hasPerm('bank.view');
  const go = async (fn: () => Promise<void>) => { setErr(null); try { await fn(); } catch (e) { setErr((e as Error).message); } };
  return (
    <div className="rounded-xl bg-black/[.03] p-2 text-[15px]">
      {b ? (
        <div className="flex flex-wrap items-center gap-2">
          <span>{METHOD[b.method] ?? b.method}{b.bank_name ? ` · ${b.bank_name}` : ''} · {b.account_title} · <b className="font-mono">{full ?? b.number_masked}</b></span>
          {b.checked ? <Pill tone="ok">{tx('Checked', 'چیک ہو گیا')}</Pill> : <Pill tone="warn">{tx('Check pending', 'چیک باقی')}</Pill>}
          {canSee && !full && <button type="button" className="rounded-lg border border-line px-2 py-1 text-sm" onClick={() => go(async () => setFull((await adminApi.revealBank(kind, id)).account_number))}>{tx('Full number', 'پورا نمبر')}</button>}
          {full && <button type="button" className="rounded-lg border border-line px-2 py-1 text-sm" onClick={() => setFull(null)}>{tx('Hide', 'چھپائیں')}</button>}
          {!b.checked && hasPerm('kyc.decide') && <button type="button" className="rounded-lg bg-ok px-2 py-1 text-sm font-semibold text-white" onClick={() => go(async () => setB(await adminApi.bankChecked(kind, id)))}>{tx('Checked', 'چیک ہو گیا')}</button>}
        </div>
      ) : <span className="text-black/50">{tx('No bank account given', 'بینک اکاؤنٹ نہیں دیا')}</span>}
      {canSee && !editing && <button type="button" className="mt-1 text-sm underline" onClick={() => setEditing(true)}>{b ? tx('Change account', 'اکاؤنٹ بدلیں') : tx('Add account', 'اکاؤنٹ لکھیں')}</button>}
      {editing && (
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <select aria-label={tx('Method', 'طریقہ')} value={f.bankMethod} onChange={(e) => setF((x) => ({ ...x, bankMethod: e.target.value }))} className="h-10 rounded-lg border border-line px-2">
            {Object.entries(METHOD).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          {f.bankMethod === 'bank' && <input aria-label={tx('Bank name', 'بینک کا نام')} placeholder={tx('Bank name', 'بینک کا نام')} value={f.bankName} onChange={(e) => setF((x) => ({ ...x, bankName: e.target.value }))} className="h-10 rounded-lg border border-line px-2" />}
          <input aria-label={tx('Account title', 'اکاؤنٹ ٹائٹل')} placeholder={tx('Name on the account', 'اکاؤنٹ کس نام پر')} value={f.accountTitle} onChange={(e) => setF((x) => ({ ...x, accountTitle: e.target.value }))} className="h-10 rounded-lg border border-line px-2" />
          <input aria-label={tx('Account number', 'اکاؤنٹ نمبر')} placeholder={tx('IBAN / account / mobile number', 'IBAN / اکاؤنٹ / موبائل نمبر')} value={f.accountNumber} autoComplete="off" onChange={(e) => setF((x) => ({ ...x, accountNumber: e.target.value }))} className="h-10 rounded-lg border border-line px-2" />
          <div className="flex gap-2 sm:col-span-2">
            <button type="button" className="h-10 rounded-lg bg-brand px-4 font-semibold text-white" onClick={() => go(async () => { setB(await adminApi.setBank(kind, id, f)); setFull(null); setEditing(false); })}>{tx('Save', 'محفوظ کریں')}</button>
            <button type="button" className="h-10 rounded-lg border border-line px-4" onClick={() => setEditing(false)}>{tx('Back', 'واپس')}</button>
          </div>
        </div>
      )}
      {err && <p className="mt-1 text-sm text-red-700">{err}</p>}
    </div>
  );
}
