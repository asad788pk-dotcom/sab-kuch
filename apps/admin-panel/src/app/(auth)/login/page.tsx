'use client';
import { useState } from 'react';
import { api, setSession } from '@/lib/api';

type Mode = 'login' | 'totp' | 'enroll' | 'change' | 'setup-phone' | 'setup';
interface Step { step: 'totp' | 'enroll' | 'change'; ticket: string; qr?: string; secret?: string; otpauthUrl?: string }
interface Done { accessToken: string; refreshToken: string; role: string; perms: string[]; phone: string; name: string | null; cityId: number }

const input = 'mt-1 h-12 w-full rounded-xl border border-line px-3 text-base font-normal';
const btn = 'mt-4 h-12 w-full rounded-xl bg-brand font-bold text-white disabled:opacity-50';

/**
 * Staff login: mobile + password, then the 6-digit code from the authenticator app on the staff member's phone.
 * First time (or after the owner resets it): SMS code + new password, then scan the QR.
 */
export default function LoginPage() {
  const [mode, setMode] = useState<Mode>('login');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [password2, setPassword2] = useState('');
  const [code, setCode] = useState('');
  const [step, setStep] = useState<Step | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(f: () => Promise<void>) {
    setBusy(true); setErr(null);
    try { await f(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  const post = <T,>(path: string, body: object) => api<T>(path, { method: 'POST', body: JSON.stringify(body) });
  const next = (s: Step) => { setStep(s); setCode(''); setPassword(''); setPassword2(''); setMode(s.step); };

  const finish = (r: Done) => {
    setSession({ accessToken: r.accessToken, refreshToken: r.refreshToken, phone: r.phone, cityId: r.cityId ?? 1, role: r.role, perms: r.perms, name: r.name });
    window.location.href = '../dashboard/';
  };

  return (
    <main className="grid min-h-screen place-items-center bg-plum p-4">
      <div className="w-full max-w-sm rounded-3xl bg-white p-6">
        <h1 className="text-3xl font-extrabold tracking-tight text-brand">SAB KUCH</h1>
        <p className="mb-5 text-black/60">Staff login</p>

        {mode === 'login' && (
          <form onSubmit={(e) => { e.preventDefault(); run(async () => next(await post<Step>('/staff/login', { phone, password }))); }}>
            <label className="block text-sm font-semibold">Mobile number
              <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="username" className={input} />
            </label>
            <label className="mt-3 block text-sm font-semibold">Password
              <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" autoComplete="current-password" className={input} />
            </label>
            <button disabled={busy || !phone || !password} className={btn}>Aage</button>
            <button type="button" className="mt-4 w-full text-sm text-plum underline" onClick={() => { setErr(null); setMode('setup-phone'); }}>
              Pehli dafa login SMS code se (agar owner ne ek dafa ka password nahi diya)
            </button>
          </form>
        )}

        {mode === 'totp' && step && (
          <form onSubmit={(e) => { e.preventDefault(); run(async () => finish(await post<Done>('/staff/login/totp', { ticket: step.ticket, code }))); }}>
            <label className="block text-sm font-semibold">Authenticator app ka 6 hindson wala code
              <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                aria-label="Authenticator code" className={`${input} tracking-[0.4em]`} />
            </label>
            <button disabled={busy || code.length !== 6} className={btn}>Login</button>
          </form>
        )}

        {mode === 'enroll' && step && (
          <form onSubmit={(e) => { e.preventDefault(); run(async () => finish(await post<Done>('/staff/login/totp', { ticket: step.ticket, code }))); }}>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-black/70">
              <li>Phone par <b>Google Authenticator</b> ya <b>Microsoft Authenticator</b> app lagayein (muft).</li>
              <li>App mein &quot;+&quot; dabayein aur yeh QR scan karein. Isi phone par khola hai? Neeche wala button dabayein, ya lambi key app mein &quot;Enter a setup key&quot; se likhein.</li>
              <li>App jo 6 hindsay dikhaye, neeche likhein.</li>
            </ol>
            {step.qr && <img src={step.qr} alt="Authenticator QR" className="mx-auto my-3 h-48 w-48" />}
            {step.otpauthUrl?.startsWith('otpauth://') && (
              <a href={step.otpauthUrl} className="mb-3 block rounded-xl border border-line py-3 text-center font-semibold">Isi phone ki Authenticator app mein jorein</a>
            )}
            {step.secret && <p className="break-all rounded-lg bg-black/5 p-2 text-center font-mono text-xs" aria-label="Secret key">{step.secret}</p>}
            <label className="mt-3 block text-sm font-semibold">App ka code
              <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} inputMode="numeric" maxLength={6}
                aria-label="Authenticator code" className={`${input} tracking-[0.4em]`} />
            </label>
            <button disabled={busy || code.length !== 6} className={btn}>Authenticator jor dein aur login karein</button>
          </form>
        )}

        {mode === 'change' && step && (
          <form onSubmit={(e) => { e.preventDefault(); run(async () => {
            if (password !== password2) throw new Error('Dono password aik jaise nahi.');
            next(await post<Step>('/staff/login/new-password', { ticket: step.ticket, newPassword: password }));
          }); }}>
            <p className="mb-3 text-sm text-black/70">Owner ka diya hua ek dafa ka password sahi hai. Ab apna naya password banayein. Yeh sirf aap ko maloom ho.</p>
            <label className="block text-sm font-semibold">Naya password (kam az kam 10 harf)
              <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" autoComplete="new-password" aria-label="Naya password" className={input} />
            </label>
            <label className="mt-3 block text-sm font-semibold">Password dobara
              <input value={password2} onChange={(e) => setPassword2(e.target.value)} type="password" autoComplete="new-password" aria-label="Password dobara" className={input} />
            </label>
            <button disabled={busy || password.length < 10} className={btn}>Password banayein</button>
          </form>
        )}

        {mode === 'setup-phone' && (
          <form onSubmit={(e) => { e.preventDefault(); run(async () => {
            const r = await post<{ message: string }>('/staff/setup/code', { phone });
            setInfo(r.message); setMode('setup');
          }); }}>
            <p className="mb-3 text-sm text-black/70">Owner ne aap ko staff banaya hai? Apna number likhein, SMS code aayega. Phir apna password banayein.</p>
            <p className="mb-3 rounded bg-black/5 p-2 text-xs text-black/70">Owner: SMS code ki zaroorat nahi. Server wale computer par ADMIN-PASSWORD.bat chala kar apna password banayein, phir Wapas login.</p>
            <label className="block text-sm font-semibold">Mobile number
              <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" className={input} />
            </label>
            <button disabled={busy || !phone} className={btn}>SMS code bhejein</button>
            <button type="button" className="mt-4 w-full text-sm text-plum underline" onClick={() => setMode('login')}>Wapas login</button>
          </form>
        )}

        {mode === 'setup' && (
          <form onSubmit={(e) => { e.preventDefault(); run(async () => {
            if (password !== password2) throw new Error('Dono password aik jaise nahi.');
            next(await post<Step>('/staff/setup', { phone, code, password }));
          }); }}>
            {info && <p className="mb-3 rounded-lg bg-black/5 p-2 text-sm">{info}</p>}
            <label className="block text-sm font-semibold">SMS code
              <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} inputMode="numeric" maxLength={6} aria-label="SMS code" className={input} />
            </label>
            <label className="mt-3 block text-sm font-semibold">Naya password (kam az kam 10 harf)
              <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" autoComplete="new-password" aria-label="Naya password" className={input} />
            </label>
            <label className="mt-3 block text-sm font-semibold">Password dobara
              <input value={password2} onChange={(e) => setPassword2(e.target.value)} type="password" autoComplete="new-password" aria-label="Password dobara" className={input} />
            </label>
            <button disabled={busy || code.length !== 6 || password.length < 10} className={btn}>Password banayein</button>
          </form>
        )}

        {err && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
      </div>
    </main>
  );
}
