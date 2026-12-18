'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { afterLogin } from '@/lib/me';
import { isTabOnly, setSession, setTabOnly } from '@/lib/session';
import { tx } from '@/lib/lang';
import { LangSwitch } from '@/components/Lang';

interface VerifyRes { accessToken: string; refreshToken: string; user: { role: string; storeIds?: string[]; pharmacistStoreIds?: string[] } }

/** True only on a test server that lists this number among its test accounts (/test/accounts is 404 on a live
 *  server). A ?test= link for any other number must not log the tab in: it could sign a person into an account
 *  someone else made, and whatever they then type (CNIC, bank account) would land in that account. */
async function isTestAccount(phone: string): Promise<boolean> {
  try {
    const r = await api<{ accounts?: { phone: string }[] }>('/test/accounts');
    const local = phone.replace(/^\+92/, '0');
    return !!r.accounts?.some((a) => a.phone === local);
  } catch { return false; }
}

/** Test servers only: the code the server just made for this test number (home test, code inbox) or the test
 *  password (internet test: from the start page's links.json, else 786786). null = type it by hand. */
async function testSecret(phone: string, m: 'otp' | 'password'): Promise<string | null> {
  if (m === 'password') {
    try {
      const j = await (await fetch('/links.json', { cache: 'no-store' })).json() as { password?: string };
      if (j.password && /^\S{6,40}$/.test(j.password)) return j.password;
    } catch { /* no start page here */ }
    return '786786';
  }
  for (let i = 0; i < 6; i++) {
    try {
      const list = await api<{ phone: string; code: string }[]>('/auth/dev/otp');
      const hit = [...list].reverse().find((x) => x.phone === phone);
      if (hit) return hit.code;
    } catch { return null; }
    await new Promise((ok) => setTimeout(ok, 500));
  }
  return null;
}

