'use client';
import { useState } from 'react';
import { api } from '@/lib/api';
import { setSession } from '@/lib/session';

interface VerifyRes { accessToken: string; refreshToken: string; user: { role: string; storeIds?: string[]; pharmacistStoreIds?: string[] } }

/** Login for pharmacy staff: mobile number, then password (or SMS code when the server uses codes). Picks the first store where the person is a pharmacist. */
export default function LoginPage() {
  const [phone, setPhone] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  // 'password' when the server uses number + password (no SMS); 'otp' = SMS code.
  const [method, setMethod] = useState<'otp' | 'password'>('otp');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(f: () => Promise<void>) {
    setBusy(true); setErr(null);
    try { await f(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  const send = () => run(async () => {
    const r = await api<{ phone: string; method?: 'otp' | 'password' }>('/auth/otp/request', { method: 'POST', body: JSON.stringify({ phone }) });
    setMethod(r.method === 'password' ? 'password' : 'otp');
    setCode('');
    setSentTo(r.phone);
  });

  const verify = () => run(async () => {
    const r = method === 'password'
      ? await api<VerifyRes>('/auth/password/login', { method: 'POST', body: JSON.stringify({ phone: sentTo, password: code }) })
      : await api<VerifyRes>('/auth/otp/verify', { method: 'POST', body: JSON.stringify({ phone: sentTo, code }) });
    if (r.user.role === 'rider') throw new Error('Yeh number rider account hai. Karobar ke liye alag number use karein.');
    const storeId = r.user.pharmacistStoreIds?.[0] ?? r.user.storeIds?.[0] ?? '';
    setSession({ accessToken: r.accessToken, refreshToken: r.refreshToken, storeId, isPharmacist: !!r.user.pharmacistStoreIds?.includes(storeId), phone: sentTo! });
    // No pharmacy yet: the sign-up form. A pharmacy waiting for approval: the waiting page (RxWorkbench checks).
    window.location.href = storeId ? '/prescriptions/' : '/register/'; // non-pharmacy stores are sent on to their own home
  });

  return (
    <main className="grid min-h-screen place-items-center bg-plum p-4">
      <div className="w-full max-w-sm rounded-3xl bg-white p-6">
        <h1 className="text-3xl font-extrabold tracking-tight text-brand">SAB KUCH</h1>
        <p className="mb-5 text-black/60">Karobar partner login (pharmacy, dukaan, service) · naya karobar? Isi number se login kar ke register karein</p>
        {!sentTo ? (
          <>
            <label className="block text-sm font-semibold">Mobile number
              <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="03xx xxxxxxx" className="mt-1 h-12 w-full rounded-xl border border-line px-3 text-base font-normal" />
            </label>
            <button disabled={busy} onClick={send} className="mt-4 h-12 w-full rounded-xl bg-brand font-bold text-white disabled:opacity-50">Aage</button>
          </>
        ) : (
          <>
            {method === 'password' ? (
              <>
                <p className="text-[15px]">{sentTo} ka password likhein.</p>
                <label className="mt-3 block text-sm font-semibold">Password
                  <input value={code} onChange={(e) => setCode(e.target.value)} type="password" autoComplete="current-password" maxLength={128}
                    onKeyDown={(e) => { if (e.key === 'Enter' && code) verify(); }}
                    className="mt-1 h-12 w-full rounded-xl border border-line px-3 text-base font-normal" />
                </label>
                <p className="mt-2 text-sm text-black/55">Password nahi hai ya bhool gaye? SAB KUCH office se naya password lein.</p>
              </>
            ) : (
              <>
                <p className="text-[15px]">{sentTo} par 6 hindson ka code bheja.</p>
                <label className="mt-3 block text-sm font-semibold">SMS code
                  <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" maxLength={6} className="mt-1 h-12 w-full rounded-xl border border-line px-3 text-base font-normal tracking-widest" />
                </label>
              </>
            )}
            <button disabled={busy} onClick={verify} className="mt-4 h-12 w-full rounded-xl bg-brand font-bold text-white disabled:opacity-50">Login</button>
            <button onClick={() => setSentTo(null)} className="mt-2 h-11 w-full text-sm underline">Number badlein</button>
          </>
        )}
        {err && <p className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
      </div>
    </main>
  );
}
