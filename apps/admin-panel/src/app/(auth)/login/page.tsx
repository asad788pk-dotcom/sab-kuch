'use client';
import { useState } from 'react';
import { api, setSession } from '@/lib/api';
import { tx } from '@/lib/lang';

import { LangSwitch } from '@/components/Lang';
type Mode = 'login' | 'totp' | 'enroll' | 'change' | 'setup-phone' | 'setup';
interface Step { step: 'totp' | 'enroll' | 'change'; ticket: string; qr?: string; secret?: string }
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
        <div className="flex items-start justify-between gap-2"><h1 className="text-3xl font-extrabold tracking-tight text-brand">SAB KUCH</h1><LangSwitch className="text-plum" /></div>
        <p className="mb-5 text-black/60">{tx('Staff login', 'اسٹاف لاگ ان')}</p>

        {mode === 'login' && (
          <form onSubmit={(e) => { e.preventDefault(); run(async () => next(await post<Step>('/staff/login', { phone, password }))); }}>
            <label className="block text-sm font-semibold">{tx('Mobile number', 'موبائل نمبر')}
              <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="username" className={input} />
            </label>
            <label className="mt-3 block text-sm font-semibold">{tx('Password', 'پاس ورڈ')}
              <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" autoComplete="current-password" className={input} />
            </label>
            <button disabled={busy || !phone || !password} className={btn}>{tx('Next', 'آگے')}</button>
            <button type="button" className="mt-4 w-full text-sm text-plum underline" onClick={() => { setErr(null); setMode('setup-phone'); }}>
              {tx('First login with an SMS code (if the owner didn\'t give a one-time password)', 'پہلی دفعہ لاگ ان SMS کوڈ سے (اگر مالک نے ایک دفعہ کا پاس ورڈ نہیں دیا)')}
            </button>
          </form>
        )}

        {mode === 'totp' && step && (
          <form onSubmit={(e) => { e.preventDefault(); run(async () => finish(await post<Done>('/staff/login/totp', { ticket: step.ticket, code }))); }}>
            <label className="block text-sm font-semibold">{tx('6-digit code from the authenticator app', 'آتھنٹیکیٹر ایپ کا 6 ہندسوں والا کوڈ')}
              <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                aria-label={tx('Authenticator code', 'آتھنٹیکیٹر کوڈ')} className={`${input} tracking-[0.4em]`} />
            </label>
            <button disabled={busy || code.length !== 6} className={btn}>{tx('Log in', 'لاگ ان')}</button>
          </form>
        )}

        {mode === 'enroll' && step && (
          <form onSubmit={(e) => { e.preventDefault(); run(async () => finish(await post<Done>('/staff/login/totp', { ticket: step.ticket, code }))); }}>
            <ol className="list-decimal space-y-1 pl-5 text-sm text-black/70">
              <li>{tx('Install', 'فون پر')} <b>Google Authenticator</b> {tx('or', 'یا')} <b>Microsoft Authenticator</b> {tx('on your phone (free).', 'ایپ لگائیں (مفت)۔')}</li>
              <li>{tx('In the app press "+" and scan this QR.', 'ایپ میں "+" دبائیں اور یہ QR اسکین کریں۔')}</li>
              <li>{tx('Type the 6 digits the app shows below.', 'ایپ جو 6 ہندسے دکھائے، نیچے لکھیں۔')}</li>
            </ol>
            {step.qr && <img src={step.qr} alt={tx('Authenticator QR', 'آتھنٹیکیٹر QR')} className="mx-auto my-3 h-48 w-48" />}
            {step.secret && <p className="break-all rounded-lg bg-black/5 p-2 text-center font-mono text-xs" aria-label={tx('Secret key', 'خفیہ کی')}>{step.secret}</p>}
            <label className="mt-3 block text-sm font-semibold">{tx('App code', 'ایپ کا کوڈ')}
              <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} inputMode="numeric" maxLength={6}
                aria-label={tx('Authenticator code', 'آتھنٹیکیٹر کوڈ')} className={`${input} tracking-[0.4em]`} />
            </label>
            <button disabled={busy || code.length !== 6} className={btn}>{tx('Link authenticator and log in', 'آتھنٹیکیٹر جوڑ دیں اور لاگ ان کریں')}</button>
          </form>
        )}

        {mode === 'change' && step && (
          <form onSubmit={(e) => { e.preventDefault(); run(async () => {
            if (password !== password2) throw new Error(tx('The two passwords don\'t match.', 'دونوں پاس ورڈ ایک جیسے نہیں۔'));
            next(await post<Step>('/staff/login/new-password', { ticket: step.ticket, newPassword: password }));
          }); }}>
            <p className="mb-3 text-sm text-black/70">{tx('The owner\'s one-time password is correct. Now make your own new password, known only to you.', 'مالک کا دیا ہوا ایک دفعہ کا پاس ورڈ درست ہے۔ اب اپنا نیا پاس ورڈ بنائیں۔ یہ صرف آپ کو معلوم ہو۔')}</p>
            <label className="block text-sm font-semibold">{tx('New password (at least 10 characters)', 'نیا پاس ورڈ (کم از کم 10 حروف)')}
              <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" autoComplete="new-password" aria-label={tx('New password', 'نیا پاس ورڈ')} className={input} />
            </label>
            <label className="mt-3 block text-sm font-semibold">{tx('Password again', 'پاس ورڈ دوبارہ')}
              <input value={password2} onChange={(e) => setPassword2(e.target.value)} type="password" autoComplete="new-password" aria-label={tx('Password again', 'پاس ورڈ دوبارہ')} className={input} />
            </label>
            <button disabled={busy || password.length < 10} className={btn}>{tx('Create password', 'پاس ورڈ بنائیں')}</button>
          </form>
        )}

        {mode === 'setup-phone' && (
          <form onSubmit={(e) => { e.preventDefault(); run(async () => {
            const r = await post<{ message: string }>('/staff/setup/code', { phone });
            setInfo(r.message); setMode('setup');
          }); }}>
            <p className="mb-3 text-sm text-black/70">{tx('Did the owner make you staff? Usually the owner gives you a one-time password: go back and log in with your number and that password. Only where the owner has switched SMS setup on, enter your number here to get an SMS code.', 'مالک نے آپ کو اسٹاف بنایا ہے؟ عام طور پر مالک آپ کو ایک دفعہ کا پاس ورڈ دیتا ہے: واپس جا کر اپنے نمبر اور اسی پاس ورڈ سے لاگ ان کریں۔ صرف جہاں مالک نے SMS سیٹ اپ کھولا ہو، یہاں نمبر لکھ کر SMS کوڈ منگوائیں۔')}</p>
            <p className="mb-3 rounded bg-black/5 p-2 text-xs text-black/70">{tx('Owner: no SMS code needed. Run ADMIN-PASSWORD.bat on the server computer to make your password, then press Back to login.', 'مالک: SMS کوڈ کی ضرورت نہیں۔ سرور والے کمپیوٹر پر ADMIN-PASSWORD.bat چلا کر اپنا پاس ورڈ بنائیں، پھر واپس لاگ ان۔')}</p>
            <label className="block text-sm font-semibold">{tx('Mobile number', 'موبائل نمبر')}
              <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" className={input} />
            </label>
            <button disabled={busy || !phone} className={btn}>{tx('Send SMS code', 'SMS کوڈ بھیجیں')}</button>
            <button type="button" className="mt-4 w-full text-sm text-plum underline" onClick={() => setMode('login')}>{tx('Back to login', 'واپس لاگ ان')}</button>
          </form>
        )}

        {mode === 'setup' && (
          <form onSubmit={(e) => { e.preventDefault(); run(async () => {
            if (password !== password2) throw new Error(tx('The two passwords don\'t match.', 'دونوں پاس ورڈ ایک جیسے نہیں۔'));
            next(await post<Step>('/staff/setup', { phone, code, password }));
          }); }}>
            {info && <p className="mb-3 rounded-lg bg-black/5 p-2 text-sm">{info}</p>}
            <label className="block text-sm font-semibold">{tx('SMS code', 'SMS کوڈ')}
              <input value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} inputMode="numeric" maxLength={6} aria-label={tx('SMS code', 'SMS کوڈ')} className={input} />
            </label>
            <label className="mt-3 block text-sm font-semibold">{tx('New password (at least 10 characters)', 'نیا پاس ورڈ (کم از کم 10 حروف)')}
              <input value={password} onChange={(e) => setPassword(e.target.value)} type="password" autoComplete="new-password" aria-label={tx('New password', 'نیا پاس ورڈ')} className={input} />
            </label>
            <label className="mt-3 block text-sm font-semibold">{tx('Password again', 'پاس ورڈ دوبارہ')}
              <input value={password2} onChange={(e) => setPassword2(e.target.value)} type="password" autoComplete="new-password" aria-label={tx('Password again', 'پاس ورڈ دوبارہ')} className={input} />
            </label>
            <button disabled={busy || code.length !== 6 || password.length < 10} className={btn}>{tx('Create password', 'پاس ورڈ بنائیں')}</button>
          </form>
        )}

        {err && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
      </div>
    </main>
  );
}
