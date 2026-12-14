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
  const [menu, setMenu] = useState(false);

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
  const go = (t: Tab) => { setTab(t); history.replaceState(null, '', '#' + t); window.scrollTo(0, 0); };

  const visible = TABS.filter((t) => allowed(t.perm));
  const current = TABS.find((t) => t.id === tab);
  const who = (
    <span>{DEMO ? 'Demo mode · sample data' : (
      <button className="underline" onClick={() => { void logout(s.refreshToken); }}>Logout {s.name ?? s.phone}</button>
    )}</span>
  );

  return (
    <div className="min-h-screen md:grid md:grid-cols-[230px_minmax(0,1fr)]">
      {/* Phone: a slim bar on top with the page name and a Menu button that opens every tab as big buttons. */}
      <header className="sticky top-0 z-40 flex items-center gap-3 bg-plum px-4 py-3 text-white md:hidden">
        <div className="min-w-0 flex-1">
          <div className="text-lg font-extrabold leading-tight tracking-tight">SAB KUCH</div>
          <div className="truncate text-sm text-white/75">{current?.label ?? ''}</div>
        </div>
        {pending > 0 && <button onClick={() => go('applications')} className="rounded-full bg-brand px-2.5 py-1 text-[13px] font-bold">{pending} nayi</button>}
        <button onClick={() => setMenu(true)} aria-expanded={menu} aria-label="Menu kholein" className="h-11 rounded-xl bg-white px-4 font-bold text-plum">Menu</button>
      </header>
      {menu && (
        <div role="dialog" aria-modal="true" aria-label="Menu" className="fixed inset-0 z-50 overflow-y-auto bg-plum p-4 text-white md:hidden">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <div className="text-xl font-extrabold">SAB KUCH</div>
              <div className="text-sm text-white/70">{ROLE_LABEL[s.role ?? ''] ?? 'Staff'} · Multan</div>
            </div>
            <button onClick={() => setMenu(false)} className="h-11 rounded-xl bg-white/15 px-4 font-bold">Band karein</button>
          </div>
          <nav className="grid grid-cols-2 gap-2">
            {visible.map((t) => (
              <button key={t.id} onClick={() => { go(t.id); setMenu(false); }}
                className={`min-h-14 rounded-xl px-3 py-2 text-left text-[15px] ${tab === t.id ? 'bg-white font-semibold text-plum' : 'bg-white/10 text-white'}`}>
                {t.label}
                {t.id === 'applications' && pending > 0 && <span className="ml-2 rounded-full bg-brand px-2 py-0.5 text-[12px] font-bold text-white">{pending}</span>}
              </button>
            ))}
          </nav>
          <div className="mt-6 text-sm text-white/80">{who}</div>
        </div>
      )}
      <aside className="hidden bg-plum text-white md:block md:min-h-screen">
        <div className="px-5 py-6">
          <div className="text-2xl font-extrabold tracking-tight">SAB KUCH</div>
          <div className="text-sm text-white/70">{ROLE_LABEL[s.role ?? ''] ?? 'Staff'} · Multan</div>
        </div>
        <nav className="flex flex-col gap-1 px-3 pb-6">
          {visible.map((t) => (
            <button key={t.id} onClick={() => go(t.id)}
              className={`rounded-xl px-3 py-2.5 text-left text-[15px] ${tab === t.id ? 'bg-white font-semibold text-plum' : 'text-white/80 hover:bg-white/10'}`}>
              {t.label}
              {t.id === 'applications' && pending > 0 && <span className="ml-2 rounded-full bg-brand px-2 py-0.5 text-[12px] font-bold text-white">{pending}</span>}
            </button>
          ))}
        </nav>
        <div className="px-5 text-sm text-white/70">{who}</div>
      </aside>
      <main className="min-w-0 p-3 sm:p-4 md:p-6">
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
