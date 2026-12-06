'use client';
import { useState } from 'react';
import { api, setSession } from '@/lib/api';

interface VerifyRes { accessToken: string; refreshToken: string; user: { role: string; cityId?: number } }

/** OTP login; only admin accounts get in. */
export default function LoginPage() {
  const [phone, setPhone] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(f: () => Promise<void>) {
    setBusy(true); setErr(null);
    try { await f(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-plum p-4">
      <div className="w-full max-w-sm rounded-3xl bg-white p-6">
        <h1 className="text-3xl font-extrabold tracking-tight text-brand">SAB KUCH</h1>
        <p className="mb-5 text-black/60">Admin login</p>
        {!sentTo ? (
          <>
            <label className="block text-sm font-semibold">Mobile number
              <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" className="mt-1 h-12 w-full rounded-xl border border-line px-3 text-base font-normal" />
            </label>
            <button disabled={busy} className="mt-4 h-12 w-full rounded-xl bg-brand font-bold text-white disabled:opacity-50"
              onClick={() => run(async () => setSentTo((await api<{ phone: string }>('/auth/otp/request', { method: 'POST', body: JSON.stringify({ phone }) })).phone))}>
              Code bhejein
            </button>
          </>
        ) : (
          <>
            <label className="block text-sm font-semibold">SMS code ({sentTo})
              <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" maxLength={6} className="mt-1 h-12 w-full rounded-xl border border-line px-3 text-base font-normal tracking-widest" />
            </label>
            <button disabled={busy} className="mt-4 h-12 w-full rounded-xl bg-brand font-bold text-white disabled:opacity-50"
              onClick={() => run(async () => {
                const r = await api<VerifyRes>('/auth/otp/verify', { method: 'POST', body: JSON.stringify({ phone: sentTo, code }) });
                if (!r.user.role.includes('admin')) throw new Error('Yeh admin account nahi.');
                setSession({ accessToken: r.accessToken, refreshToken: r.refreshToken, phone: sentTo, cityId: r.user.cityId ?? 1 });
                window.location.href = '../dashboard/';
              })}>
              Login
            </button>
          </>
        )}
        {err && <p className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
      </div>
    </main>
  );
}
