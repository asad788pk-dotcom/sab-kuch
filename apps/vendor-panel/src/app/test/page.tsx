'use client';
import { useEffect, useMemo, useState } from 'react';
import { tx } from '@/lib/lang';
import { LangSwitch } from '@/components/Lang';

const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/v1';

type Account = { phone: string; name: string; role: string; business: string | null; type: string | null; typeSlug: string | null; kind: string | null; categories: string | null };
type Group = { key: string; title: string; who: 'customer' | 'rider' | 'business'; accounts: Account[] };

/**
 * Test servers only (home test and internet test): every test account in one list, grouped as customers, riders,
 * pharmacies, each kind of shop and each kind of service. "Open" logs that account in by itself in a new tab, so
 * five pharmacies (or five riders, or five customers) can work side by side in one browser, each in its own tab.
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

  const groups = useMemo<Group[]>(() => {
    if (!data) return [];
    const out: Group[] = [];
    const add = (key: string, title: string, who: Group['who'], a: Account) => {
      let g = out.find((x) => x.key === key);
      if (!g) out.push((g = { key, title, who, accounts: [] }));
      if (!g.accounts.some((x) => x.phone === a.phone)) g.accounts.push(a);
    };
    for (const a of data.accounts) {
      if (a.role === 'customer') add('customer', tx('Customers', 'کسٹمر'), 'customer', a);
      else if (a.role === 'rider') add('rider', tx('Riders', 'رائیڈر'), 'rider', a);
      else if (a.business) {
        const t = a.kind === 'service' && a.categories ? a.categories : a.type ?? tx('Business', 'کاروبار');
        add('b:' + t, t, 'business', a);
      }
    }
    const order = (g: Group) => (g.who === 'customer' ? 0 : g.who === 'rider' ? 1 : g.key === 'b:Pharmacy' ? 2 : 3);
    return out.sort((x, y) => order(x) - order(y) || x.title.localeCompare(y.title));
  }, [data]);

  function linkFor(g: Group, a: Account, n: number): string | null {
    if (g.who === 'business') return `/login/?test=${a.phone}`;
    if (!apps) return null;
    const base = g.who === 'customer' ? apps.customer : apps.rider;
    // ?tab= keeps this tab's login apart from the other tabs; ?test= logs the number in by itself.
    return `${base}?tab=${a.phone.slice(-5)}${n}&test=${a.phone}`;
  }

  function open(g: Group, list: Account[]) {
    let stopped = false;
    list.forEach((a, i) => {
      const url = linkFor(g, a, i + 1);
      if (!url || stopped) return;
      if (!window.open(url, '_blank')) stopped = true;
    });
    setBlocked(stopped);
  }

  const fives = (g: Group) => g.accounts.filter((a) => /^0300000\d{3}[1-5]$/.test(a.phone)).slice(0, 5);

  return (
    <main className="mx-auto max-w-5xl p-4">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">{tx('Test accounts', 'ٹیسٹ اکاؤنٹ')}</h1>
        <LangSwitch />
      </div>
      <p className="mb-2 text-sm text-black/70">
        {tx('Each "Open" logs that account in by itself in a new tab. Every tab keeps its own login, so you can work as 5 pharmacies, 5 riders and 5 customers side by side.',
          'ہر "کھولیں" اُس اکاؤنٹ کو نئی ٹیب میں خود لاگ اِن کر دیتا ہے۔ ہر ٹیب کا اپنا لاگ اِن رہتا ہے، اس لیے 5 فارمیسی، 5 رائیڈر اور 5 کسٹمر ساتھ ساتھ چلا سکتے ہیں۔')}
      </p>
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
      <div className="grid gap-3 md:grid-cols-2">
        {groups.map((g) => {
          const five = fives(g);
          return (
            <section key={g.key} className="rounded-xl border border-line bg-white p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h2 className="font-bold">{g.title} <span className="text-sm font-normal text-black/50">({g.accounts.length})</span></h2>
                {five.length > 1 && (
                  <button type="button" className="min-h-9 rounded-lg bg-brand px-3 text-sm font-semibold text-white" onClick={() => open(g, five)}>
                    {tx(`Open all ${five.length}`, `سب ${five.length} کھولیں`)}
                  </button>
                )}
              </div>
              <ul className="divide-y divide-line">
                {g.accounts.map((a, i) => {
                  const url = linkFor(g, a, i + 1);
                  return (
                    <li key={a.phone + (a.business ?? '')} className="flex items-center justify-between gap-2 py-1.5">
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold">{a.business ?? a.name}</div>
                        <div className="text-xs text-black/60" dir="ltr">{a.phone}</div>
                      </div>
                      <button type="button" disabled={!url} className="min-h-9 shrink-0 rounded-lg border border-line px-3 text-sm font-semibold disabled:opacity-40" onClick={() => open(g, [a])}>
                        {tx('Open', 'کھولیں')}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          );
        })}
      </div>
    </main>
  );
}
