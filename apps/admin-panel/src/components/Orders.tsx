'use client';
import { useEffect, useMemo, useState } from 'react';
import { adminApi, rupees, STATUS_LABEL, type Escalation, type OrderRow } from '@/lib/admin';
import { hasPerm } from '@/lib/api';
import { Panel, Pill, Table, td } from './ui';
import { OrderDesk } from './OrderDesk';
import { tx } from '@/lib/lang';

const FILTERS = ['', 'placed', 'accepted', 'ready_for_pickup', 'rider_assigned', 'picked_up', 'delivered', 'cancelled'];
const tone = (s: string) => (s === 'delivered' ? 'ok' : ['cancelled', 'rejected', 'returned'].includes(s) ? 'bad' : 'brand') as 'ok' | 'bad' | 'brand';
const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-PK', { hour: 'numeric', minute: '2-digit' }) : '');

export function Orders({ city }: { city: number }) {
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<OrderRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<OrderRow | null>(null);
  const [tick, setTick] = useState(0);
  const [esc, setEsc] = useState<Escalation[]>([]);
  useEffect(() => { adminApi.escalations(city).then(setEsc).catch(() => {}); }, [city, tick, open]);

  useEffect(() => {
    setRows(null);
    adminApi.orders(city, status || undefined).then(setRows).catch((e) => setErr((e as Error).message));
  }, [city, status, tick]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (rows ?? []).filter((r) => !t || [r.order_number, r.store_name, r.rider_name ?? '', r.customer_phone].some((v) => v.toLowerCase().includes(t)));
  }, [rows, q]);

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-extrabold tracking-tight">{tx('Orders', 'آرڈرز')}</h1>
      {esc.length > 0 && (
        <Panel title={tx(`Escalations (${esc.length})`, `اسکیلیشنز (${esc.length})`)}>
          <ul className="space-y-2">
            {esc.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-warnbg p-3 text-sm">
                <span><b>{e.order_number}</b> · {e.author ?? '—'}: {e.body}</span>
                {hasPerm('kyc.decide') && <button className="underline" onClick={() => adminApi.resolveEscalation(e.id).then(() => setTick((t) => t + 1))}>{tx('Resolved', 'حل ہو گیا')}</button>}
              </li>
            ))}
          </ul>
        </Panel>
      )}
      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button key={f} onClick={() => setStatus(f)} className={`h-10 rounded-full border px-4 text-sm font-semibold ${status === f ? 'border-plum bg-plum text-white' : 'border-line bg-white'}`}>
            {f ? STATUS_LABEL[f] : tx('All', 'سب')}
          </button>
        ))}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx('Order no., store, rider, phone', 'آرڈر نمبر، اسٹور، رائیڈر، فون')} aria-label={tx('Search', 'تلاش')}
          className="h-10 min-w-[220px] flex-1 rounded-full border border-line px-4 text-base" />
      </div>
      {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      <Panel>
        {!rows ? <p className="text-black/50">{tx('Loading…', 'لوڈ ہو رہا ہے…')}</p> : shown.length === 0 ? <p className="text-black/50">{tx('No orders for this filter.', 'اس فلٹر میں کوئی آرڈر نہیں۔')}</p> : (
          <Table head={[tx('Order', 'آرڈر'), tx('Time', 'وقت'), tx('Store', 'اسٹور'), tx('Rider', 'رائیڈر'), tx('Customer', 'کسٹمر'), tx('Payment', 'ادائیگی'), tx('Amount', 'رقم'), tx('Status', 'حال')]}>
            {shown.map((r) => (
              <tr key={r.id} className="cursor-pointer hover:bg-black/[0.03]" onClick={() => setOpen(r)}>
                <td className={`${td} font-semibold underline`}>{r.order_number}</td>
                <td className={`${td} whitespace-nowrap`}>{time(r.created_at)}</td>
                <td className={td}>
                  {r.store_name}
                  {r.handover_trail && <div className="text-xs text-amber-700">{tx('Pharmacy changed:', 'فارمیسی بدلی:')} {r.handover_trail} → {r.store_name}</div>}
                  {r.change_status === 'pending' && <div className="text-xs text-sky-700">{tx('Bill change: waiting for the customer\'s approval', 'بل میں تبدیلی: کسٹمر کی منظوری کا انتظار')}</div>}
                </td>
                <td className={td}>{r.rider_name ?? '—'}</td>
                <td className={`${td} whitespace-nowrap`}>{r.customer_phone}</td>
                <td className={td}>{r.payment_method}</td>
                <td className={`${td} whitespace-nowrap text-right tabular-nums font-semibold`}>{rupees(r.total_amount)}</td>
                <td className={td}><Pill tone={tone(r.status)}>{STATUS_LABEL[r.status] ?? r.status}</Pill></td>
              </tr>
            ))}
          </Table>
        )}
        {rows && <p className="mt-2 text-sm text-black/50">{shown.length} {tx('orders · click an order for notes, escalate, cancel', 'آرڈرز · نوٹ، اسکیلیٹ یا منسوخی کے لیے آرڈر پر کلک کریں')}</p>}
      </Panel>
      {open && <OrderDesk order={open} onClose={() => setOpen(null)} onChanged={() => { setOpen(null); setTick((t) => t + 1); }} />}
    </div>
  );
}
