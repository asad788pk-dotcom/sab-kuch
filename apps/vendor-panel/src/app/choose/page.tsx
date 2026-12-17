'use client';
import { useEffect, useState } from 'react';
import { getMe, homeFor, typeNameOf, workAs, type Me } from '@/lib/me';
import { getSession, setSession } from '@/lib/session';
import { tx } from '@/lib/lang';
import { LangSwitch } from '@/components/Lang';

const STATUS: Record<string, string> = {
  approved: tx('Open', 'کھلا ہے'), pending: tx('Waiting for approval', 'منظوری کا انتظار'), rejected: tx('Needs a fix', 'درستی چاہیے'),
};

/**
 * One login, several businesses (say a pharmacy and a food point): pick which one to work as.
 * Each opens with only its own menu, orders, jobs and accounts; "Change business" in the menu comes back here.
 */
export default function ChoosePage() {
  const [me, setMe] = useState<Me | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!getSession()) { window.location.href = '/login/'; return; }
    getMe().then((m) => {
      if (m.stores.length === 0) { window.location.href = '/register/'; return; }
      setMe(m);
    }).catch((e) => setErr((e as Error).message));
  }, []);

  const current = typeof window === 'undefined' ? '' : getSession()?.storeId;
  return (
    <main className="grid min-h-screen place-items-center bg-plum p-4">
      <div className="w-full max-w-md rounded-3xl bg-white p-6">
        <div className="flex items-start justify-between gap-2"><h1 className="text-3xl font-extrabold tracking-tight text-brand">SAB KUCH</h1><LangSwitch className="text-plum" /></div>
        <p className="mb-4 mt-1 text-black/60">{tx('Which business do you want to open?', 'کون سا کاروبار کھولنا ہے؟')}</p>
        {err && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
        {!me && !err && <p className="text-black/50">{tx('Loading…', 'لوڈ ہو رہا ہے…')}</p>}
        <div className="space-y-2">
          {me?.stores.map((st) => (
            <button key={st.id}
              onClick={() => { workAs(st, me.stores.length); window.location.href = st.kyc_status === 'approved' ? homeFor(st.vertical_kind ?? 'rx') : '/register/'; }}
              className={`w-full rounded-2xl border-2 p-4 text-start ${st.id === current ? 'border-brand bg-brand/5' : 'border-line hover:border-brand'}`}>
              <div className="text-lg font-bold">{st.store_name}</div>
              <div className="text-sm text-black/60">{typeNameOf(st)} · {STATUS[st.kyc_status] ?? st.kyc_status}</div>
            </button>
          ))}
        </div>
        <a href="/register/business/" className="mt-4 block text-center text-sm underline">{tx('+ Register another business', '+ ایک اور کاروبار رجسٹر کریں')}</a>
        <button onClick={() => { setSession(null); window.location.href = '/login/'; }} className="mt-2 h-11 w-full text-sm underline">{tx('Log out', 'لاگ آؤٹ')}</button>
      </div>
    </main>
  );
}
