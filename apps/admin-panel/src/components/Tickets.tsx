'use client';
import { useEffect, useState } from 'react';
import { hasPerm } from '@/lib/api';
import { office, pkTime, type Row } from '@/lib/office';
import { btn, btnMain, Field, inputCls, Modal, Panel, Pill } from './ui';

export const CATEGORY_LABEL: Record<string, string> = {
  late: 'Der se pohncha', wrong_item: 'Ghalat cheez', missing_item: 'Cheez kam', damaged: 'Toota / kharab', payment: 'Paisay ka masla', refund: 'Paisay wapas',
  rider: 'Rider ka rawaiya', business: 'Dukaan / karobar', app_problem: 'App ka masla', account: 'Login / account', suggestion: 'Mashwara', other: 'Kuch aur',
};
const PRIORITY: Record<string, { label: string; tone: 'bad' | 'warn' | 'brand' | 'mut' }> = {
  urgent: { label: 'Fori (1 ghanta)', tone: 'bad' }, high: { label: 'Zaroori (4 ghante)', tone: 'warn' }, normal: { label: 'Aam (24 ghante)', tone: 'brand' }, low: { label: 'Kam (3 din)', tone: 'mut' },
};
const STATUS: Record<string, string> = { open: 'Khuli', in_progress: 'Kaam ho raha', waiting: 'Jawab ka intezar', resolved: 'Hal ho gayi', closed: 'Band' };
const PARTY: Record<string, string> = { customer: 'Customer', rider: 'Rider', business: 'Karobar', staff: 'Staff', other: 'Koi aur' };
const CHANNEL: Record<string, string> = { call: 'Phone call', app: 'App', whatsapp: 'WhatsApp', email: 'Email', facebook: 'Facebook', walk_in: 'Daftar aaye', other: 'Kuch aur' };
const FILTERS: [string, string][] = [['open', 'Khuli'], ['late', 'Der ho gayi'], ['mine', 'Meri'], ['resolved', 'Hal'], ['', 'Sab']];

/**
 * Call center / service center: every complaint gets a number, an owner and an answer-by time.
 * Phone numbers stay inside the company: the call button shows the number to the staff member only, and the call is logged.
 */
export function Tickets() {
  const canAct = hasPerm('tickets.act');
  const [filter, setFilter] = useState('open');
  const [q, setQ] = useState('');
  const [d, setD] = useState<Row | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const load = () => office.tickets({ status: filter === 'mine' ? 'open' : filter || undefined, mine: filter === 'mine' ? '1' : undefined, q: q || undefined })
    .then(setD).catch((e) => setErr((e as Error).message));
  useEffect(() => { void load(); }, [filter]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-3xl font-extrabold tracking-tight">Shikayatein (call center)</h1>
        {canAct && <button className={btnMain} onClick={() => setAdding(true)}>+ Nayi shikayat</button>}
      </div>
      {err && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      {d?.counts && (
        <div className="flex flex-wrap gap-2 text-sm">
          <Pill tone="brand">Khuli: {d.counts.open}</Pill><Pill tone="bad">Der: {d.counts.late}</Pill>
          <Pill tone="warn">Kisi ke paas nahi: {d.counts.unassigned}</Pill><Pill tone="ok">Aaj hal: {d.counts.resolved_today}</Pill>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map(([id, l]) => (
          <button key={id} onClick={() => setFilter(id)} className={`h-10 rounded-full border px-4 text-sm font-semibold ${filter === id ? 'border-plum bg-plum text-white' : 'border-line bg-white'}`}>{l}</button>
        ))}
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void load(); }}>
          <input className="h-10 rounded-lg border border-line px-3" placeholder="Shikayat / order number" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Talash" />
          <button className={btn}>Talash</button>
        </form>
      </div>

      <Panel>
        {!d ? <p className="text-black/50">Load ho raha hai…</p> : d.tickets.length === 0 ? <p className="text-black/50">Is list mein koi shikayat nahi.</p> : (
          <div className="divide-y divide-line">
            {d.tickets.map((t: Row) => (
              <button key={t.id} className="block w-full py-3 text-left hover:bg-black/[0.03]" onClick={() => setOpen(t.id)}>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <b>{t.ticket_number}</b> <Pill tone={PRIORITY[t.priority]?.tone ?? 'mut'}>{PRIORITY[t.priority]?.label ?? t.priority}</Pill>
                  <Pill>{STATUS[t.status] ?? t.status}</Pill> {t.late && <Pill tone="bad">waqt guzar gaya</Pill>}
                  <span className="text-black/55">{PARTY[t.party]} · {CHANNEL[t.channel]} · {CATEGORY_LABEL[t.category] ?? t.category}</span>
                </div>
                <div className="mt-1 font-semibold">{t.subject}</div>
                <div className="text-sm text-black/55">
                  {t.order_number ?? t.booking_number ?? 'Order ke baghair'} · {t.person ?? '—'} · jawab {pkTime(t.due_at)} tak · {t.assigned_name ? `${t.assigned_name} ke paas` : 'kisi ke paas nahi'}
                </div>
              </button>
            ))}
          </div>
        )}
      </Panel>

      {adding && <NewTicket onClose={() => setAdding(false)} onDone={(id) => { setAdding(false); void load(); setOpen(id); }} />}
      {open && <TicketView id={open} staff={d?.staff ?? []} onClose={() => { setOpen(null); void load(); }} />}
    </div>
  );
}

