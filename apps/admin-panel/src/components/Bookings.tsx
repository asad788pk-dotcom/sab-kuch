'use client';
import { useEffect, useState } from 'react';
import { rupees } from '@/lib/admin';
import { BOOKING_STATUS, platformApi, SLOT_LABEL, type BookingRow } from '@/lib/platform';
import { BillLink, ChatView } from './ChatView';
import { btn, Field, inputCls, Modal, Panel, Pill, Table, td } from './ui';
import { tx } from '@/lib/lang';

const TONE: Record<string, 'ok' | 'warn' | 'bad' | 'brand' | 'mut'> = {
  requested: 'warn', accepted: 'brand', on_the_way: 'brand', started: 'brand', completed: 'ok', cancelled: 'bad', expired: 'mut',
};

/** Service bookings (plumber, electrician ...): who asked, who took it, and the office can cancel one. */
export function Bookings({ canAct }: { canAct: boolean }) {
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<BookingRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [cancel, setCancel] = useState<BookingRow | null>(null);
  const [reason, setReason] = useState('');
  const [view, setView] = useState<string | null>(null);

  const load = () => platformApi.bookings(status || undefined, q.trim() || undefined).then(setRows).catch((e) => setErr((e as Error).message));
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [status, q]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-extrabold tracking-tight">{tx('Service bookings', 'سروس بکنگز')}</h1>
      <div className="flex flex-wrap gap-2">
        <select className={`${inputCls} max-w-xs`} value={status} onChange={(e) => setStatus(e.target.value)} aria-label={tx('Status', 'اسٹیٹس')}>
          <option value="">{tx('All', 'سب')}</option>
          {Object.entries(BOOKING_STATUS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <input className={`${inputCls} max-w-sm`} placeholder={tx('Booking number, mobile or provider', 'بکنگ نمبر، موبائل یا فراہم کنندہ')} value={q} onChange={(e) => setQ(e.target.value)} />
        <button className={btn} onClick={load}>{tx('Refresh', 'تازہ کریں')}</button>
      </div>
      {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      <Panel>
        <Table head={[tx('Booking', 'بکنگ'), tx('Job', 'کام'), tx('Customer', 'کسٹمر'), tx('Provider', 'فراہم کنندہ'), tx('Time', 'وقت'), tx('Amount', 'رقم'), tx('Status', 'اسٹیٹس'), '']}>
          {(rows ?? []).map((b) => (
            <tr key={b.id}>
              <td className={td}><div className="font-semibold">{b.booking_number}</div><div className="text-sm text-black/55">{new Date(b.created_at).toLocaleString('en-PK')}</div></td>
              <td className={td}>{b.category ?? b.type_name}<div className="max-w-[28ch] truncate text-sm text-black/55">{b.description}</div></td>
              <td className={td}>{b.customer_name ?? '—'}<div className="text-sm text-black/55">{b.customer_phone}</div></td>
              <td className={td}>{b.provider_name ?? <span className="text-black/45">{tx('none yet', 'ابھی کوئی نہیں')}</span>}<div className="text-sm text-black/55">{b.provider_phone}</div></td>
              <td className={td}>{b.preferred_date}<div className="text-sm text-black/55">{SLOT_LABEL[b.time_slot] ?? b.time_slot}</div></td>
              <td className={td}>{b.final_amount != null ? rupees(b.final_amount) : tx(`visit ${rupees(b.visit_fee)}`, `وزٹ ${rupees(b.visit_fee)}`)}
                {b.commission_amount != null && <div className="text-sm text-black/55">{tx('commission', 'کمیشن')} {rupees(b.commission_amount)}</div>}</td>
              <td className={td}><Pill tone={TONE[b.status] ?? 'mut'}>{BOOKING_STATUS[b.status] ?? b.status}</Pill></td>
              <td className={td}>
                <button className="mr-1 rounded-lg border border-line px-2 py-1 text-sm font-semibold" onClick={() => setView(view === b.id ? null : b.id)}>{tx('Photos / bill', 'تصویر / بل')}</button>
                {canAct && ['requested', 'accepted', 'on_the_way', 'started'].includes(b.status) &&
                  <button className="rounded-lg border border-red-200 px-2 py-1 text-sm font-semibold text-red-700" onClick={() => { setReason(''); setCancel(b); }}>{tx('Cancel', 'منسوخ')}</button>}
              </td>
            </tr>
          ))}
        </Table>
        {rows?.length === 0 && <p className="p-3 text-black/50">{tx('No bookings.', 'کوئی بکنگ نہیں۔')}</p>}
      </Panel>
      {view && (
        <Panel>
          <div className="flex flex-wrap items-center gap-2 p-3">
            <b>{rows?.find((x) => x.id === view)?.booking_number}</b>
            <BillLink kind="booking" id={view} />
            <button className="h-10 rounded-xl border border-line px-4" onClick={() => setView(null)}>{tx('Closed', 'بند')}</button>
          </div>
          <div className="px-3 pb-3"><ChatView key={view} topic="booking" id={view} /></div>
        </Panel>
      )}
      {cancel && (
        <Modal title={tx(`Cancel ${cancel.booking_number}?`, `${cancel.booking_number} منسوخ کریں؟`)}>
          <p className="text-black/65">{tx('Both the customer and the provider will be told.', 'کسٹمر اور فراہم کنندہ دونوں کو خبر ہو جائے گی۔')}</p>
          <Field label={tx('Reason', 'وجہ')} className="mt-3"><input className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <div className="mt-4 flex justify-end gap-2">
            <button className={btn} onClick={() => setCancel(null)}>{tx('Back', 'واپس')}</button>
            <button className="h-11 rounded-xl bg-red-600 px-4 font-bold text-white disabled:opacity-40" disabled={reason.trim().length < 3}
              onClick={async () => { try { await platformApi.cancelBooking(cancel.id, reason.trim()); setCancel(null); await load(); } catch (e) { setErr((e as Error).message); setCancel(null); } }}>
              {tx('Yes, cancel', 'ہاں، منسوخ کریں')}
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
