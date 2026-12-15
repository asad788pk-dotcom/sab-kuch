'use client';
import { useEffect, useState } from 'react';
import { hasPerm } from '@/lib/api';
import { office, pkTime, type Row } from '@/lib/office';
import { btn, btnMain, Field, inputCls, Modal, Panel, Pill } from './ui';
import { tx } from '@/lib/lang';

export const CATEGORY_LABEL: Record<string, string> = {
  late: tx('Arrived late', 'دیر سے پہنچا'), wrong_item: tx('Wrong item', 'غلط چیز'), missing_item: tx('Missing item', 'چیز کم'), damaged: tx('Broken / damaged', 'ٹوٹا / خراب'), payment: tx('Payment problem', 'پیسوں کا مسئلہ'), refund: tx('Refund', 'پیسے واپس'),
  rider: tx('Rider behaviour', 'رائیڈر کا رویہ'), business: tx('Shop / business', 'دکان / کاروبار'), app_problem: tx('App problem', 'ایپ کا مسئلہ'), account: tx('Login / account', 'لاگ ان / اکاؤنٹ'), suggestion: tx('Suggestion', 'مشورہ'), other: tx('Other', 'کچھ اور'),
};
const PRIORITY: Record<string, { label: string; tone: 'bad' | 'warn' | 'brand' | 'mut' }> = {
  urgent: { label: tx('Urgent (1 hour)', 'فوری (1 گھنٹہ)'), tone: 'bad' }, high: { label: tx('High (4 hours)', 'ضروری (4 گھنٹے)'), tone: 'warn' }, normal: { label: tx('Normal (24 hours)', 'عام (24 گھنٹے)'), tone: 'brand' }, low: { label: tx('Low (3 days)', 'کم (3 دن)'), tone: 'mut' },
};
const STATUS: Record<string, string> = { open: tx('Open', 'کھلی'), in_progress: tx('In progress', 'کام ہو رہا'), waiting: tx('Waiting for reply', 'جواب کا انتظار'), resolved: tx('Resolved', 'حل ہو گئی'), closed: tx('Closed', 'بند') };
const PARTY: Record<string, string> = { customer: tx('Customer', 'کسٹمر'), rider: tx('Rider', 'رائیڈر'), business: tx('Business', 'کاروبار'), staff: tx('Staff', 'اسٹاف'), other: tx('Someone else', 'کوئی اور') };
const CHANNEL: Record<string, string> = { call: tx('Phone call', 'فون کال'), app: tx('App', 'ایپ'), whatsapp: tx('WhatsApp', 'واٹس ایپ'), email: tx('Email', 'ای میل'), facebook: tx('Facebook', 'فیس بک'), walk_in: tx('Walked in to office', 'دفتر آئے'), other: tx('Other', 'کچھ اور') };
const FILTERS: [string, string][] = [['open', tx('Open', 'کھلی')], ['late', tx('Late', 'دیر ہو گئی')], ['mine', tx('Mine', 'میری')], ['resolved', tx('Resolved', 'حل')], ['', tx('All', 'سب')]];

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
        <h1 className="text-3xl font-extrabold tracking-tight">{tx('Complaints (call center)', 'شکایات (کال سینٹر)')}</h1>
        {canAct && <button className={btnMain} onClick={() => setAdding(true)}>{tx('+ New complaint', '+ نئی شکایت')}</button>}
      </div>
      {err && <p role="alert" className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      {d?.counts && (
        <div className="flex flex-wrap gap-2 text-sm">
          <Pill tone="brand">{tx('Open:', 'کھلی:')} {d.counts.open}</Pill><Pill tone="bad">{tx('Late:', 'دیر:')} {d.counts.late}</Pill>
          <Pill tone="warn">{tx('Unassigned:', 'کسی کے پاس نہیں:')} {d.counts.unassigned}</Pill><Pill tone="ok">{tx('Resolved today:', 'آج حل:')} {d.counts.resolved_today}</Pill>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        {FILTERS.map(([id, l]) => (
          <button key={id} onClick={() => setFilter(id)} className={`h-10 rounded-full border px-4 text-sm font-semibold ${filter === id ? 'border-plum bg-plum text-white' : 'border-line bg-white'}`}>{l}</button>
        ))}
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void load(); }}>
          <input className="h-10 rounded-lg border border-line px-3" placeholder={tx('Complaint / order number', 'شکایت / آرڈر نمبر')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={tx('Search', 'تلاش')} />
          <button className={btn}>{tx('Search', 'تلاش')}</button>
        </form>
      </div>

      <Panel>
        {!d ? <p className="text-black/50">{tx('Loading…', 'لوڈ ہو رہا ہے…')}</p> : d.tickets.length === 0 ? <p className="text-black/50">{tx('No complaints in this list.', 'اس فہرست میں کوئی شکایت نہیں۔')}</p> : (
          <div className="divide-y divide-line">
            {d.tickets.map((t: Row) => (
              <button key={t.id} className="block w-full py-3 text-left hover:bg-black/[0.03]" onClick={() => setOpen(t.id)}>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <b>{t.ticket_number}</b> <Pill tone={PRIORITY[t.priority]?.tone ?? 'mut'}>{PRIORITY[t.priority]?.label ?? t.priority}</Pill>
                  <Pill>{STATUS[t.status] ?? t.status}</Pill> {t.late && <Pill tone="bad">{tx('overdue', 'وقت گزر گیا')}</Pill>}
                  <span className="text-black/55">{PARTY[t.party]} · {CHANNEL[t.channel]} · {CATEGORY_LABEL[t.category] ?? t.category}</span>
                </div>
                <div className="mt-1 font-semibold">{t.subject}</div>
                <div className="text-sm text-black/55">
                  {t.order_number ?? t.booking_number ?? tx('No order', 'آرڈر کے بغیر')} · {t.person ?? '—'} {tx('· reply by', '· جواب')} {pkTime(t.due_at)} {tx('·', 'تک ·')} {t.assigned_name ? tx(`with ${t.assigned_name}`, `${t.assigned_name} کے پاس`) : tx('unassigned', 'کسی کے پاس نہیں')}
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
    <Modal title={tx('New complaint', 'نئی شکایت')} wide>
      <div className="grid gap-3 md:grid-cols-2">
        <Field label={tx('Came from', 'کہاں سے آئی')}><select className={inputCls} value={f.channel} onChange={set('channel')} aria-label={tx('Source', 'کہاں سے')}>{Object.entries(CHANNEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label={tx('From whom', 'کس کی طرف سے')}><select className={inputCls} value={f.party} onChange={set('party')} aria-label={tx('From whom', 'کس کی طرف سے')}>{Object.entries(PARTY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label={tx('Order / booking number', 'آرڈر / بکنگ نمبر')} hint={tx('Enter it if there is one', 'ہو تو ضرور لکھیں')}><input className={inputCls} value={f.orderNumber} onChange={set('orderNumber')} aria-label={tx('Order number', 'آرڈر نمبر')} /></Field>
        <Field label={tx('Type', 'قسم')}><select className={inputCls} value={f.category} onChange={set('category')} aria-label={tx('Type', 'قسم')}>{Object.entries(CATEGORY_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label={tx('Caller\'s name', 'کال کرنے والے کا نام')}><input className={inputCls} value={f.callerName} onChange={set('callerName')} aria-label={tx('Name', 'نام')} /></Field>
        <Field label={tx('Their number', 'اس کا نمبر')} hint={tx('Stays inside the company only', 'صرف کمپنی کے اندر رہتا ہے')}><input className={inputCls} inputMode="tel" value={f.callerPhone} onChange={set('callerPhone')} aria-label={tx('Number', 'نمبر')} /></Field>
        <Field label={tx('Priority', 'کتنی ضروری')}><select className={inputCls} value={f.priority} onChange={set('priority')} aria-label={tx('Priority', 'کتنی ضروری')}>{Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Field>
        <Field label={tx('Summary', 'مختصر')}><input className={inputCls} value={f.subject} onChange={set('subject')} placeholder={tx('Medicine short', 'دوائی کم آئی')} aria-label={tx('Summary', 'مختصر')} /></Field>
        <Field label={tx('Details', 'تفصیل')} className="md:col-span-2"><textarea className="min-h-24 w-full rounded-xl border border-line p-3" value={f.description} onChange={set('description')} aria-label={tx('Details', 'تفصیل')} /></Field>
      </div>
      <label className="mt-3 flex items-center gap-2"><input type="checkbox" checked={f.assignToMe} onChange={(e) => setF({ ...f, assignToMe: e.target.checked })} /> {tx('I\'ll handle it myself', 'میں خود دیکھوں گا')}</label>
      {err && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
      <div className="mt-4 flex gap-2">
        <button className={btnMain} disabled={!f.subject || !f.description} onClick={() => office.addTicket({
          ...f, orderNumber: f.orderNumber || undefined, callerName: f.callerName || undefined, callerPhone: f.callerPhone || undefined,
        }).then((t) => onDone(t.id)).catch((e) => setErr((e as Error).message))}>{tx('Log it', 'درج کریں')}</button>
        <button className={btn} onClick={onClose}>{tx('Back', 'واپس')}</button>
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
      <aside role="dialog" aria-label={tx('Complaint', 'شکایت')} className="h-full w-full max-w-xl overflow-y-auto bg-white p-5" onClick={(e) => e.stopPropagation()}>
        <div className="mb-3 flex items-start justify-between gap-2">
          <div><h2 className="text-2xl font-extrabold">{t?.ticket_number ?? tx('Complaint', 'شکایت')}</h2>{t && <p className="text-black/60">{t.subject}</p>}</div>
          <button className={btn} onClick={onClose}>{tx('Closed', 'بند')}</button>
        </div>
        {err && <p role="alert" className="mb-3 rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
        {t && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2 text-sm">
              <Pill tone={PRIORITY[t.priority]?.tone ?? 'mut'}>{PRIORITY[t.priority]?.label}</Pill><Pill>{STATUS[t.status]}</Pill>
              {t.late && <Pill tone="bad">{tx('overdue', 'وقت گزر گیا')}</Pill>}<span className="text-black/55">{tx('Reply by', 'جواب')} {pkTime(t.due_at)} {tx('', 'تک')}</span>
            </div>
            <p className="whitespace-pre-wrap rounded-xl bg-black/5 p-3">{t.description}</p>
            <div className="text-sm text-black/70">
              {PARTY[t.party]}: {t.person_name ?? t.caller_name ?? '—'} · {CHANNEL[t.channel]}<br />
              {t.order_number && <>{tx('Order:', 'آرڈر:')} {t.order_number} ({t.order_status}) · </>}{t.booking_number && <>{tx('Booking:', 'بکنگ:')} {t.booking_number} · </>}
              {t.store_name && <>{tx('Business:', 'کاروبار:')} {t.store_name} · </>}{t.rider_name && <>{tx('Rider:', 'رائیڈر:')} {t.rider_name}</>}
            </div>

            {can && (
              <div className="flex flex-wrap gap-2">
                {(['person', 'customer', 'rider', 'business'] as const).map((w) => (
                  <button key={w} className={btn} onClick={() => office.dial(id, w).then((r) => setDial(r.dial ?? tx('Number not found', 'نمبر نہیں ملا'))).catch((e) => setErr((e as Error).message))}>
                    {tx('Call:', 'کال:')} {{ person: tx('complainant', 'شکایت والا'), customer: tx('customer', 'کسٹمر'), rider: tx('rider', 'رائیڈر'), business: tx('business', 'کاروبار') }[w]}
                  </button>
                ))}
              </div>
            )}
            {dial && <p className="rounded-xl border-2 border-plum p-3 text-lg">{tx('Number:', 'نمبر:')} <a className="font-mono underline" href={`tel:${dial}`}>{dial}</a><br /><span className="text-sm text-black/55">{tx('This call was logged. Don\'t give the number to anyone else.', 'یہ کال ریکارڈ میں لکھی گئی۔ نمبر کسی دوسرے کو نہ دیں۔')}</span></p>}

            {can && (
              <div className="grid gap-2 md:grid-cols-3">
                <Field label={tx('Status', 'حالت')}><select className={inputCls} value={t.status} onChange={(e) => run(office.editTicket(id, { status: e.target.value, resolution: resolution || undefined }))} aria-label={tx('Status', 'حالت')}>
                  {Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
                <Field label={tx('Priority', 'کتنی ضروری')}><select className={inputCls} value={t.priority} onChange={(e) => run(office.editTicket(id, { priority: e.target.value }))} aria-label={tx('Priority', 'ضروری')}>
                  {Object.entries(PRIORITY).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></Field>
                <Field label={tx('Assigned to', 'کس کے پاس')}><select className={inputCls} value={t.assigned_to ?? ''} onChange={(e) => run(office.editTicket(id, { assignedTo: e.target.value || null }))} aria-label={tx('Assigned to', 'کس کے پاس')}>
                  <option value="">{tx('Unassigned', 'کسی کے پاس نہیں')}</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.full_name ?? s.id}</option>)}</select></Field>
              </div>
            )}
            {can && (
              <Field label={tx('How it was resolved (required before closing)', 'حل کیا کیا (بند کرنے سے پہلے ضروری)')}>
                <div className="flex gap-2">
                  <input className={inputCls} value={resolution} onChange={(e) => setResolution(e.target.value)} placeholder={tx('Sent the customer 2 tablets again', 'کسٹمر کو 2 گولیاں دوبارہ بھیج دیں')} aria-label={tx('Resolved', 'حل')} />
                  <button className={btnMain} disabled={!resolution} onClick={() => run(office.editTicket(id, { status: 'resolved', resolution }))}>{tx('Resolved', 'حل ہو گئی')}</button>
                </div>
              </Field>
            )}

            <div>
              <h3 className="mb-2 font-bold">{tx('History', 'کہانی')}</h3>
              <ul className="space-y-2">
                {t.events.map((e: Row) => (
                  <li key={e.id} className={`rounded-xl p-3 text-sm ${e.internal ? 'bg-warnbg' : 'bg-black/5'}`}>
                    <div className="text-black/55">{pkTime(e.created_at)} · {e.by_name ?? (e.by_role ? e.by_role : 'system')} {e.internal ? tx('· internal note', '· اندر کا نوٹ') : tx('· visible to complainant', '· شکایت والے کو دکھتا ہے')}</div>
                    <div className="whitespace-pre-wrap">{e.body}</div>
                  </li>
                ))}
              </ul>
            </div>
            {can && (
              <div>
                <textarea className="min-h-20 w-full rounded-xl border border-line p-3" value={note} onChange={(e) => setNote(e.target.value)} placeholder={tx('Note or reply', 'نوٹ یا جواب')} aria-label={tx('Note', 'نوٹ')} />
                <label className="my-2 flex items-center gap-2 text-sm"><input type="checkbox" checked={toParty} onChange={(e) => setToParty(e.target.checked)} /> {tx('Show to the complainant in the app (reply)', 'شکایت والے کو ایپ میں دکھائیں (جواب)')}</label>
                <button className={btnMain} disabled={!note.trim()} onClick={() => { run(office.ticketNote(id, note, !toParty)); setNote(''); }}>{toParty ? tx('Send reply', 'جواب بھیجیں') : tx('Add note', 'نوٹ لکھیں')}</button>
              </div>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