function NewTicket({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const [f, setF] = useState({ channel: 'call', party: 'customer', orderNumber: '', callerName: '', callerPhone: '', category: 'other', priority: 'normal', subject: '', description: '', assignToMe: true });
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal title="Nayi shikayat" wide>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label="Kahan se aayi"><select className={inputCls} value={f.channel} onChange={set('channel')} aria-label="Kahan se">{Object.entries(CHANNEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Kis ki taraf se"><select className={inputCls} value={f.party} onChange={set('party')} aria-label="Kis ki taraf se">{Object.entries(PARTY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Order / booking number" hint="Ho to zaroor likhein"><input className={inputCls} value={f.orderNumber} onChange={set('orderNumber')} aria-label="Order number" /></Field>
        <Field label="Qisam"><select className={inputCls} value={f.category} onChange={set('category')} aria-label="Qisam">{Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Call karne wale ka naam"><input className={inputCls} value={f.callerName} onChange={set('callerName')} aria-label="Naam" /></Field>
        <Field label="Us ka number" hint="Sirf company ke andar rehta hai"><input className={inputCls} inputMode="tel" value={f.callerPhone} onChange={set('callerPhone')} aria-label="Number" /></Field>
        <Field label="Kitni zaroori"><select className={inputCls} value={f.priority} onChange={set('priority')} aria-label="Kitni zaroori">{Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Field>
        <Field label="Mukhtasar"><input className={inputCls} value={f.subject} onChange={set('subject')} placeholder="Dawai kam aayi" aria-label="Mukhtasar" /></Field>
        <Field label="Tafseel" className="md:col-span-2"><textarea className="min-h-24 w-full rounded-xl border border-line p-3" value={f.description} onChange={set('description')} aria-label="Tafseel" /></Field>
      </div>
      <label className="mt-3 flex items-center gap-2"><input type="checkbox" checked={f.assignToMe} onChange={(e) => setF({ ...f, assignToMe: e.target.checked })} /> Main khud dekhunga</label>
      {err && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
      <div className="mt-4 flex gap-2">
        <button className={btnMain} disabled={!f.subject || !f.description} onClick={() => office.addTicket({
          ...f, orderNumber: f.orderNumber || undefined, callerName: f.callerName || undefined, callerPhone: f.callerPhone || undefined,
        }).then((t) => onDone(t.id)).catch((e) => setErr((e as Error).message))}>Darj karein</button>
        <button className={btn} onClick={onClose}>Wapas</button>
      </div>
    </Modal>
  );
}

function TicketView({ id, staff, onClose }: { id: string; staff: Row[]; onClose: () => void }) {
  const [t, setT] = useState<Row | null>(null);
  const [note, setNote] = useState('');
  const [toParty, setToParty] = useState(false);
  const [resolution, setResolution] = useState('');
  const [dial, setDial] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => office.ticket(id).then((x) => { setT(x); setResolution(x.resolution ?? ''); }).catch((e) => setErr((e as Error).message));
  useEffect(() => { void load(); }, [id]);
  const run = (p: Promise<unknown>) => { setErr(null); p.then(load).catch((e) => setErr((e as Error).message)); };
  const can = !!t?.canAct;

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={onClose}>
      <aside role="dialog" aria-label="Shikayat" className="h-full w-full max-w-xl overflow-y-auto bg-white p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-2">
          <div><h2 className="text-2xl font-extrabold">{t?.ticket_number ?? 'Shikayat'}</h2>{t && <p className="text-black/60">{t.subject}</p>}</div>
          <button className={btn} onClick={onClose}>Band</button>
        </div>
        {err && <p role="alert" className="mb-3 rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
        {t && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2 text-sm">
              <Pill tone={PRIORITY[t.priority]?.tone ?? 'mut'}>{PRIORITY[t.priority]?.label}</Pill><Pill>{STATUS[t.status]}</Pill>
              {t.late && <Pill tone="bad">waqt guzar gaya</Pill>}<span className="text-black/55">Jawab {pkTime(t.due_at)} tak</span>
            </div>
            <p className="whitespace-pre-wrap rounded-xl bg-black/5 p-3">{t.description}</p>
            <div className="text-sm text-black/70">
              {PARTY[t.party]}: {t.person_name ?? t.caller_name ?? '—'} · {CHANNEL[t.channel]}<br />
              {t.order_number && <>Order: {t.order_number} ({t.order_status}) · </>}{t.booking_number && <>Booking: {t.booking_number} · </>}
              {t.store_name && <>Karobar: {t.store_name} · </>}{t.rider_name && <>Rider: {t.rider_name}</>}
            </div>

            {can && (
              <div className="flex flex-wrap gap-2">
                {(['person', 'customer', 'rider', 'business'] as const).map((w) => (
                  <button key={w} className={btn} onClick={() => office.dial(id, w).then((r) => setDial(r.dial ?? 'Number nahi mila')).catch((e) => setErr((e as Error).message))}>
                    Call: {{ person: 'shikayat wala', customer: 'customer', rider: 'rider', business: 'karobar' }[w]}
                  </button>
                ))}
              </div>
            )}
            {dial && <p className="rounded-xl border-2 border-plum p-3 text-lg">Number: <a className="font-mono underline" href={`tel:${dial}`}>{dial}</a><br /><span className="text-sm text-black/55">Yeh call record mein likhi gayi. Number kisi doosre ko na dein.</span></p>}

            {can && (
              <div className="grid gap-2 md:grid-cols-3">
                <Field label="Halat"><select className={inputCls} value={t.status} onChange={(e) => run(office.editTicket(id, { status: e.target.value, resolution: resolution || undefined }))} aria-label="Halat">
                  {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
                <Field label="Kitni zaroori"><select className={inputCls} value={t.priority} onChange={(e) => run(office.editTicket(id, { priority: e.target.value }))} aria-label="Zaroori">
                  {Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Field>
                <Field label="Kis ke paas"><select className={inputCls} value={t.assigned_to ?? ''} onChange={(e) => run(office.editTicket(id, { assignedTo: e.target.value || null }))} aria-label="Kis ke paas">
                  <option value="">Kisi ke paas nahi</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.full_name ?? s.id}</option>)}</select></Field>
              </div>
            )}
            {can && (
              <Field label="Hal kya kiya (band karne se pehle zaroori)">
                <div className="flex gap-2">
                  <input className={inputCls} value={resolution} onChange={(e) => setResolution(e.target.value)} placeholder="Customer ko 2 goliyan dobara bhej di" aria-label="Hal" />
                  <button className={btnMain} disabled={!resolution} onClick={() => run(office.editTicket(id, { status: 'resolved', resolution }))}>Hal ho gayi</button>
                </div>
              </Field>
            )}

            <div>
              <h3 className="mb-2 font-bold">Kahani</h3>
              <ul className="space-y-2">
                {t.events.map((e: Row) => (
                  <li key={e.id} className={`rounded-xl p-3 text-sm ${e.internal ? 'bg-warnbg' : 'bg-black/5'}`}>
                    <div className="text-black/55">{pkTime(e.created_at)} · {e.by_name ?? (e.by_role ? e.by_role : 'system')} {e.internal ? '· andar ka note' : '· shikayat wale ko dikhta hai'}</div>
                    <div className="whitespace-pre-wrap">{e.body}</div>
                  </li>
                ))}
              </ul>
            </div>
            {can && (
              <div>
                <textarea className="min-h-20 w-full rounded-xl border border-line p-3" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note ya jawab" aria-label="Note" />
                <label className="my-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={toParty} onChange={(e) => setToParty(e.target.checked)} /> Shikayat wale ko app mein dikhayein (jawab)</label>
                <button className={btnMain} disabled={!note.trim()} onClick={() => { run(office.ticketNote(id, note, !toParty)); setNote(''); }}>{toParty ? 'Jawab bhejein' : 'Note likhein'}</button>
              </div>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
