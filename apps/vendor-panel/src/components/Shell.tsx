'use client';
import { DEMO } from '@/lib/api';
import { TermsBanner } from './Terms';
import { NewWorkAlert } from './NewWorkAlert';
import { OpenSwitch } from './OpenSwitch';
import { AppLinkButton, ViewSwitch } from './ViewMode';

import { storeKind } from '@/lib/me';
import { getSession, isTabOnly } from '@/lib/session';
import { useEffect } from 'react';
import { tx } from '@/lib/lang';
import { LangSwitch } from '@/components/Lang';

type Page = 'rx' | 'orders' | 'wallet' | 'catalog' | 'bookings' | 'website' | 'messages';
type Nav = { label: string; page?: Page; href?: string; soon?: boolean };
const NAV: Nav[] = [
  { label: tx('Prescriptions (Rx)', 'نسخے (Rx)'), page: 'rx', href: '/' },
  // Orders board needs the live API; the static demo keeps it as "jald".
  { label: tx('Orders', 'آرڈر'), page: 'orders', href: '/orders/', soon: DEMO },
  { label: tx('Catalog', 'کیٹلاگ'), soon: true },
  { label: tx('Accounts', 'حساب'), page: 'wallet', href: '/wallet/', soon: DEMO },
  { label: tx('Settings', 'سیٹنگز'), soon: true },
];
/** Shops (grocery, cosmetics, wholesale ...) and services (plumber, electrician ...) get their own menu. */
const SHOP_NAV: Nav[] = [
  { label: tx('Orders', 'آرڈر'), page: 'orders', href: '/orders/' },
  { label: tx('Catalog (items)', 'کیٹلاگ (سامان)'), page: 'catalog', href: '/catalog/' },
  { label: tx('Messages / photos', 'پیغام / تصویر'), page: 'messages', href: '/messages/' },
  { label: tx('Accounts', 'حساب'), page: 'wallet', href: '/wallet/' },
  { label: tx('Connect your website', 'ویب سائٹ سے جوڑیں'), page: 'website', href: '/website/' },
];
const SERVICE_NAV: Nav[] = [
  { label: tx('Jobs (bookings)', 'کام (بکنگ)'), page: 'bookings', href: '/bookings/' },
  { label: tx('Messages / photos', 'پیغام / تصویر'), page: 'messages', href: '/messages/' },
  { label: tx('Accounts', 'حساب'), page: 'wallet', href: '/wallet/' },
  { label: tx('Connect your website', 'ویب سائٹ سے جوڑیں'), page: 'website', href: '/website/' },
];
const SUB: Record<string, string> = { rx: tx('Pharmacy partner panel', 'فارمیسی پارٹنر پینل'), shop: tx('Shop partner panel', 'دکان پارٹنر پینل'), service: tx('Service partner panel', 'سروس پارٹنر پینل') };

export function Shell({ storeName: givenName, children, onLogout, page = 'rx' }: { storeName: string; children: React.ReactNode; onLogout?: () => void; page?: Page }) {
  // Each business sees only its own menu: pharmacy = prescriptions, shop (food, grocery, plastic ...) = orders + items,
  // service (plumber, electrician ...) = jobs. The pages and the server check the same thing again.
  const kind = storeKind();
  const nav = kind === 'shop' ? SHOP_NAV : kind === 'service' ? SERVICE_NAV : NAV;
  const sess = DEMO ? null : getSession();
  const sub = sess?.typeName ? `${sess.typeName} · ${tx('partner panel', 'پارٹنر پینل')}` : SUB[kind];
  const many = (sess?.storeCount ?? 0) > 1;
  const storeName = sess?.storeName || givenName;
  // A tab with its own login (testing several businesses side by side): the browser tab shows which business it is.
  useEffect(() => { if (isTabOnly() && storeName) document.title = `${storeName} · SAB KUCH`; }, [storeName]);
  return (
    <div className="min-h-screen md:grid md:grid-cols-[220px_minmax(0,1fr)]">
      <aside className="bg-plum text-white md:min-h-screen">
        <div className="flex items-start justify-between gap-3 px-5 py-4 md:block md:py-6">
          <div className="min-w-0">
            <div className="text-2xl font-extrabold tracking-tight">SAB KUCH</div>
            <div className="text-sm text-white/70">{sub}</div>
            <LangSwitch className="mt-2 text-white" />
          </div>
          {/* Phone: store name and Logout stay on top (the desktop shows them under the menu). */}
          <div className="min-w-0 text-right text-sm text-white/75 md:hidden">
            <div className="truncate font-semibold text-white">{storeName}</div>
            {!DEMO && onLogout && <button className="mt-1 min-h-9 underline" onClick={onLogout}>{tx('Log out', 'لاگ آؤٹ')}</button>}
          </div>
        </div>
        <OpenSwitch />
        {/* Phone only (it hides itself on a computer): mobile view fits the screen, computer view shows the wide layout. Not md:hidden, so it stays in computer view to switch back. */}
        <div className="space-y-1 px-3 pb-2"><ViewSwitch dark /><AppLinkButton /></div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:pb-6">
          {nav.map((n) => {
            const active = n.page === page;
            const cls = `flex shrink-0 items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-[15px] ${active ? 'bg-white text-plum font-semibold' : n.soon ? 'text-white/60' : 'text-white hover:bg-white/10'}`;
            if (n.soon || !n.href || active || DEMO) {
              return (
                <span key={n.label} className={cls}>
                  {n.label}
                  {n.soon && <span className="rounded-full bg-white/10 px-2 py-0.5 text-[12px]">{tx('soon', 'جلد')}</span>}
                </span>
              );
            }
            return <a key={n.label} href={n.href} className={cls}>{n.label}</a>;
          })}
        </nav>
        {many && <a href="/choose/" className="mx-3 mb-3 flex min-h-10 items-center justify-center rounded-xl border border-white/30 px-3 text-sm font-semibold text-white hover:bg-white/10">⇄ {tx('Change business', 'کاروبار بدلیں')}</a>}
        <div className="hidden px-5 text-sm text-white/70 md:block">
          <div className="font-semibold text-white">{storeName}</div>
          {DEMO ? <div className="mt-1">{tx('Demo mode · sample data', 'ڈیمو موڈ · نمونہ ڈیٹا')}</div> : onLogout && <button className="mt-2 underline" onClick={onLogout}>{tx('Log out', 'لاگ آؤٹ')}</button>}
        </div>
      </aside>
      <div className="min-w-0"><TermsBanner />{children}</div>
      <NewWorkAlert />
    </div>
  );
}
