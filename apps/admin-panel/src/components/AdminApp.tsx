'use client';
import { useEffect, useState } from 'react';
import { DEMO, getSession, hasPerm, setSession, type AdminSession } from '@/lib/api';
import { MyAccount, ROLE_LABEL, Staff } from './Staff';
import { Dashboard } from './Dashboard';
import { Orders } from './Orders';
import { Prescriptions } from './Prescriptions';
import { BusinessTypes } from './BusinessTypes';
import { Businesses } from './Businesses';
import { Bookings } from './Bookings';
import { Stores } from './Stores';
import { Riders } from './Riders';
import { Payouts } from './Payouts';
import { Zones } from './Zones';
import { Audit } from './Audit';
import { Feedback } from './Feedback';
import { Applications } from './Applications';
import { Customers } from './Customers';
import { Registry } from './Registry';
import { adminApi } from '@/lib/admin';
import { Commission } from './Commission';
import { Ledgers } from './Ledgers';
import { Tickets } from './Tickets';
import { Sheets } from './Sheets';

export type Tab = 'dashboard' | 'registry' | 'applications' | 'customers' | 'prescriptions' | 'orders' | 'verticals' | 'businesses' | 'bookings' | 'stores' | 'riders' | 'payouts' | 'zones' | 'audit' | 'feedback' | 'staff' | 'account' | 'commission' | 'ledgers' | 'tickets' | 'sheets';
/** Each tab shows only for roles allowed to use it (the API checks every call again). 'a|b' = either permission. */
const allowed = (perm: string) => perm.split('|').some((p) => hasPerm(p));
const TABS: { id: Tab; label: string; perm: string }[] = [
  { id: 'dashboard', label: 'Aaj ka haal', perm: 'dashboard.view' },
  { id: 'registry', label: 'Registration', perm: 'people.view' },
  { id: 'applications', label: 'Nayi darkhwastein', perm: 'people.view' },
  { id: 'customers', label: 'Customers', perm: 'people.view' },
  { id: 'prescriptions', label: 'Nuskhay', perm: 'rx.view' },
  { id: 'orders', label: 'Orders', perm: 'orders.view' },
  { id: 'verticals', label: 'Karobar ki qismein', perm: 'settings.manage' },
  { id: 'businesses', label: 'Karobar', perm: 'people.view' },
  { id: 'bookings', label: 'Service bookings', perm: 'orders.view' },
  { id: 'stores', label: 'Stores', perm: 'people.view' },
  { id: 'riders', label: 'Riders', perm: 'people.view' },
  { id: 'tickets', label: 'Shikayatein', perm: 'tickets.view' },
  { id: 'ledgers', label: 'Hisaab (ledger)', perm: 'ledger.view' },
  { id: 'commission', label: 'Commission', perm: 'finance.view' },
  { id: 'payouts', label: 'Payouts', perm: 'finance.view' },
  { id: 'sheets', label: 'Sheets aur darwazay', perm: 'export.run|integrations.manage' },
  { id: 'zones', label: 'Zones', perm: 'zones.manage' },
  { id: 'audit', label: 'Audit log', perm: 'audit.view' },
  { id: 'feedback', label: 'Tester ki shikayatein', perm: 'audit.view' },
  { id: 'staff', label: 'Staff', perm: 'staff.manage' },
  { id: 'account', label: 'Mera account', perm: 'dashboard.view' },
];

async function logout(refreshToken?: string) {
  // End the session on the server too, so a copied refresh token stops working.
  if (refreshToken) await adminApi.logout(refreshToken).catch(() => {});
  setSession(null);
  window.location.href = './login/';
}

/** One-page admin: the tab lives in the URL hash so a tab can be bookmarked. */
export function AdminApp({ initial = 'dashboard' }: { initial?: Tab }) {
  const [s, setS] = useState<AdminSession | null>(null);
  const [tab, setTab] = useState<Tab>(initial);
  const [pending, setPending] = useState(0);

  useEffect(() => {
    const ses = getSession();
    // Old SMS-code sessions (no staff permissions) go back to the new staff login.
    if (!ses || !ses.perms?.length) { setSession(null); window.location.href = './login/'; return; }
    setS(ses);
    const read = () => { const h = window.location.hash.slice(1) as Tab; if (TABS.some((t) => t.id === h && allowed(t.perm))) setTab(h); };
    read();
    if (!allowed(TABS.find((t) => t.id === initial)?.perm ?? '')) setTab('account');
    if (hasPerm('people.view')) adminApi.applications().then((a) => setPending(a.riders.length + a.stores.length)).catch(() => {});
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
          <div className="text-sm text-white/70">{ROLE_LABEL[s.role ?? ''] ?? 'Staff'} · Multan</div>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:pb-6">
          {TABS.filter((t) => allowed(t.perm)).map((t) => (
            <button key={t.id} onClick={() => go(t.id)}
              className={`shrink-0 rounded-xl px-3 py-2.5 text-left text-[15px] ${tab === t.id ? 'bg-white font-semibold text-plum' : 'text-white/80 hover:bg-white/10'}`}>
              {t.label}
              {t.id === 'applications' && pending > 0 && <span className="ml-2 rounded-full bg-brand px-2 py-0.5 text-[12px] font-bold text-white">{pending}</span>}
            </button>
          ))}
        </nav>
        <div className="hidden px-5 text-sm text-white/70 md:block">
          {DEMO ? 'Demo mode · sample data' : (
            <button className="underline" onClick={() => { void logout(s.refreshToken); }}>Logout {s.name ?? s.phone}</button>
          )}
        </div>
      </aside>
      <main className="min-w-0 p-4 md:p-6">
        {tab === 'dashboard' && <Dashboard city={s.cityId} go={go} />}
        {tab === 'registry' && <Registry />}
        {tab === 'applications' && <Applications onCount={setPending} />}
        {tab === 'customers' && <Customers city={s.cityId} />}
        {tab === 'prescriptions' && <Prescriptions city={s.cityId} />}
        {tab === 'orders' && <Orders city={s.cityId} />}
        {tab === 'verticals' && <BusinessTypes city={s.cityId} />}
        {tab === 'businesses' && <Businesses city={s.cityId} />}
        {tab === 'bookings' && <Bookings canAct={hasPerm('orders.act')} />}
        {tab === 'stores' && <Stores city={s.cityId} />}
        {tab === 'riders' && <Riders city={s.cityId} />}
        {tab === 'tickets' && <Tickets />}
        {tab === 'ledgers' && <Ledgers />}
        {tab === 'commission' && <Commission />}
        {tab === 'sheets' && <Sheets />}
        {tab === 'payouts' && <Payouts />}
        {tab === 'zones' && <Zones city={s.cityId} />}
        {tab === 'audit' && <Audit />}
        {tab === 'feedback' && <Feedback />}
        {tab === 'staff' && <Staff />}
        {tab === 'account' && <MyAccount />}
      </main>
    </div>
  );
}
