'use client';
import { useCallback, useEffect, useState } from 'react';
import { requireApprovedStore } from '@/lib/me';
import { getSession, setSession, type Session } from '@/lib/session';
import { getSocket } from '@/lib/socket';
import { rupees } from '@/lib/rx';
import { ACTIVE, ordersApi, STATUS_UR, type OrderDetail, type StoreOrder } from '@/lib/orders';
import { Countdown, useNow } from '@/lib/timer';
import { Shell } from './Shell';

/** Live order board: accept / reject / packed (calls a rider) / own-rider delivery with the customer's OTP. */
export function OrdersBoard() {
  const [session, setS] = useState<Session | null>(null);
  const [rows, setRows] = useState<StoreOrder[]>([]);
  const [details, setDetails] = useState<Record<string, OrderDetail>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const now = useNow();

  useEffect(() => {
    const s = getSession();
    if (!s) { window.location.href = '/login/'; return; }
    requireApprovedStore().then((ok) => ok && setS(s));
  }, []);

  const load = useCallback(async () => {
    if (!session) return;
    try {
      const r = await ordersApi.list(session.storeId);
      setRows(r);
      setError(null);
      const active = r.filter((o) => ACTIVE.includes(o.status));
      const d = await Promise.all(active.map((o) => ordersApi.detail(o.id).catch(() => null)));
      setDetails(Object.fromEntries(d.filter(Boolean).map((x) => [x!.id, x!])));
    } catch (e) {
      setError((e as Error).message);
    }
  }, [session]);

  useEffect(() => {
    if (!session) return;
    load();
    const t = setInterval(load, 5000);
    const sock = getSocket(session.accessToken);
    sock.on('order.new', load);
    sock.on('order.status', load);
    return () => { clearInterval(t); sock.off('order.new', load); sock.off('order.status', load); };
  }, [session, load]);

  if (!session) return null;

  const act = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    try { await fn(); await load(); } catch (e) { setError((e as Error).message); } finally { setBusy(null); }
  };

  const active = rows.filter((o) => ACTIVE.includes(o.status));
  const past = rows.filter((o) => !ACTIVE.includes(o.status)).slice(0, 15);

  return (
    <Shell page="orders" storeName={session.phone} onLogout={() => { setSession(null); window.location.href = '/login/'; }}>
      <div className="p-4 md:p-6">
        <h1 className="text-2xl font-extrabold tracking-tight">Orders</h1>
        <p className="text-sm text-black/55">Customer ne qeemat maan li to order yahan aata hai · har 5 second taaza</p>
        {error && <p className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          {active.length === 0 && <p className="py-8 text-black/50">Abhi koi chalta order nahi.</p>}
          {active.map((o) => {
            const d = details[o.id];
            return (
              <article key={o.id} className="rounded-2xl border border-line bg-white p-4">
                <div className="flex items-center justify-between">
                  <b className="text-lg">{o.order_number}</b>
                  <span className="rounded-full bg-brand/10 px-2.5 py-0.5 text-sm font-semibold text-brand">{STATUS_UR[o.status] ?? o.status}</span>
                </div>
                {o.timer_due_at && o.timer_label && (
                  <div className="mt-2"><Countdown label={o.timer_label} start={o.timer_started_at} due={o.timer_due_at} now={now} done="Der ho gayi" /></div>
                )}
                <div className="mt-1 text-sm text-black/60">
                  {rupees(Number(o.total_amount))} · {o.payment_method === 'COD' ? 'Cash on delivery' : o.payment_method} ·{' '}
                  {o.delivery_mode === 'platform_rider' ? 'SAB KUCH rider' : o.delivery_mode === 'store_rider' ? 'Apna rider' : 'Customer khud lega'}
                </div>
                {d && (
                  <ul className="mt-3 space-y-1 border-t border-line pt-3 text-[15px]">
                    {d.items.map((i) => (
                      <li key={i.id} className="flex justify-between gap-3"><span>{i.quantity} × {i.product_name} <span className="text-black/50">({i.variant_label})</span></span><span>{rupees(Number(i.line_total))}</span></li>
                    ))}
                    {d.delivery_address && <li className="pt-1 text-sm text-black/55">Pata: {d.delivery_address}</li>}
                    {d.rider_name && <li className="text-sm text-black/55">Rider: {d.rider_name} {d.rider_phone}</li>}
                  </ul>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  {o.status === 'placed' && (
                    <>
                      <button disabled={busy === o.id} onClick={() => act(o.id, () => ordersApi.accept(o.id))} className="rounded-xl bg-brand px-4 py-2 font-semibold text-white disabled:opacity-50">Accept karein</button>
                      <button disabled={busy === o.id} onClick={() => act(o.id, () => ordersApi.reject(o.id, 'Store ne mana kar diya'))} className="rounded-xl border border-line px-4 py-2 font-semibold">Mana karein</button>
                    </>
                  )}
                  {o.status === 'accepted' && (
                    <button disabled={busy === o.id} onClick={() => act(o.id, () => ordersApi.ready(o.id))} className="rounded-xl bg-ok px-4 py-2 font-semibold text-white disabled:opacity-50">
                      Pack ho gaya{o.delivery_mode === 'platform_rider' ? ', rider bulayein' : ''}
                    </button>
                  )}
                  {o.delivery_mode === 'store_rider' && ['ready_for_pickup', 'picked_up'].includes(o.status) && <OwnDelivery id={o.id} onDone={load} />}
                </div>
              </article>
            );
          })}
        </div>
        {past.length > 0 && (
          <>
            <h2 className="mb-2 mt-8 text-sm font-semibold text-black/55">Pichle orders</h2>
            <div className="rounded-2xl border border-line bg-white">
              {past.map((o) => (
                <div key={o.id} className="flex justify-between border-b border-line px-4 py-2 text-sm last:border-0">
                  <span>{o.order_number}</span><span>{rupees(Number(o.total_amount))}</span><span className="font-semibold">{STATUS_UR[o.status] ?? o.status}</span>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </Shell>
  );
}

function OwnDelivery({ id, onDone }: { id: string; onDone: () => void }) {
  const [otp, setOtp] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <form className="flex items-center gap-2" onSubmit={async (e) => {
      e.preventDefault();
      try { await ordersApi.deliverOwn(id, otp); onDone(); } catch (err) { setMsg((err as Error).message); }
    }}>
      <input value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="Customer ka 4 hindson ka code" className="w-56 rounded-xl border border-line px-3 py-2" />
      <button className="rounded-xl bg-ok px-4 py-2 font-semibold text-white">Deliver</button>
      {msg && <span className="text-sm text-red-700">{msg}</span>}
    </form>
  );
}
