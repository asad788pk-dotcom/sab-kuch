'use client';
import { useEffect, useState } from 'react';
import { api, ApiError } from '@/lib/api';
import { getMe, type BankMasked } from '@/lib/me';

/** Form fields shared by the pharmacy and the business sign-up forms (owner details + where to send payments). */
export type Form = Record<string, string | boolean>;
export const OWNER_EMPTY: Form = { ownerFatherName: '', ownerCnicExpiry: '', ownerAltPhone: '', whatsappPhone: '', ntnNo: '', timingsText: '' };
export const BANK_EMPTY: Form = { bankMethod: 'bank', bankName: '', accountTitle: '', accountNumber: '' };

const METHODS: [string, string][] = [
  ['bank', 'Bank account (IBAN)'], ['jazzcash', 'JazzCash'], ['easypaisa', 'Easypaisa'], ['raast', 'Raast ID (mobile number)'],
];
export const BANKS = ['HBL', 'Meezan Bank', 'UBL', 'MCB', 'Allied Bank', 'Bank Alfalah', 'National Bank (NBP)', 'Bank Al Habib', 'Askari Bank',
  'Faysal Bank', 'Standard Chartered', 'JS Bank', 'Habib Metro', 'Soneri Bank', 'Bank of Punjab', 'Dubai Islamic Bank', 'BankIslami', 'Al Baraka', 'Doosra'];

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
      <Field {...p} k="ownerFatherName" label="Walid ka naam (father name)" />
      <Field {...p} k="ownerCnicExpiry" label="CNIC ki expiry" type="date" />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field {...p} k="ownerAltPhone" label="Doosra mobile number" inputMode="tel" placeholder="03xx xxxxxxx" />
        <Field {...p} k="whatsappPhone" label="WhatsApp number" inputMode="tel" placeholder="03xx xxxxxxx" />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field {...p} k="ntnNo" label="NTN number (agar hai)" placeholder="1234567-8" />
        <Field {...p} k="timingsText" label="Khulne ke auqaat" placeholder="9 subah se 11 raat" maxLength={120} />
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
      <h2 className="font-bold">Paisay kahan bhejein (bank account) *</h2>
      <p className="text-sm text-black/60">Aap ki kamai is account mein aaye gi. Number mehfooz rakha jata hai: panel par sirf aakhri 4 hindsay dikhte hain.</p>
      {p.current && (
        <p className="rounded-lg bg-white p-2 text-sm">
          Abhi: {METHODS.find((x) => x[0] === p.current!.method)?.[1]} {p.current.bank_name ?? ''} · {p.current.account_title} · {p.current.number_masked}
          {p.current.checked ? ' ✅ office ne check kar liya' : ' ⏳ office check karega'}
        </p>
      )}
      <label className="block text-sm font-semibold">Tareeqa
        <select value={m} onChange={(e) => p.setF((x) => ({ ...x, bankMethod: e.target.value }))}
          className="mt-1 h-11 w-full rounded-xl border border-line px-3 text-base font-normal">
          {METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select>
      </label>
      {m === 'bank' && (
        <label className="block text-sm font-semibold">Bank ka naam
          <input list="sab-banks" value={String(p.f.bankName ?? '')} onChange={(e) => p.setF((x) => ({ ...x, bankName: e.target.value }))}
            className={`mt-1 h-11 w-full rounded-xl border px-3 text-base font-normal ${p.errField === 'bankName' ? 'border-red-500' : 'border-line'}`} />
          <datalist id="sab-banks">{BANKS.map((b) => <option key={b} value={b} />)}</datalist>
        </label>
      )}
      <Field {...p} k="accountTitle" label="Account kis naam par hai (title)" />
      <Field {...p} k="accountNumber"
        label={mobile ? `${m === 'jazzcash' ? 'JazzCash' : 'Easypaisa'} wala mobile number` : m === 'raast' ? 'Raast ID (mobile number) ya IBAN' : 'IBAN (PK36...) ya account number'}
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
        <h2 className="font-bold">Mera bank account (yahan paisay aate hain)</h2>
        {!open && <button className="h-10 rounded-xl border border-line px-4 text-sm font-semibold" onClick={() => setOpen(true)}>{cur ? 'Badlein' : 'Account likhein'}</button>}
      </div>
      {!open && (cur
        ? <p className="mt-2 text-[15px]">{METHODS.find((x) => x[0] === cur.method)?.[1]} {cur.bank_name ?? ''} · {cur.account_title} · <b>{cur.number_masked}</b>
            {cur.checked ? ' ✅ office ne check kar liya' : ' ⏳ office check karega'}</p>
        : <p className="mt-2 text-[15px] text-red-700">Abhi koi account nahi. Payment ke liye account likhein.</p>)}
      {done && !open && <p className="mt-2 text-sm text-black/60">Naya account mehfooz ho gaya. Office check kar ke agli payment is mein bheje ga.</p>}
      {open && (
        <div className="mt-3 space-y-3">
          <BankSection f={f} setF={setF} errField={err?.field} />
          {err && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{err.msg}</p>}
          <div className="flex gap-2">
            <button className="h-11 rounded-xl bg-brand px-5 font-bold text-white" onClick={save}>Mehfooz karein</button>
            <button className="h-11 rounded-xl border border-line px-5" onClick={() => setOpen(false)}>Wapas</button>
          </div>
        </div>
      )}
    </div>
  );
}
