'use client';
import { useEffect, useState } from 'react';
import { hasPerm } from '@/lib/api';
import { adminApi, rupees, type PersonRow } from '@/lib/admin';
import { daysAgo, downloadSheet, office, pkTime, today, type Row } from '@/lib/office';
import { btn, Panel, Pill, Table, td, Toggle } from './ui';
import { tx } from '@/lib/lang';

const SHEETS: [string, string, string][] = [
  ['riders', tx('All riders', 'سب رائیڈرز'), tx('Name, vehicle, deliveries, earnings, cash', 'نام، گاڑی، ڈیلیوریز، کمائی، کیش')],
  ['businesses', tx('All businesses / pharmacies', 'سب کاروبار / فارمیسیاں'), tx('Type, license, orders, commission, balance', 'قسم، لائسنس، آرڈرز، کمیشن، بیلنس')],
  ['customers', tx('All customers', 'سب کسٹمرز'), tx('Name, orders, spending', 'نام، آرڈرز، خرچہ')],
  ['staff', tx('All staff', 'سب اسٹاف'), tx('Role, last login', 'رول، آخری لاگ ان')],
  ['orders', tx('All orders', 'سب آرڈرز'), tx('Each order: business, rider, bill, commission', 'ہر آرڈر: کاروبار، رائیڈر، بل، کمیشن')],
  ['bookings', tx('Service bookings', 'سروس بکنگز'), tx('Each job: provider, bill, commission', 'ہر کام: فراہم کنندہ، بل، کمیشن')],
  ['tickets', tx('Complaints', 'شکایات'), tx('Each complaint: status, assigned to, when resolved', 'ہر شکایت: حالت، کس کے پاس، کب حل ہوئی')],
  ['commission', tx('Commission income', 'کمیشن کی آمدنی'), tx('Commission per business', 'ہر کاروبار کا کمیشن')],
];

/** One click: a sheet for everyone of a kind, or one person's whole file. */
export function Sheets() {
  const [p, setP] = useState({ from: daysAgo(29), to: today() });
  const [q, setQ] = useState('');
  const [people, setPeople] = useState<PersonRow[] | null>(null);
  const [file, setFile] = useState<Row | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const dl = (path: string, name: string) => { setErr(null); downloadSheet(path, name).catch((e) => setErr((e as Error).message)); };

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-extrabold tracking-tight">{tx('Sheets (Excel)', 'شیٹس (ایکسل)')}</h1>
      {err && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      {hasPerm('export.run') && (
        <Panel title={tx('One-click sheets', 'ایک کلک میں شیٹ')}
          right={<span className="flex flex-wrap items-center gap-2">
            <input type="date" className="h-10 rounded-lg border border-line px-2" value={p.from} onChange={(e) => setP({ ...p, from: e.target.value })} aria-label={tx('From', 'کب سے')} />
            <input type="date" className="h-10 rounded-lg border border-line px-2" value={p.to} onChange={(e) => setP({ ...p, to: e.target.value })} aria-label={tx('To', 'کب تک')} />
          </span>}>
          <div className="grid gap-2 md:grid-cols-2">
            {SHEETS.map(([k, label, hint]) => (
              <button key={k} className="rounded-xl border border-line p-3 text-left hover:bg-black/[0.03]" onClick={() => dl(office.exportPath(k, p), k)}>
                <div className="font-bold">{label}</div><div className="text-sm text-black/55">{hint}</div>
              </button>
            ))}
          </div>
          <p className="mt-2 text-sm text-black/50">{tx('Every sheet download is written to the audit log. Phone numbers are hidden in call center sheets.', 'ہر شیٹ نکالنا آڈٹ لاگ میں لکھا جاتا ہے۔ کال سینٹر کی شیٹ میں فون نمبر چھپے ہوتے ہیں۔')}</p>
        </Panel>
      )}

      <Panel title={tx('One person\'s full file', 'کسی ایک شخص کی پوری فائل')}>
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); adminApi.people(q || undefined).then(setPeople).catch((x) => setErr((x as Error).message)); }}>
          <input className="h-11 min-w-[240px] rounded-xl border border-line px-3" placeholder={tx('Name or mobile', 'نام یا موبائل')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={tx('Name or mobile', 'نام یا موبائل')} />
          <button className={btn}>{tx('Search', 'تلاش')}</button>
        </form>
        {people && (
          <div className="mt-3">
            <Table head={[tx('Name', 'نام'), tx('Mobile', 'موبائل'), tx('Type', 'قسم'), '']}>
              {people.slice(0, 30).map((x) => (
                <tr key={x.id}>
                  <td className={td}>{x.full_name ?? '—'}</td><td className={td}>{x.phone}</td><td className={td}>{x.role}</td>
                  <td className={`${td} whitespace-nowrap text-sm`}>
                    <button className="underline" onClick={() => office.personFile(x.id).then(setFile).catch((e) => setErr((e as Error).message))}>{tx('View file', 'فائل دیکھیں')}</button>
                    {hasPerm('export.run') && <> · <button className="underline" onClick={() => dl(office.personFilePath(x.id), 'person')}>{tx('Sheet', 'شیٹ')}</button></>}
                  </td>
                </tr>
              ))}
            </Table>
          </div>
        )}
        {file && <PersonFile f={file} />}
      </Panel>

      {hasPerm('integrations.manage') && <Integrations onErr={setErr} />}
    </div>
  );
}

