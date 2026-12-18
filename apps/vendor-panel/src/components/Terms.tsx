'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, ApiError, DEMO } from '@/lib/api';
import { getSession } from '@/lib/session';
import { lang, tx } from '@/lib/lang';

const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/v1';
export interface Terms { version: number; title: string; body_ur: string; body_en: string; created_at: string }

/** The terms text in the panel's language, line by line. */
function TermsText({ t }: { t: Terms }) {
  const ur = lang() === 'ur';
  return (
    <div dir={ur ? 'rtl' : 'ltr'} className="max-h-64 overflow-y-auto rounded-xl border border-line bg-screen p-3 text-[15px] leading-7">
      <div className="mb-1 font-bold">{t.title}</div>
      {(ur ? t.body_ur : t.body_en).split('\n').map((l, i) => <p key={i}>{l}</p>)}
    </div>
  );
}

/**
 * Sign-up forms: shows the terms in force and the tick box. The form sends acceptTerms + termsVersion, so the server
 * records the exact version this owner saw. onChange gives the version once ticked, null otherwise.
 */
export function TermsBox({ onChange }: { onChange: (version: number | null) => void }) {
  const [t, setT] = useState<Terms | null | undefined>(undefined);
  const [on, setOn] = useState(false);
  useEffect(() => {
    fetch(`${BASE}/terms/business`, { headers: { 'x-lang': lang() } }).then((r) => r.json()).then((x: Terms | null) => setT(x ?? null)).catch(() => setT(null));
  }, []);
  useEffect(() => { onChange(on && t ? t.version : null); }, [on, t, onChange]);
  if (t === undefined) return <p className="text-sm text-black/55">{tx('Loading the terms…', 'شرائط لوڈ ہو رہی ہیں…')}</p>;
  if (t === null) return null;
  return (
    <div className="space-y-2">
      <h2 className="pt-2 font-bold">{tx('SAB KUCH terms', 'SAB KUCH کی شرائط')}</h2>
      <TermsText t={t} />
      <label className="flex items-start gap-2 text-[15px] font-semibold">
        <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="mt-1 h-5 w-5" aria-label={tx('I accept the terms', 'میں شرائط منظور کرتا ہوں')} />
        {tx('I have read these terms and accept them for my business.', 'میں نے یہ شرائط پڑھ لی ہیں اور اپنے کاروبار کے لیے منظور کرتا ہوں۔')}
      </label>
    </div>
  );
}

interface Mine { current: Terms | null; accepted: { version: number; at: string } | null; upToDate: boolean; canAccept: boolean }

/**
 * Panel: a business that has not accepted the terms in force (the office added it, or the admin published a new
 * version) sees them at the top of every page. Only the owner can accept; staff are told to ask the owner.
 */
export function TermsBanner() {
  const [m, setM] = useState<Mine | null>(null);
  const [on, setOn] = useState(false);
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const sid = DEMO ? null : getSession()?.storeId;
  const load = useCallback(() => { if (sid) api<Mine>(`/my/businesses/${sid}/terms`).then(setM).catch(() => setM(null)); }, [sid]);
  useEffect(() => { load(); }, [load]);
  if (!m || m.upToDate || !m.current) return null;
  const t = m.current;
  const accept = () => {
    setErr(null);
    api(`/my/businesses/${sid}/terms/accept`, { method: 'POST', body: JSON.stringify({ version: t.version }) })
      .then(load).catch((e) => { setErr((e as ApiError).message); load(); });
  };
  return (
    <div className="m-4 rounded-2xl border border-warn/40 bg-warnbg p-4">
      <div className="font-bold">{m.accepted ? tx('SAB KUCH terms have changed', 'SAB KUCH کی شرائط بدل گئی ہیں') : tx('Please accept SAB KUCH terms', 'براہ کرم SAB KUCH کی شرائط منظور کریں')}</div>
      <p className="mt-1 text-sm text-black/65">{m.canAccept
        ? tx('Read the terms, including the launch offer and when commission starts, and accept them for your business.', 'شرائط پڑھیں، جن میں لانچ آفر اور کمیشن کب شروع ہو گا لکھا ہے، اور اپنے کاروبار کے لیے منظور کریں۔')
        : tx('Only the business owner can accept these. Please ask the owner to log in and accept them.', 'یہ صرف کاروبار کا مالک منظور کر سکتا ہے۔ مالک سے کہیں کہ لاگ ان کر کے منظور کریں۔')}</p>
      {!open ? (
        <button className="mt-3 h-10 rounded-xl bg-plum px-4 text-sm font-semibold text-white" onClick={() => setOpen(true)}>{tx('Read the terms', 'شرائط پڑھیں')}</button>
      ) : (
        <div className="mt-3 space-y-3">
          <TermsText t={t} />
          {m.canAccept && (
            <>
              <label className="flex items-start gap-2 text-[15px] font-semibold">
                <input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} className="mt-1 h-5 w-5" aria-label={tx('I accept the terms', 'میں شرائط منظور کرتا ہوں')} />
                {tx('I have read these terms and accept them for my business.', 'میں نے یہ شرائط پڑھ لی ہیں اور اپنے کاروبار کے لیے منظور کرتا ہوں۔')}
              </label>
              <button disabled={!on} onClick={accept} className="h-11 rounded-xl bg-brand px-5 font-bold text-white disabled:opacity-50">{tx('Accept', 'منظور کریں')}</button>
            </>
          )}
          {err && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
        </div>
      )}
    </div>
  );
}
