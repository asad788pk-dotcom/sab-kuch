'use client';
import { useEffect, useState } from 'react';
import { DEMO, getSession, setSession, type AdminSession } from '@/lib/api';
import { Dashboard } from './Dashboard';
import { Orders } from './Orders';
import { Verticals } from './Verticals';
import { Stores } from './Stores';
import { Riders } from './Riders';
import { Payouts } from './Payouts';
import { Zones } from './Zones';
import { Audit } from './Audit';

export type Tab = 'dashboard' | 'orders' | 'verticals' | 'stores' | 'riders' | 'payouts' | 'zones' | 'audit';
const TABS: { id: Tab; label: string }[] = [
  { id: 'dashboard', label: 'Aaj ka haal' },
  { id: 'orders', label: 'Orders' },
  { id: 'verticals', label: 'Khaanay (on/off)' },
  { id: 'stores', label: 'Stores' },
  { id: 'riders', label: 'Riders' },
  { id: 'payouts', label: 'Payouts' },
  { id: 'zones', label: 'Zones' },
  { id: 'audit', label: 'Audit log' },
];

/** One-page admin: the tab lives in the URL hash so a tab can be bookmarked. */
export function AdminApp({ initial = 'dashboard' }: { initial?: Tab }) {
  const [s, setS] = useState<AdminSession | null>(null);
  const [tab, setTab] = useState<Tab>(initial);

  useEffect(() => {
    const ses = getSession();
    if (!ses) { window.location.href = './login/'; return; }
    setS(ses);
    const read = () => { const h = window.location.hash.slice(1) as Tab; if (TABS.some((t) => t.id === h)) setTab(h); };
    read();
    window.addEventListener('hashchange', read);
    return () => window.removeEventListener('hashchange', read);
  }, []);

  if (!s) return null;
  const go = (t: Tab) => { setTab(t); history.replaceState(null, '', '#' + t); };

  return (
    <div className="min-h-screen md:grid md:grid-cols-[230px_minmax(0,1fr)]">
      <aside className="bg-plum text-white md:min-h-screen">
        <div className="px-5 py-4 md:py-6">
          <div className="text-2xl font-extrabold tracking-tight">SAB KUCH</div>
          <div className="text-sm text-white/70">Admin · Multan</div>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:pb-6">
          {TABS.map((t) => (
            <button key={t.id} onClick={() => go(t.id)}
              className={`shrink-0 rounded-xl px-3 py-2.5 text-left text-[15px] ${tab === t.id ? 'bg-white font-semibold text-plum' : 'text-white/80 hover:bg-white/10'}`}>
              {t.label}
            </button>
          ))}
        </nav>
        <div className="hidden px-5 text-sm text-white/70 md:block">
          {DEMO ? 'Demo mode · sample data' : (
            <button className="underline" onClick={() => { setSession(null); window.location.href = './login/'; }}>Logout {s.phone}</button>
          )}
        </div>
      </aside>
      <main className="min-w-0 p-4 md:p-6">
        {tab === 'dashboard' && <Dashboard city={s.cityId} go={go} />}
        {tab === 'orders' && <Orders city={s.cityId} />}
        {tab === 'verticals' && <Verticals city={s.cityId} />}
        {tab === 'stores' && <Stores city={s.cityId} />}
        {tab === 'riders' && <Riders city={s.cityId} />}
        {tab === 'payouts' && <Payouts />}
        {tab === 'zones' && <Zones city={s.cityId} />}
        {tab === 'audit' && <Audit />}
      </main>
    </div>
  );
}
