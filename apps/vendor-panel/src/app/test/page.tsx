'use client';
import { useEffect, useMemo, useState } from 'react';
import { tx } from '@/lib/lang';
import { LangSwitch } from '@/components/Lang';

const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/v1';

type Account = { phone: string; name: string; role: string; business: string | null; type: string | null; typeSlug: string | null; kind: string | null; categories: string | null };
type Group = { key: string; title: string; who: 'customer' | 'rider' | 'business'; accounts: Account[] };

/**
 * Test servers only (home test and internet test). Pick a module at the top (pharmacy, a shop type or a service)
 * and its 5 test shops open, each logged in by itself in its own tab; the same 5 customers and 5 riders serve every
 * module, so orders can be placed, refused and passed on between the 5 shops side by side in one browser.
 * The server answers 404 on a real server, so this page then only says so.
 */
export default function TestAccountsPage() {
  const [data, setData] = useState<{ login: string; accounts: Account[] } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [apps, setApps] = useState<{ customer: string; rider: string } | null>(null);
  const [blocked, setBlocked] = useState(false);

  useEffect(() => {
    document.title = 'Test accounts · SAB KUCH';
    fetch(BASE + '/test/accounts', { cache: 'no-store' })
      .then(async (r) => {
        if (r.status === 404) throw new Error(tx('This page works only on the home test and the internet test.', 'یہ صفحہ صرف گھر کے ٹیسٹ اور انٹرنیٹ والے ٹیسٹ پر چلتا ہے۔'));
        if (!r.ok) throw new Error(tx('The server did not answer. Is the test running?', 'سرور نے جواب نہیں دیا۔ کیا ٹیسٹ چل رہا ہے؟'));
        setData(await r.json());
      })
      .catch((e) => setErr(e instanceof Error && e.message !== 'Failed to fetch' ? e.message : tx('The server did not answer. Is the test running?', 'سرور نے جواب نہیں دیا۔ کیا ٹیسٹ چل رہا ہے؟')));
    // Internet test: the start page's links.json gives the customer/rider address. Home test: ports 8081 / 8082.
    const home = { customer: `${location.protocol}//${location.hostname}:8081/`, rider: `${location.protocol}//${location.hostname}:8082/` };
    fetch('/links.json', { cache: 'no-store' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { main?: string } | null) => {
        const main = j?.main?.replace(/\/+$/, '');
        setApps(main ? { customer: main + '/customer/', rider: main + '/rider/' } : home);
      })
      .catch(() => setApps(home));
  }, []);

  // Number pattern of the ready 5: 0300000 + 3-digit group + 1..5. The group says which module it belongs to.
  const groupOf = (phone: string) => (/^0300000(\d{3})[1-5]$/.exec(phone)?.[1] ?? null);

  /** Modules (pharmacy, each shop type, each service) with their 5 test shops; plus the shared riders and customers. */
  const { modules, riders, customers, older } = useMemo(() => {
    const modules: Group[] = [];
    const older: Account[] = [];
    const riders: Account[] = [];
    const customers: Account[] = [];
    for (const a of data?.accounts ?? []) {
      const g = groupOf(a.phone);
      if (a.role === 'customer') { if (g === '100') customers.push(a); else older.push(a); continue; }
      if (a.role === 'rider') { if (g === '200') riders.push(a); else older.push(a); continue; }
      if (!a.business) continue;
      if (!g || Number(g) < 300) { if (!older.some((x) => x.phone === a.phone && x.business === a.business)) older.push(a); continue; }
      const title = a.kind === 'service' && a.categories ? a.categories : a.type ?? tx('Business', 'کاروبار');
      let m = modules.find((x) => x.key === g);
      if (!m) modules.push((m = { key: g, title, who: 'business', accounts: [] }));
      if (!m.accounts.some((x) => x.phone === a.phone)) m.accounts.push(a);
    }
    modules.sort((x, y) => Number(x.key) - Number(y.key));
    return { modules, riders, customers, older };
  }, [data]);

  const [picked, setPicked] = useState<string | null>(null);
  const mod = modules.find((m) => m.key === picked) ?? null;
  const shared = (who: 'customer' | 'rider', list: Account[]): Group => ({ key: who, title: '', who, accounts: list });

  function linkFor(who: Group['who'], a: Account, n: number): string | null {
    if (who === 'business') return `/login/?test=${a.phone}`;
    if (!apps) return null;
    const base = who === 'customer' ? apps.customer : apps.rider;
    // ?tab= keeps this tab's login apart from the other tabs; ?test= logs the number in by itself.
    return `${base}?tab=${a.phone.slice(-5)}${n}&test=${a.phone}`;
  }

  function open(g: Group, list: Account[]) {
    let stopped = false;
    list.forEach((a, i) => {
      const url = linkFor(g.who, a, i + 1);
      if (!url || stopped) return;
      if (!window.open(url, '_blank')) stopped = true;
    });
    setBlocked(stopped);
  }

  function pickModule(m: Group) {
    setPicked(m.key);
    open(m, m.accounts.slice(0, 5)); // the click itself opens its 5 shops
  }

  const row = (g: Group, a: Account, i: number) => (
    <li key={a.phone + (a.business ?? '')} className="flex items-center justify-between gap-2 py-1.5">
      <div className="min-w-0">
        <div className="truncate text-sm font-semibold">{a.business ?? a.name}</div>
        <div className="text-xs text-black/60" dir="ltr">{a.phone}</div>
      </div>
      <button type="button" disabled={!linkFor(g.who, a, i + 1)} className="min-h-9 shrink-0 rounded-lg border border-line px-3 text-sm font-semibold disabled:opacity-40" onClick={() => open(g, [a])}>
        {tx('Open', 'کھولیں')}
      </button>
    </li>
  );

  const box = (g: Group, title: string, note: string) => (
    <section className="rounded-xl border border-line bg-white p-3">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h2 className="font-bold">{title}</h2>
        {g.accounts.length > 1 && (
          <button type="button" className="min-h-9 rounded-lg bg-brand px-3 text-sm font-semibold text-white" onClick={() => open(g, g.accounts.slice(0, 5))}>
            {tx(`Open all ${Math.min(5, g.accounts.length)}`, `سب ${Math.min(5, g.accounts.length)} کھولیں`)}
          </button>
        )}
      </div>
      <p className="mb-1 text-xs text-black/55">{note}</p>
      <ul className="divide-y divide-line">{g.accounts.map((a, i) => row(g, a, i))}</ul>
    </section>
  );

  return (
    <main className="mx-auto max-w-5xl p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">{tx('Test accounts', 'ٹیسٹ اکاؤنٹ')}</h1>
        <LangSwitch />
      </div>
      <ol className="mb-3 list-decimal space-y-0.5 ps-5 text-sm text-black/70">
        <li>{tx('Pick a module at the top: its 5 test shops open, each in its own tab, logged in by itself.', 'اوپر سے ماڈیول چنیں: اس کی 5 ٹیسٹ دکانیں کھل جائیں گی، ہر ایک اپنی ٹیب میں، خود لاگ اِن۔')}</li>
        <li>{tx('Open a customer (the same 5 customers for every module) and place an order in that module.', 'کسٹمر کھولیں (ہر ماڈیول کے لیے وہی 5 کسٹمر) اور اسی ماڈیول میں آرڈر دیں۔')}</li>
        <li>{tx('In the shop tabs, accept or refuse and watch the order move to the next shop; then the riders (the same 5).', 'دکانوں کی ٹیبوں میں قبول یا منع کریں اور دیکھیں آرڈر اگلی دکان کو کیسے جاتا ہے؛ پھر رائیڈر (وہی 5)۔')}</li>
        <li>{tx('To check another module, just pick it at the top.', 'دوسرا ماڈیول جانچنا ہو تو بس اوپر سے اسے چنیں۔')}</li>
      </ol>
      {data && (
        <p className="mb-3 text-sm text-black/60">
          {data.login === 'password'
            ? tx('Login: number + test password (filled by itself).', 'لاگ اِن: نمبر + ٹیسٹ پاس ورڈ (خود بھرتا ہے)۔')
            : tx('Login: number + code (the code is filled by itself).', 'لاگ اِن: نمبر + کوڈ (کوڈ خود بھرتا ہے)۔')}
        </p>
      )}
      {blocked && (
        <p className="mb-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          {tx('The browser stopped the other tabs. Click the blocked-popup sign at the right of the address bar, choose "Always allow", then press the button again.',
            'براؤزر نے باقی ٹیبیں روک دیں۔ ایڈریس بار کے دائیں طرف روکے گئے پاپ اپ کا نشان دبائیں، "Always allow" چنیں، پھر بٹن دوبارہ دبائیں۔')}
        </p>
      )}
      {err && <p className="rounded-lg bg-red-50 p-3 text-red-800">{err}</p>}
      {!data && !err && <p>{tx('Loading...', 'لوڈ ہو رہا ہے...')}</p>}

      {modules.length > 0 && (
        <section className="mb-4 rounded-xl border border-line bg-white p-3">
          <h2 className="mb-2 font-bold">{tx('1. Pick a module', '1. ماڈیول چنیں')}</h2>
          <div className="flex flex-wrap gap-2">
            {modules.map((m) => (
              <button key={m.key} type="button" aria-pressed={picked === m.key} onClick={() => pickModule(m)}
                className={`min-h-10 rounded-full border px-4 text-sm font-semibold ${picked === m.key ? 'border-brand bg-brand text-white' : 'border-line bg-white'}`}>
                {m.title}
              </button>
            ))}
          </div>
        </section>
      )}

      <div className="grid gap-3 md:grid-cols-3">
        {mod
          ? box(mod, tx(`${mod.title}: 5 shops`, `${mod.title}: 5 دکانیں`), tx('Opened when you picked the module. Open one again if you closed it.', 'ماڈیول چنتے ہی کھل گئیں۔ کوئی بند ہو گئی ہو تو یہاں سے دوبارہ کھولیں۔'))
          : data && <section className="rounded-xl border border-dashed border-line p-3 text-sm text-black/55">{tx('Pick a module above to see its 5 shops.', 'اوپر سے ماڈیول چنیں، اس کی 5 دکانیں یہاں آئیں گی۔')}</section>}
        {customers.length > 0 && box(shared('customer', customers), tx('Customers (same 5 for every module)', 'کسٹمر (ہر ماڈیول کے لیے وہی 5)'), tx('Each in its own tab, each with its own orders.', 'ہر ایک اپنی ٹیب میں، اپنے آرڈروں کے ساتھ۔'))}
        {riders.length > 0 && box(shared('rider', riders), tx('Riders (same 5 for every module)', 'رائیڈر (ہر ماڈیول کے لیے وہی 5)'), tx('Turn each one online; allow location when the browser asks.', 'ہر ایک کو آن لائن کریں؛ براؤزر جگہ پوچھے تو اجازت دیں۔'))}
      </div>

      {older.length > 0 && (
        <details className="mt-4 rounded-xl border border-line bg-white p-3">
          <summary className="cursor-pointer font-semibold">{tx(`Older test accounts (${older.length})`, `پرانے ٹیسٹ اکاؤنٹ (${older.length})`)}</summary>
          <ul className="mt-2 divide-y divide-line">
            {older.map((a, i) => row({ key: 'old', title: '', who: a.role === 'customer' ? 'customer' : a.role === 'rider' ? 'rider' : 'business', accounts: [] }, a, 10 + i))}
          </ul>
        </details>
      )}
    </main>
  );
}
