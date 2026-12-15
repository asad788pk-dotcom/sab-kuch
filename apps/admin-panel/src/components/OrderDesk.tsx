'use client';
import { useEffect, useState } from 'react';
import { hasPerm } from '@/lib/api';
import { adminApi, STATUS_LABEL, type OrderNote, type OrderRow } from '@/lib/admin';
import { Pill } from './ui';
import { OrderTrail } from './Ledgers';
import { BillLink, ChatView } from './ChatView';

const KIND: Record<OrderNote['kind'], string> = { note: 'Note', escalation: 'Admin ko escalate', cancel: 'Cancel' };

/** One order for the office / call center: notes, escalate to admin, cancel. */
export function OrderDesk({ order, onClose, onChanged }: { order: OrderRow; onClose: () => void; onChanged: () => void }) {
  const [notes, setNotes] = useState<OrderNote[] | null>(null);
  const [body, setBody] = useState('');
  const [escalate, setEscalate] = useState(false);
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [trail, setTrail] = useState(false);
  const canAct = hasPerm('orders.act');
  const load = () => adminApi.orderNotes(order.id).then(setNotes).catch((e) => setErr((e as Error).message));
  useEffect(() => { load(); }, [order.id]);
  const run = (p: Promise<unknown>, after?: () => void) => { setErr(null); p.then(() => { load(); after?.(); }).catch((e) => setErr((e as Error).message)); };
  const open = !['delivered', 'cancelled', 'rejected', 'returned'].includes(order.status);

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={onClose}>
      <aside role="dialog" aria-label={`Order ${order.order_number}`} className="h-full w-full max-w-md overflow-y-auto bg-white p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between">
          <div>
            <h2 className="text-2xl font-extrabold">{order.order_number}</h2>
            <p className="text-black/60">{order.store_name} · {order.customer_phone}</p>
            <Pill>{STATUS_LABEL[order.status] ?? order.status}</Pill>
          </div>
          <button aria-label="Band karein" onClick={onClose} className="text-2xl">×</button>
        </div>

        <button className="mt-3 h-10 rounded-xl border border-line px-4 font-semibold" onClick={() => setTrail(true)}>Poori kahani (kab, kahan, kis ne, paisay)</button>
        {trail && <OrderTrail orderId={order.id} onClose={() => setTrail(false)} />}
        <div className="mt-2"><BillLink kind="order" id={order.id} /></div>
        <ChatView topic="order" id={order.id} />

        <h3 className="mt-5 font-bold">Notes</h3>
        {!notes ? <p className="text-black/50">…</p> : notes.length === 0 ? <p className="text-black/50">Abhi koi note nahi.</p> : (
          <ul className="mt-2 space-y-2">
            {notes.map((n) => (
              <li key={n.id} className={`rounded-xl p-3 text-sm ${n.kind === 'escalation' ? 'bg-warnbg' : n.kind === 'cancel' ? 'bg-red-50' : 'bg-black/5'}`}>
                <div className="font-semibold">{KIND[n.kind]} · {n.author ?? '—'} · {new Date(n.created_at).toLocaleString('en-PK')}{n.resolved_at ? ' · hal ho gaya' : ''}</div>
                <div>{n.body}</div>
              </li>
            ))}
          </ul>
        )}

        {canAct && (
          <form className="mt-4 space-y-2" onSubmit={(e) => { e.preventDefault(); run(adminApi.addOrderNote(order.id, body, escalate), () => { setBody(''); setEscalate(false); }); }}>
            <textarea aria-label="Note" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Customer ne kya kaha, kya kiya…" className="h-24 w-full rounded-xl border border-line p-3" />
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={escalate} onChange={(e) => setEscalate(e.target.checked)} /> Admin ko escalate karein</label>
            <button disabled={body.trim().length < 2} className="h-11 w-full rounded-xl bg-plum font-bold text-white disabled:opacity-50">Note save karein</button>
          </form>
        )}

        {canAct && open && (
          <form className="mt-6 space-y-2 rounded-2xl border border-red-200 p-3" onSubmit={(e) => { e.preventDefault(); run(adminApi.cancelOrder(order.id, reason), onChanged); }}>
            <h3 className="font-bold text-red-700">Order cancel</h3>
            <input aria-label="Cancel ki wajah" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Wajah (customer ko nazar aayegi)" className="h-11 w-full rounded-xl border border-line px-3" />
            <button disabled={reason.trim().length < 3} className="h-11 w-full rounded-xl bg-red-600 font-bold text-white disabled:opacity-50">Cancel karein</button>
            <p className="text-xs text-black/50">Rider ke parcel uthane ke baad sirf admin cancel kar sakta hai; call center &quot;escalate&quot; kare.</p>
          </form>
        )}
        {err && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
      </aside>
    </div>
  );
}