function PersonFile({ f }: { f: Row }) {
  const list = (title: string, rows: Row[] | undefined, cols: [string, string][]) => rows && rows.length > 0 && (
    <>
      <h3 className="mt-4 mb-1 font-bold">{title} ({rows.length})</h3>
      <Table head={cols.map(([, l]) => l)}>
        {rows.slice(0, 50).map((r, i) => <tr key={i}>{cols.map(([k]) => <td key={k} className={`${td} text-sm`}>{/(_at|^created)$/.test(k) ? pkTime(r[k]) : typeof r[k] === 'number' && /(total|amount|earning|cash|balance|commission)/.test(k) ? rupees(r[k]) : String(r[k] ?? '—')}</td>)}</tr>)}
      </Table>
    </>
  );
  return (
    <div className="mt-4 rounded-xl border border-line p-4">
      <h2 className="text-xl font-bold">{f.person.full_name ?? '—'} <Pill>{f.person.role}</Pill></h2>
      <p className="text-sm text-black/60">{f.person.phone} · {f.person.city ?? ''} {tx('· created', '· بنا')} {pkTime(f.person.created_at)} {tx('· last login', '· آخری لاگ ان')} {pkTime(f.person.last_login_at)}</p>
      {list(tx('Orders', 'آرڈرز'), f.orders, [['order_number', tx('Order', 'آرڈر')], ['status', tx('Status', 'حالت')], ['business', tx('Business', 'کاروبار')], ['total', tx('Bill', 'بل')], ['created_at', tx('When', 'کب')]])}
      {list(tx('Bookings', 'بکنگز'), f.bookings, [['booking_number', tx('Booking', 'بکنگ')], ['status', tx('Status', 'حالت')], ['provider', tx('Provider', 'فراہم کنندہ')], ['amount', tx('Bill', 'بل')], ['created_at', tx('When', 'کب')]])}
      {list(tx('Deliveries', 'ڈیلیوریز'), f.deliveries, [['order_number', tx('Order', 'آرڈر')], ['pickup_from', tx('From', 'کہاں سے')], ['picked_up_at', tx('Picked up', 'اٹھایا')], ['delivered_at', tx('Delivered', 'پہنچایا')], ['earning', tx('Earnings', 'کمائی')], ['cash', tx('Cash', 'کیش')]])}
      {list(tx('Business', 'کاروبار'), f.businesses, [['store_name', tx('Name', 'نام')], ['business_type', tx('Type', 'قسم')], ['delivered_orders', tx('Orders', 'آرڈرز')], ['commission_total', tx('Commission', 'کمیشن')], ['balance_now', tx('Balance', 'بیلنس')]])}
      {list(tx('Complaints', 'شکایات'), f.complaints, [['ticket_number', tx('Number', 'نمبر')], ['status', tx('Status', 'حالت')], ['subject', tx('Message', 'بات')], ['created_at', tx('When', 'کب')]])}
    </div>
  );
}

const SERVICE: Record<string, string> = { email: tx('Email', 'ای میل'), facebook: tx('Facebook page', 'فیس بک پیج'), whatsapp: tx('WhatsApp Business', 'واٹس ایپ بزنس'), sms: 'SMS' };
const EVENT: Record<string, string> = {
  'ticket.created': tx('New complaint', 'نئی شکایت'), 'ticket.resolved': tx('Complaint resolved', 'شکایت حل'), 'order.delivered': tx('Order delivered', 'آرڈر پہنچا'), 'payout.paid': tx('Payout made', 'ادائیگی ہو گئی'),
  'business_type.launched': tx('New type launched', 'نئی قسم شروع'), 'promotion.posted': tx('Promotion post', 'پروموشن پوسٹ'),
};

/**
 * Doors for email / Facebook / WhatsApp / SMS. All closed until switched on here; passwords and tokens never go here
 * (they go in the server's .env). While a door is on, events wait in a queue for the sender to be connected.
 */
function Integrations({ onErr }: { onErr: (m: string) => void }) {
  const [d, setD] = useState<{ integrations: Row[]; events: string[]; recent: Row[] } | null>(null);
  const load = () => office.integrations().then(setD).catch((e) => onErr((e as Error).message));
  useEffect(() => { void load(); }, []);
  const set = (key: string, b: { enabled?: boolean; events?: string[] }) => office.setIntegration(key, b).then(load).catch((e) => onErr((e as Error).message));
  return (
    <Panel title={tx('Email, Facebook, WhatsApp (for later)', 'ای میل، فیس بک، واٹس ایپ (آئندہ کے لیے)')}>
      <p className="mb-3 text-sm text-black/60">{tx('All are off. When on, the system queues these updates; real sending starts once that service\'s account is connected.', 'سب بند ہیں۔ آن کرنے پر سسٹم یہ خبریں قطار میں رکھتا ہے؛ اصل بھیجنا تب شروع ہو گا جب اس سروس کا اکاؤنٹ جوڑا جائے۔')}</p>
      {!d ? <p className="text-black/50">{tx('Loading…', 'لوڈ ہو رہا ہے…')}</p> : (
        <div className="space-y-3">
          {d.integrations.map((i) => (
            <div key={i.key} className="rounded-xl border border-line p-3">
              <div className="flex items-center justify-between gap-2">
                <div><b>{SERVICE[i.key] ?? i.key}</b> <span className="text-sm text-black/55">{tx('· queued', '· قطار میں')} {i.pending} {tx('· total', '· کل')} {i.total}</span></div>
                <Toggle on={i.enabled} label={tx(`${i.key} on/off`, `${i.key} آن/آف`)} onChange={(v) => { void set(i.key, { enabled: v }); }} />
              </div>
              <div className="mt-2 flex flex-wrap gap-3 text-sm">
                {d.events.map((ev) => (
                  <label key={ev} className="flex items-center gap-1">
                    <input type="checkbox" checked={(i.events ?? []).includes(ev)}
                      onChange={(e) => { void set(i.key, { events: e.target.checked ? [...(i.events ?? []), ev] : (i.events ?? []).filter((x: string) => x !== ev) }); }} />
                    {EVENT[ev] ?? ev}
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}