/** Login for every business (pharmacy, shop, service): mobile number, then password (or SMS code). One business opens its own home; several show the list. */
export default function LoginPage() {
  const [phone, setPhone] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  // 'password' when the server uses number + password (no SMS); 'otp' = SMS code.
  const [method, setMethod] = useState<'otp' | 'password'>('otp');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Naya account: name + number + password (+ SMS code when the server uses codes). Then the pharmacy / business form.
  const [signup, setSignup] = useState(false);
  const [name, setName] = useState('');
  const [pw1, setPw1] = useState('');
  const [pw2, setPw2] = useState('');
  const [needCode, setNeedCode] = useState(false);
  // Testing several businesses side by side in one browser: this tab keeps its own login.
  const [tabOnly, setTabOnlyState] = useState(false);
  useEffect(() => setTabOnlyState(isTabOnly()), []);
  const pickTabOnly = (on: boolean) => { setTabOnly(on); setTabOnlyState(on); };

  // Test servers only: the "Test accounts" page opens /login/?test=03000003001 in a new tab. That tab gets its own
  // login and logs in by itself (home test: the code from the code inbox; internet test: the test password).
  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get('test') ?? '';
    if (!/^03\d{9}$/.test(p)) return;
    void (async () => {
    if (!(await isTestAccount(p))) { setPhone(p); return; } // live server or not a test number: just fill the number
    try { if (sessionStorage.getItem('sab_test_done_' + p) === '1') return; sessionStorage.setItem('sab_test_done_' + p, '1'); } catch { /* go on */ }
    pickTabOnly(true);
    setPhone(p);
    run(async () => {
      const r = await api<{ phone: string; method?: 'otp' | 'password' }>('/auth/otp/request', { method: 'POST', body: JSON.stringify({ phone: p }) });
      const m = r.method === 'password' ? 'password' : 'otp';
      setMethod(m);
      setSentTo(r.phone);
      const secret = await testSecret(r.phone, m);
      if (!secret) return; // not a test server: the person types it as usual
      setCode(secret);
      await finish(r.phone, m, secret);
    });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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

  const createAccount = () => run(async () => {
    if (pw1.length < 6) throw new Error(tx('Make the password at least 6 characters.', 'پاس ورڈ کم از کم 6 حرف/ہندسوں کا رکھیں۔'));
    if (pw1 !== pw2) throw new Error(tx('Type the same password twice.', 'دونوں پاس ورڈ ایک جیسے لکھیں۔'));
    if (!needCode) {
      // Ask the server how this number is checked: password-only test servers need no SMS code.
      const r = await api<{ phone: string; method?: 'otp' | 'password' }>('/auth/otp/request', { method: 'POST', body: JSON.stringify({ phone }) });
      if (r.method !== 'password') { setNeedCode(true); return; }
    }
    const r = await api<VerifyRes>('/auth/signup', { method: 'POST',
      body: JSON.stringify({ phone, password: pw1, fullName: name, source: 'partner', ...(needCode ? { code } : {}) }) });
    setSession({ accessToken: r.accessToken, refreshToken: r.refreshToken, storeId: '', isPharmacist: false, phone });
    window.location.href = '/register/';
  });

  async function finish(to: string, m: 'otp' | 'password', secret: string) {
    const r = m === 'password'
      ? await api<VerifyRes>('/auth/password/login', { method: 'POST', body: JSON.stringify({ phone: to, password: secret }) })
      : await api<VerifyRes>('/auth/otp/verify', { method: 'POST', body: JSON.stringify({ phone: to, code: secret }) });
    if (r.user.role === 'rider') throw new Error(tx('This number is a rider account. Use a different number for a business.', 'یہ نمبر رائیڈر اکاؤنٹ ہے۔ کاروبار کے لیے الگ نمبر استعمال کریں۔'));
    const storeId = r.user.storeIds?.length === 1 ? r.user.storeIds[0] : '';
    setSession({ accessToken: r.accessToken, refreshToken: r.refreshToken, storeId, isPharmacist: !!r.user.pharmacistStoreIds?.includes(storeId), phone: to });
    // One business: its own home page (pharmacy, shop or service). Several: "which business?". None yet: the sign-up form.
    await afterLogin();
  }

  const verify = () => run(() => finish(sentTo!, method, code));

  return (
    <main className="grid min-h-screen place-items-center bg-plum p-4">
      <div className="w-full max-w-sm rounded-3xl bg-white p-6">
        <div className="flex items-start justify-between gap-2"><h1 className="text-3xl font-extrabold tracking-tight text-brand">SAB KUCH</h1><LangSwitch className="text-plum" /></div>
        <p className="mb-5 text-black/60">{tx('Business partner login (pharmacy, shop, service) · new business? Press "Create new account"', 'کاروبار پارٹنر لاگ اِن (فارمیسی، دکان، سروس) · نیا کاروبار؟ "نیا اکاؤنٹ بنائیں" دبائیں')}</p>
        {signup ? (
          <>
            <h2 className="mb-3 text-lg font-bold">{tx('New business account', 'نیا کاروبار اکاؤنٹ')}</h2>
            <label className="block text-sm font-semibold">{tx('Your full name', 'آپ کا پورا نام')}
              <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" className="mt-1 h-12 w-full rounded-xl border border-line px-3 text-base font-normal" />
            </label>
            <label className="mt-3 block text-sm font-semibold">{tx('Mobile number (this will be your login)', 'موبائل نمبر (یہی لاگ اِن ہو گا)')}
              <input value={phone} onChange={(e) => { setPhone(e.target.value); setNeedCode(false); }} inputMode="tel" placeholder="03xx xxxxxxx" className="mt-1 h-12 w-full rounded-xl border border-line px-3 text-base font-normal" />
            </label>
            <label className="mt-3 block text-sm font-semibold">{tx('New password', 'نیا پاس ورڈ')}
              <input value={pw1} onChange={(e) => setPw1(e.target.value)} type="password" autoComplete="new-password" maxLength={40} className="mt-1 h-12 w-full rounded-xl border border-line px-3 text-base font-normal" />
            </label>
            <label className="mt-3 block text-sm font-semibold">{tx('Password again', 'پاس ورڈ دوبارہ')}
              <input value={pw2} onChange={(e) => setPw2(e.target.value)} type="password" autoComplete="new-password" maxLength={40} className="mt-1 h-12 w-full rounded-xl border border-line px-3 text-base font-normal" />
            </label>
            {needCode && (
              <label className="mt-3 block text-sm font-semibold">{phone} {tx(': the 6-digit code you received', 'پر آیا ہوا 6 ہندسوں کا کوڈ')}
                <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" maxLength={6} className="mt-1 h-12 w-full rounded-xl border border-line px-3 text-base font-normal tracking-widest" />
              </label>
            )}
            <p className="mt-2 text-sm text-black/55">{tx('In the next step you\'ll fill in the full pharmacy or business form (CNIC, bank account, numbers).', 'اگلے قدم پر فارمیسی یا کاروبار کا پورا فارم (شناختی کارڈ، بینک اکاؤنٹ، نمبر) بھریں گے۔')}</p>
            <button disabled={busy || !name || !phone || !pw1} onClick={createAccount} className="mt-4 h-12 w-full rounded-xl bg-brand font-bold text-white disabled:opacity-50">
              {needCode ? tx('Create account', 'اکاؤنٹ بنائیں') : tx('Next', 'آگے')}
            </button>
            <button onClick={() => { setSignup(false); setNeedCode(false); setErr(null); }} className="mt-2 h-11 w-full text-sm underline">{tx('Already have an account? Log in', 'پہلے سے اکاؤنٹ ہے؟ لاگ اِن')}</button>
          </>
        ) : !sentTo ? (
          <>
            <label className="block text-sm font-semibold">{tx('Mobile number', 'موبائل نمبر')}
              <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="03xx xxxxxxx" className="mt-1 h-12 w-full rounded-xl border border-line px-3 text-base font-normal" />
            </label>
            <label className="mt-3 flex items-start gap-2 rounded-xl bg-black/[0.04] p-2.5 text-sm">
              <input type="checkbox" checked={tabOnly} onChange={(e) => pickTabOnly(e.target.checked)} className="mt-0.5 h-5 w-5 shrink-0" />
              <span>{tx('Separate account in this tab only (to open several businesses side by side in one browser, e.g. for testing)',
                'صرف اس ٹیب میں الگ اکاؤنٹ (ایک ہی براؤزر میں کئی کاروبار ساتھ ساتھ کھولنے کے لیے، جیسے ٹیسٹ میں)')}</span>
            </label>
            <button disabled={busy} onClick={send} className="mt-4 h-12 w-full rounded-xl bg-brand font-bold text-white disabled:opacity-50">{tx('Next', 'آگے')}</button>
            <button onClick={() => { setSignup(true); setErr(null); setCode(''); }} className="mt-3 h-12 w-full rounded-xl border-2 border-brand font-bold text-brand">{tx('Create new account', 'نیا اکاؤنٹ بنائیں')}</button>
          </>
        ) : (
          <>
            {method === 'password' ? (
              <>
                <p className="text-[15px]">{sentTo} {tx(': enter the password.', 'کا پاس ورڈ لکھیں۔')}</p>
                <label className="mt-3 block text-sm font-semibold">{tx('Password', 'پاس ورڈ')}
                  <input value={code} onChange={(e) => setCode(e.target.value)} type="password" autoComplete="current-password" maxLength={128}
                    onKeyDown={(e) => { if (e.key === 'Enter' && code) verify(); }}
                    className="mt-1 h-12 w-full rounded-xl border border-line px-3 text-base font-normal" />
                </label>
                <p className="mt-2 text-sm text-black/55">{tx('No password or forgot it? Get a new password from the SAB KUCH office.', 'پاس ورڈ نہیں ہے یا بھول گئے؟ SAB KUCH آفس سے نیا پاس ورڈ لیں۔')}</p>
              </>
            ) : (
              <>
                <p className="text-[15px]">{sentTo} {tx(': a 6-digit code was sent.', 'پر 6 ہندسوں کا کوڈ بھیجا۔')}</p>
                <label className="mt-3 block text-sm font-semibold">{tx('SMS code', 'SMS کوڈ')}
                  <input value={code} onChange={(e) => setCode(e.target.value)} inputMode="numeric" maxLength={6} className="mt-1 h-12 w-full rounded-xl border border-line px-3 text-base font-normal tracking-widest" />
                </label>
              </>
            )}
            <button disabled={busy} onClick={verify} className="mt-4 h-12 w-full rounded-xl bg-brand font-bold text-white disabled:opacity-50">{tx('Log in', 'لاگ اِن')}</button>
            <button onClick={() => setSentTo(null)} className="mt-2 h-11 w-full text-sm underline">{tx('Change number', 'نمبر بدلیں')}</button>
          </>
        )}
        {err && <p className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
      </div>
    </main>
  );
}
