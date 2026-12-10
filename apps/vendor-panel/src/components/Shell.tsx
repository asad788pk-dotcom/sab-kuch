'use client';
import { DEMO } from '@/lib/api';
import { NewWorkAlert } from './NewWorkAlert';
import { OpenSwitch } from './OpenSwitch';

type Page = 'rx' | 'orders' | 'wallet';
const NAV: { label: string; page?: Page; href?: string; soon?: boolean }[] = [
  { label: 'Nuskhay (Rx)', page: 'rx', href: '/' },
  // Orders board needs the live API; the static demo keeps it as "jald".
  { label: 'Orders', page: 'orders', href: '/orders/', soon: DEMO },
  { label: 'Catalog', soon: true },
  { label: 'Hisaab', page: 'wallet', href: '/wallet/', soon: DEMO },
  { label: 'Settings', soon: true },
];

export function Shell({ storeName, children, onLogout, page = 'rx' }: { storeName: string; children: React.ReactNode; onLogout?: () => void; page?: Page }) {
  return (
    <div className="min-h-screen md:grid md:grid-cols-[220px_minmax(0,1fr)]">
      <aside className="bg-plum text-white md:min-h-screen">
        <div className="px-5 py-4 md:py-6">
          <div className="text-2xl font-extrabold tracking-tight">SAB KUCH</div>
          <div className="text-sm text-white/70">Pharmacy partner panel</div>
        </div>
        <OpenSwitch />
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:pb-6">
          {NAV.map((n) => {
            const active = n.page === page;
            const cls = `flex shrink-0 items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-[15px] ${active ? 'bg-white text-plum font-semibold' : n.soon ? 'text-white/60' : 'text-white hover:bg-white/10'}`;
            if (n.soon || !n.href || active || DEMO) {
              return (
                <span key={n.label} className={cls}>
                  {n.label}
                  {n.soon && <span className="rounded-full bg-white/10 px-2 py-0.5 text-[12px]">jald</span>}
                </span>
              );
            }
            return <a key={n.label} href={n.href} className={cls}>{n.label}</a>;
          })}
        </nav>
        <div className="hidden px-5 text-sm text-white/70 md:block">
          <div className="font-semibold text-white">{storeName}</div>
          {DEMO ? <div className="mt-1">Demo mode · sample data</div> : onLogout && <button className="mt-2 underline" onClick={onLogout}>Logout</button>}
        </div>
      </aside>
      <div className="min-w-0">{children}</div>
      <NewWorkAlert />
    </div>
  );
}
