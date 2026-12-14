'use client';
import { useEffect, useState } from 'react';
import { hasPerm } from '@/lib/api';
import { adminApi, rupees, type PersonRow } from '@/lib/admin';
import { daysAgo, downloadSheet, office, pkTime, today, type Row } from '@/lib/office';
import { btn, Panel, Pill, Table, td, Toggle } from './ui';

const SHEETS: [string, string, string][] = [
  ['riders', 'Sab riders', 'Naam, gaari, deliveries, kamai, cash'],
  ['businesses', 'Sab karobar / pharmacies', 'Qisam, license, orders, commission, balance'],
  ['customers', 'Sab customers', 'Naam, orders, kharcha'],
  ['staff', 'Sab staff', 'Role, aakhri login'],
  ['orders', 'Sab orders', 'Har order: karobar, rider, bill, commission'],
  ['bookings', 'Service bookings', 'Har kaam: provider, bill, commission'],
  ['tickets', 'Shikayatein', 'Har shikayat: halat, kis ke paas, kab hal hui'],
  ['commission', 'Commission ki aamdani', 'Har karobar ka commission'],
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
      <h1 className="text-3xl font-extrabold tracking-tight">Sheets (Excel)</h1>
      {err && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      {hasPerm('export.run') && (
        <Panel title="Aik click mein sheet"
          right={<span className="flex flex-wrap items-center gap-2">
            <input type="date" className="h-10 rounded-lg border border-line px-2" value={p.from} onChange={(e) => setP({ ...p, from: e.target.value })} aria-label="Kab se" />
            <input type="date" className="h-10 rounded-lg border border-line px-2" value={p.to} onChange={(e) => setP({ ...p, to: e.target.value })} aria-label="Kab tak" />
          </span>}>
          <div className="grid gap-2 md:grid-cols-2">
            {SHEETS.map(([k, label, hint]) => (
              <button key={k} className="rounded-xl border border-line p-3 text-left hover:bg-black/[0.03]" onClick={() => dl(office.exportPath(k, p), k)}>
                <div className="font-bold">{label}</div><div className="text-sm text-black/55">{hint}</div>
              </button>
            ))}
          </div>
          <p className="mt-2 text-sm text-black/50">Har sheet nikalna audit log mein likha jata hai. Call center ki sheet mein phone number chhupe hote hain.</p>
        </Panel>
      )}

      <Panel title="Kisi aik shakhs ki poori file">
        <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); adminApi.people(q || undefined).then(setPeople).catch((x) => setErr((x as Error).message)); }}>
          <input className="h-11 min-w-[240px] rounded-xl border border-line px-3" placeholder="Naam ya mobile" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Naam ya mobile" />
          <button className={btn}>Talash</button>
        </form>
        {people && (
          <div className="mt-3">
            <Table head={['Naam', 'Mobile', 'Qisam', '']}>
              {people.slice(0, 30).map((x) => (
                <tr key={x.id}>
                  <td className={td}>{x.full_name ?? '—'}</td><td className={td}>{x.phone}</td><td className={td}>{x.role}</td>
                  <td className={`${td} whitespace-nowrap text-sm`}>
                    <button className="underline" onClick={() => office.personFile(x.id).then(setFile).catch((e) => setErr((e as Error).message))}>File dekhein</button>
                    {hasPerm('export.run') && <> · <button className="underline" onClick={() => dl(office.personFilePath(x.id), 'person')}>Sheet</button></>}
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
      <p className="text-sm text-black/60">{f.person.phone} · {f.person.city ?? ''} · bana {pkTime(f.person.created_at)} · aakhri login {pkTime(f.person.last_login_at)}</p>
      {list('Orders', f.orders, [['order_number', 'Order'], ['status', 'Halat'], ['business', 'Karobar'], ['total', 'Bill'], ['created_at', 'Kab']])}
      {list('Bookings', f.bookings, [['booking_number', 'Booking'], ['status', 'Halat'], ['provider', 'Provider'], ['amount', 'Bill'], ['created_at', 'Kab']])}
      {list('Deliveries', f.deliveries, [['order_number', 'Order'], ['pickup_from', 'Kahan se'], ['picked_up_at', 'Uthaya'], ['delivered_at', 'Pohnchaya'], ['earning', 'Kamai'], ['cash', 'Cash']])}
      {list('Karobar', f.businesses, [['store_name', 'Naam'], ['business_type', 'Qisam'], ['delivered_orders', 'Orders'], ['commission_total', 'Commission'], ['balance_now', 'Balance']])}
      {list('Shikayatein', f.complaints, [['ticket_number', 'Number'], ['status', 'Halat'], ['subject', 'Baat'], ['created_at', 'Kab']])}
    </div>
  );
}

const SERVICE: Record<string, string> = { email: 'Email', facebook: 'Facebook page', whatsapp: 'WhatsApp Business', sms: 'SMS' };
const EVENT: Record<string, string> = {
  'ticket.created': 'Nayi shikayat', 'ticket.resolved': 'Shikayat hal', 'order.delivered': 'Order pohncha', 'payout.paid': 'Payout ho gaya',
  'business_type.launched': 'Nayi qisam shuru', 'promotion.posted': 'Promotion post',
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
    <Panel title="Email, Facebook, WhatsApp (aainda ke liye)">
      <p className="mb-3 text-sm text-black/60">Sab band hain. On karne par system yeh khabrein qatar mein rakhta hai; asal bhejna tab shuru hoga jab us service ka account jora jaye.</p>
      {!d ? <p className="text-black/50">Load ho raha hai…</p> : (
        <div className="space-y-3">
          {d.integrations.map((i) => (
            <div key={i.key} className="rounded-xl border border-line p-3">
              <div className="flex items-center justify-between gap-2">
                <div><b>{SERVICE[i.key] ?? i.key}</b> <span className="text-sm text-black/55">· qatar mein {i.pending} · kul {i.total}</span></div>
                <Toggle on={i.enabled} label={`${i.key} on/off`} onChange={(v) => { void set(i.key, { enabled: v }); }} />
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
