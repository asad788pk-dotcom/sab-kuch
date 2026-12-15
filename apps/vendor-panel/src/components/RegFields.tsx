'use client';
import { useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { getMe, type BankMasked } from '@/lib/me';
import { tx } from '@/lib/lang';

/** Form fields shared by the pharmacy and the business sign-up forms (owner details + where to send payments). */
export type Form = Record<string, string | boolean>;
export const OWNER_EMPTY: Form = { ownerFatherName: '', ownerCnicExpiry: '', ownerAltPhone: '', whatsappPhone: '', ntnNo: '', timingsText: '' };
export const BANK_EMPTY: Form = { bankMethod: 'bank', bankName: '', accountTitle: '', accountNumber: '' };

const METHODS: [string, string][] = [
  ['bank', tx('Bank account (IBAN)', 'بینک اکاؤنٹ (IBAN)')], ['jazzcash', tx('JazzCash', 'جاز کیش')], ['easypaisa', tx('Easypaisa', 'ایزی پیسہ')], ['raast', tx('Raast ID (mobile number)', 'راست ID (موبائل نمبر)')],
];
export const BANKS = ['HBL', 'Meezan Bank', 'UBL', 'MCB', 'Allied Bank', 'Bank Alfalah', 'National Bank (NBP)', 'Bank Al Habib', 'Askari Bank',
  'Faysal Bank', 'Standard Chartered', 'JS Bank', 'Habib Metro', 'Soneri Bank', 'Bank of Punjab', 'Dubai Islamic Bank', 'BankIslami', 'Al Baraka', 'Other'];

interface P { f: Form; setF: (fn: (x: Form) => Form) => void; errField?: string }

function Field({ f, setF, errField, k, label, ...props }: P & { k: string; label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <label className="block text-sm font-semibold">{label}
      <input value={String(f[k] ?? '')} onChange={(e) => setF((x) => ({ ...x, [k]: e.target.value }))} {...props}
        className={`mt-1 h-11 w-full rounded-xl border px-3 text-base font-normal ${errField === k ? 'border-red-500' : 'border-line'}`} />
    </label>
  );
}

/** Father's name, CNIC expiry, all mobile numbers. CNIC itself stays in each form (it is required there). */
export function OwnerMore(p: P) {
  return (
    <>
      <Field {...p} k="ownerFatherName" label={tx('Father\'s name', 'والد کا نام')} />
      <Field {...p} k="ownerCnicExpiry" label={tx('CNIC expiry', 'شناختی کارڈ کی ایکسپائری')} type="date" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field {...p} k="ownerAltPhone" label={tx('Second mobile number', 'دوسرا موبائل نمبر')} inputMode="tel" placeholder="03xx xxxxxxx" />
        <Field {...p} k="whatsappPhone" label={tx('WhatsApp number', 'واٹس ایپ نمبر')} inputMode="tel" placeholder="03xx xxxxxxx" />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field {...p} k="ntnNo" label={tx('NTN number (if any)', 'NTN نمبر (اگر ہے)')} placeholder="1234567-8" />
        <Field {...p} k="timingsText" label={tx('Opening hours', 'کھلنے کے اوقات')} placeholder={tx('9am to 11pm', 'صبح 9 سے رات 11')} maxLength={120} />
      </div>
    </>
  );
}

/** Where SAB KUCH sends their money. Required for a pharmacy / business sign-up. */
export function BankSection(p: P & { current?: BankMasked | null }) {
  const m = String(p.f.bankMethod || 'bank');
  const mobile = m === 'jazzcash' || m === 'easypaisa';
  return (
    <div className="space-y-3 rounded-xl bg-screen p-3">
      <h2 className="font-bold">{tx('Where to send payments (bank account) *', 'پیسے کہاں بھیجیں (بینک اکاؤنٹ) *')}</h2>
      <p className="text-sm text-black/60">{tx('Your earnings will come to this account. The number is stored securely: the panel shows only the last 4 digits.', 'آپ کی کمائی اس اکاؤنٹ میں آئے گی۔ نمبر محفوظ رکھا جاتا ہے: پینل پر صرف آخری 4 ہندسے دکھتے ہیں۔')}</p>
      {p.current && (
        <p className="rounded-lg bg-white p-2 text-sm">
          {tx('Now:', 'ابھی:')} {METHODS.find((x) => x[0] === p.current!.method)?.[1]} {p.current.bank_name ?? ''} · {p.current.account_title} · {p.current.number_masked}
          {p.current.checked ? tx('✅ checked by the office', '✅ آفس نے چیک کر لیا') : tx('⏳ the office will check it', '⏳ آفس چیک کرے گا')}
        </p>
      )}
      <label className="block text-sm font-semibold">{tx('Method', 'طریقہ')}
        <select value={m} onChange={(e) => p.setF((x) => ({ ...x, bankMethod: e.target.value }))}
          className="mt-1 h-11 w-full rounded-xl border border-line px-3 text-base font-normal">
          {METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </label>
      {m === 'bank' && (
        <label className="block text-sm font-semibold">{tx('Bank name', 'بینک کا نام')}
          <input list="sab-banks" value={String(p.f.bankName ?? '')} onChange={(e) => p.setF((x) => ({ ...x, bankName: e.target.value }))}
            className={`mt-1 h-11 w-full rounded-xl border px-3 text-base font-normal ${p.errField === 'bankName' ? 'border-red-500' : 'border-line'}`} />
          <datalist id="sab-banks">{BANKS.map((b) => <option key={b} value={b} />)}</datalist>
        </label>
      )}
      <Field {...p} k="accountTitle" label={tx('Account title (name on the account)', 'اکاؤنٹ کس نام پر ہے (ٹائٹل)')} />
      <Field {...p} k="accountNumber"
        label={mobile ? tx(`${m === 'jazzcash' ? 'JazzCash' : 'Easypaisa'} mobile number`, `${m === 'jazzcash' ? 'جاز کیش' : 'ایزی پیسہ'} والا موبائل نمبر`) : m === 'raast' ? tx('Raast ID (mobile number) or IBAN', 'راست ID (موبائل نمبر) یا IBAN') : tx('IBAN (PK36...) or account number', 'IBAN (PK36...) یا اکاؤنٹ نمبر')}
        inputMode={mobile ? 'tel' : 'text'} autoComplete="off" placeholder={mobile ? '03xx xxxxxxx' : 'PK36SCBL0000001123456702'} />
    </div>
  );
}

/** "Hisaab" page: the store's payout account, and changing it (owner only). A change waits for the office's check. */
export function StoreBankCard({ storeId }: { storeId: string }) {
  const [cur, setCur] = useState<BankMasked | null | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState<Form>(BANK_EMPTY);
  const [err, setErr] = useState<{ msg: string; field?: string } | null>(null);
  const [done, setDone] = useState(false);
  useEffect(() => {
    getMe().then((m) => setCur(m.stores.find((s) => s.id === storeId)?.bank ?? null)).catch(() => setCur(null));
  }, [storeId]);
  async function save() {
    setErr(null);
    try {
      const b = await api<BankMasked>('/me/bank', { method: 'PUT', body: JSON.stringify({ ...f, for: 'store', storeId }) });
      setCur(b); setOpen(false); setDone(true); setF(BANK_EMPTY);
    } catch (e) {
      const body = (e as ApiError).body as { message?: string; field?: string } | undefined;
      setErr({ msg: body?.message ?? (e as Error).message, field: body?.field });
    }
  }
  if (cur === undefined) return null;
  return (
    <div className="mt-6 rounded-2xl border border-line bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">{tx('My bank account (payments come here)', 'میرا بینک اکاؤنٹ (یہاں پیسے آتے ہیں)')}</h2>
        {!open && <button className="h-10 rounded-xl border border-line px-4 text-sm font-semibold" onClick={() => setOpen(true)}>{cur ? tx('Change', 'بدلیں') : tx('Add account', 'اکاؤنٹ لکھیں')}</button>}
      </div>
      {!open && (cur
        ? <p className="mt-2 text-[15px]">{METHODS.find((x) => x[0] === cur.method)?.[1]} {cur.bank_name ?? ''} · {cur.account_title} · <b>{cur.number_masked}</b>
            {cur.checked ? tx('✅ checked by the office', '✅ آفس نے چیک کر لیا') : tx('⏳ the office will check it', '⏳ آفس چیک کرے گا')}</p>
        : <p className="mt-2 text-[15px] text-red-700">{tx('No account yet. Add an account to get paid.', 'ابھی کوئی اکاؤنٹ نہیں۔ ادائیگی کے لیے اکاؤنٹ لکھیں۔')}</p>)}
      {done && !open && <p className="mt-2 text-sm text-black/60">{tx('New account saved. The office will check it and send the next payment to it.', 'نیا اکاؤنٹ محفوظ ہو گیا۔ آفس چیک کر کے اگلی ادائیگی اس میں بھیجے گا۔')}</p>}
      {open && (
        <div className="mt-3 space-y-3">
          <BankSection f={f} setF={setF} errField={err?.field} />
          {err && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{err.msg}</p>}
          <div className="flex gap-2">
            <button className="h-11 rounded-xl bg-brand px-5 font-bold text-white" onClick={save}>{tx('Save', 'محفوظ کریں')}</button>
            <button className="h-11 rounded-xl border border-line px-5" onClick={() => setOpen(false)}>{tx('Back', 'واپس')}</button>
          </div>
        </div>
      )}
    </div>
  );
}
