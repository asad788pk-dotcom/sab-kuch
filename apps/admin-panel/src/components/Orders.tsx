'use client';
import { useEffect, useMemo, useState } from 'react';
import { adminApi, rupees, STATUS_LABEL, type OrderRow } from '@/lib/admin';
import { Panel, Pill, Table, td } from './ui';

const FILTERS = ['', 'placed', 'accepted', 'ready_for_pickup', 'rider_assigned', 'picked_up', 'delivered', 'cancelled'];
const tone = (s: string) => (s === 'delivered' ? 'ok' : ['cancelled', 'rejected', 'returned'].includes(s) ? 'bad' : 'brand') as 'ok' | 'bad' | 'brand';
const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-PK', { hour: 'numeric', minute: '2-digit' }) : '');

export function Orders({ city }: { city: number }) {
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<OrderRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setRows(null);
    adminApi.orders(city, status || undefined).then(setRows).catch((e) => setErr((e as Error).message));
  }, [city, status]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (rows ?? []).filter((r) => !t || [r.order_number, r.store_name, r.rider_name ?? '', r.customer_phone].some((v) => v.toLowerCase().includes(t)));
  }, [rows, q]);

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-extrabold tracking-tight">Orders</h1>
      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button key={f} onClick={() => setStatus(f)} className={`h-10 rounded-full border px-4 text-sm font-semibold ${status === f ? 'border-plum bg-plum text-white' : 'border-line bg-white'}`}>
            {f ? STATUS_LABEL[f] : 'Sab'}
          </button>
        ))}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Order no., store, rider, phone" aria-label="Talaash"
          className="h-10 min-w-[220px] flex-1 rounded-full border border-line px-4 text-base" />
      </div>
      {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      <Panel>
        {!rows ? <p className="text-black/50">Load ho raha hai…</p> : shown.length === 0 ? <p className="text-black/50">Is filter mein koi order nahi.</p> : (
          <Table head={['Order', 'Waqt', 'Store', 'Rider', 'Customer', 'Payment', 'Raqam', 'Haal']}>
            {shown.map((r) => (
              <tr key={r.id}>
                <td className={`${td} font-semibold`}>{r.order_number}</td>
                <td className={`${td} whitespace-nowrap`}>{time(r.created_at)}</td>
                <td className={td}>
                  {r.store_name}
                  {r.handover_trail && <div className="text-xs text-amber-700">Pharmacy badli: {r.handover_trail} → {r.store_name}</div>}
                  {r.change_status === 'pending' && <div className="text-xs text-sky-700">Bill tabdeeli: customer ki manzoori ka intezar</div>}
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
        {rows && <p className="mt-2 text-sm text-black/50">{shown.length} orders</p>}
      </Panel>
    </div>
  );
}
