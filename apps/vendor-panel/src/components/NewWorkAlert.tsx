'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { DEMO } from '@/lib/api';
import { bookingsApi, type Booking } from '@/lib/biz';
import { ordersApi, type OrderItem, type StoreOrder } from '@/lib/orders';
import { kindLabel, rupees, rxApi, rxName, supplyLabel, type InboxRow } from '@/lib/rx';
import { getSession } from '@/lib/session';
import { storeKind } from '@/lib/me';
import { getSocket } from '@/lib/socket';
import { ding, left, useNow, used } from '@/lib/timer';
import { tx } from '@/lib/lang';

type Item = { kind: 'rx'; row: InboxRow } | { kind: 'order'; row: StoreOrder } | { kind: 'pack'; row: StoreOrder } | { kind: 'booking'; row: Booking };

/**
 * On every page: a popup opens the moment a nearby customer's prescription (or a new order) arrives,
 * with a countdown to accept it. Accept opens it; "Mana karein" asks once more, then passes it on.
 * A new order shows its items, so the shop checks stock before saying yes. Service partners get new job requests too.
 */
export function NewWorkAlert() {
  const [items, setItems] = useState<Item[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const [lines, setLines] = useState<{ id: string; items: OrderItem[] } | null>(null);
  const known = useRef(new Set<string>());
  const dismissed = useRef(new Set<string>());
  const now = useNow();
  const s = typeof window === 'undefined' ? null : getSession();

  const load = useCallback(async () => {
    if (!s || DEMO) return;
    try {
      // Only this business's own kind of work: a pharmacy hears prescriptions and orders, a shop (food, plastic ...)
      // its orders, a plumber or electrician its job requests. Nothing from another type ever rings here.
      const kind = storeKind();
      const none = <T,>() => Promise.resolve([] as T[]);
      const [inbox, orders, jobs] = await Promise.all([
        kind === 'rx' ? rxApi.inbox(s.storeId).catch(() => [] as InboxRow[]) : none<InboxRow>(),
        kind !== 'service' ? ordersApi.list(s.storeId).catch(() => [] as StoreOrder[]) : none<StoreOrder>(),
        // Service partners: new job requests ring on every page, not only on Bookings.
        kind !== 'service' || window.location.pathname.startsWith('/bookings') ? none<Booking>() : bookingsApi.open(s.storeId).catch(() => [] as Booking[]),
      ]);
      // A customer who already said yes to our price comes first.
      const next: Item[] = [
        // A handed-over order is studied on the Orders page itself (photos, list, "Bill badlein"), so no popup there.
        ...orders.filter((o) => o.status === 'placed' && o.change_status !== 'pending'
            && !(((o.handover_count ?? 0) > 0 || o.customer_changed) && window.location.pathname.startsWith('/orders')))
          .map((row) => ({ kind: 'order' as const, row })),
        // The customer took our medicine bill as it was: no second accept, it is already ours to pack.
        ...orders.filter((o) => o.status === 'accepted' && o.order_flow === 'prescription_quote'
            && !window.location.pathname.startsWith('/orders')
            && !!o.timer_started_at && Date.now() - new Date(o.timer_started_at).getTime() < 3 * 60_000)
          .map((row) => ({ kind: 'pack' as const, row })),
        ...inbox.filter((r) => !r.accepted_at && !r.my_quotation_id && left(r.accept_by, Date.now())).map((row) => ({ kind: 'rx' as const, row })),
        ...jobs.map((row) => ({ kind: 'booking' as const, row })),
      ].filter((i) => !dismissed.current.has(i.row.id));
      if (next.some((i) => !known.current.has(i.row.id))) ding();
      next.forEach((i) => known.current.add(i.row.id));
      setItems(next);
    } catch { /* the page itself shows connection errors */ }
  }, [s?.storeId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!s || DEMO) return;
    load();
    const t = setInterval(load, 4000);
    const sock = getSocket(s.accessToken);
    sock.on('rx.new_request', load); sock.on('order.new', load); sock.on('rx.request_closed', load);
    sock.on('booking.new', load); sock.on('booking.closed', load);
    return () => {
      clearInterval(t); sock.off('rx.new_request', load); sock.off('order.new', load); sock.off('rx.request_closed', load);
      sock.off('booking.new', load); sock.off('booking.closed', load);
    };
  }, [load]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep ringing every 15 s while something waits.
  useEffect(() => {
    if (!items.length) return;
    const t = setInterval(ding, 15000);
    return () => clearInterval(t);
  }, [items.length]);

  const top = items[0];
  // A plain new order: fetch its items once, so the shop sees what to check before accepting.
  const topOrderId = top?.kind === 'order' ? top.row.id : null;
  useEffect(() => {
    setSure(false);
    if (!topOrderId || DEMO) { setLines(null); return; }
    let live = true;
    ordersApi.detail(topOrderId).then((d) => { if (live) setLines({ id: topOrderId, items: d.items ?? [] }); }).catch(() => {});
    return () => { live = false; };
  }, [topOrderId]);

  if (!top || !s) return null;
  if (top.kind === 'pack') {
    const o = top.row;
    const later = () => { dismissed.current.add(o.id); setItems((x) => x.slice(1)); };
    return (
      <div role="alertdialog" aria-modal="true" aria-labelledby="nwa-title" className="fixed inset-0 z-[60] grid place-items-center bg-black/50 p-4">
        <div className="w-full max-w-md rounded-3xl bg-white p-5 shadow-2xl">
          <div className="text-sm font-semibold uppercase tracking-wide text-brand">{tx('Customer accepted your bill', 'کسٹمر نے آپ کا بل مان لیا')}</div>
          <h2 id="nwa-title" className="text-2xl font-extrabold">{o.order_number}</h2>
          <p className="mt-2 text-[15px] text-black/70">{rupees(Number(o.total_amount))} · {o.payment_method === 'COD' ? tx('Cash on delivery', 'کیش آن ڈیلیوری') : o.payment_method}</p>
          <p className="mt-3 rounded-xl bg-amber-50 p-3 text-sm font-semibold text-amber-900">{tx('The order is yours. Start packing now.', 'آرڈر آپ کا ہے۔ ابھی پیکنگ شروع کریں۔')}</p>
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button onClick={later} className="h-12 rounded-xl border border-line font-semibold">{tx('Later', 'بعد میں')}</button>
            <button autoFocus onClick={() => { dismissed.current.add(o.id); window.location.href = '/orders/'; }} className="h-12 rounded-xl bg-brand font-bold text-white">{tx('Start packing', 'پیکنگ شروع کریں')}</button>
          </div>
          {items.length > 1 && <p className="mt-3 text-center text-sm text-black/50">{tx('Aur', 'مزید')} {items.length - 1} {tx('waiting', 'انتظار میں')}</p>}
        </div>
      </div>
    );
  }
  if (top.kind === 'booking') {
    const b = top.row;
    const later = () => { dismissed.current.add(b.id); setItems((x) => x.slice(1)); };
    return (
      <div role="alertdialog" aria-modal="true" aria-labelledby="nwa-title" className="fixed inset-0 z-[60] grid place-items-center bg-black/50 p-4">
        <div className="w-full max-w-md rounded-3xl bg-white p-5 shadow-2xl">
          <div className="text-sm font-semibold uppercase tracking-wide text-brand">{tx('New job request', 'نئے کام کی درخواست')}</div>
          <h2 id="nwa-title" className="text-2xl font-extrabold">{b.category ?? b.type_name}</h2>
          <p className="mt-2 text-[15px] text-black/70">{b.area ?? ''}{b.distance_m != null ? tx(`· ${(b.distance_m / 1000).toFixed(1)} km away`, `· ${(b.distance_m / 1000).toFixed(1)} کلومیٹر دور`) : ''}</p>
          {b.description && <p className="mt-2 rounded-xl bg-black/5 p-3 text-sm">{b.description}</p>}
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button onClick={later} className="h-12 rounded-xl border border-line font-semibold">{tx('Later', 'بعد میں')}</button>
            <button autoFocus onClick={() => { window.location.href = '/bookings/'; }} className="h-12 rounded-xl bg-brand font-bold text-white">{tx('Open and view', 'کھول کر دیکھیں')}</button>
          </div>
          {items.length > 1 && <p className="mt-3 text-center text-sm text-black/50">{tx('Aur', 'مزید')} {items.length - 1} {tx('waiting', 'انتظار میں')}</p>}
        </div>
      </div>
    );
  }
  const due = top.kind === 'rx' ? top.row.accept_by : top.row.timer_due_at;
  const start = top.kind === 'rx' ? null : top.row.timer_started_at;
  const l = left(due, now);
  const pct = used(top.kind === 'rx' ? top.row.notified_at : start, due, now);

  const handover = top.kind === 'order' && (top.row.handover_count ?? 0) > 0;
  // The customer changed quantities on our bill before ordering: open it to check the new quantities first.
  const updated = top.kind === 'order' && !handover && !!top.row.customer_changed;
  const act = async (fn: () => Promise<unknown>, then?: () => void) => {
    setBusy(true); setErr(null);
    try { await fn(); dismissed.current.add(top.row.id); setItems((x) => x.slice(1)); setSure(false); then?.(); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="nwa-title" className="fixed inset-0 z-[60] grid place-items-center bg-black/50 p-4">
      <div className="w-full max-w-md rounded-3xl bg-white p-5 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-sm font-semibold uppercase tracking-wide text-brand">{top.kind === 'rx' ? tx('New prescription arrived', 'نیا نسخہ آیا') : handover ? tx('Order passed on from another pharmacy', 'دوسری فارمیسی سے آرڈر آیا') : updated ? tx('Order updated (new bill)', 'آرڈر اپڈیٹ ہوا (نیا بل)') : tx('New order arrived', 'نیا آرڈر آیا')}</div>
            <h2 id="nwa-title" className="text-2xl font-extrabold">
              {top.kind === 'rx' ? rxName(top.row.id, top.row.kind) : top.row.order_number}
            </h2>
          </div>
          <div className={`tabular-nums text-4xl font-black ${l ? 'text-brand' : 'text-black/40'}`} aria-live="polite">{l ?? '0:00'}</div>
        </div>
        <div className="mt-2 h-2 overflow-hidden rounded-full bg-black/10"><div className="h-full bg-brand transition-all" style={{ width: `${Math.round(Math.min(1, Math.max(0, pct)) * 100)}%` }} /></div>
        {top.kind === 'rx' ? (
          <div className="mt-3 flex flex-wrap gap-1.5 text-sm">
            <span className="rounded-full bg-black/5 px-2.5 py-0.5">{(top.row.distance_m / 1000).toFixed(1)} {tx('km away', 'کلومیٹر دور')}</span>
            <span className="rounded-full bg-sky-50 px-2.5 py-0.5 text-sky-800">{kindLabel(top.row.kind)}</span>
            {top.row.supply_days ? <span className="rounded-full bg-warnbg px-2.5 py-0.5 font-semibold text-warn">{tx('Only', 'صرف')} {supplyLabel(top.row.supply_days)}</span> : null}
            <span className="rounded-full bg-black/5 px-2.5 py-0.5">{top.row.ai_reading ? tx('AI is reading…', 'AI پڑھ رہا ہے…') : top.row.ai_line_count ? tx(`${top.row.ai_line_count} medicines`, `${top.row.ai_line_count} دوائیاں`) : tx('Read the photo yourself', 'تصویر خود پڑھیں')}</span>
          </div>
        ) : (
          <>
            <p className="mt-3 text-[15px] text-black/70">{rupees(Number(top.row.total_amount))} · {top.row.payment_method === 'COD' ? tx('Cash on delivery', 'کیش آن ڈیلیوری') : top.row.payment_method}</p>
            {lines?.id === top.row.id && lines.items.length > 0 && (
              <ul className="mt-2 max-h-44 overflow-y-auto rounded-xl border border-line text-sm">
                {lines.items.map((i) => (
                  <li key={i.id} className="flex justify-between gap-2 border-b border-line px-3 py-1.5 last:border-0">
                    <span className="min-w-0 break-words">{i.product_name}{i.variant_label && i.variant_label !== '1' ? ` (${i.variant_label})` : ''}</span>
                    <span className="shrink-0 font-semibold tabular-nums">× {i.quantity}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
        <p className={`mt-3 rounded-xl p-3 text-sm font-semibold ${top.kind === 'rx' ? 'bg-amber-50 text-amber-900' : 'text-black/60'}`}>
          {top.kind === 'rx' ? tx('⚠ Accept before time runs out, or the prescription goes to another pharmacy.', '⚠ وقت ختم ہونے سے پہلے قبول کریں، ورنہ نسخہ دوسری فارمیسی کو چلا جائے گا۔')
            : handover ? tx('The customer agrees to this bill. Open it, check the prescription and medicines carefully, then accept or change the bill.', 'کسٹمر اس بل پر راضی ہے۔ کھول کر نسخہ اور دوائیاں غور سے دیکھیں، پھر قبول کریں یا بل بدلیں۔')
            : updated ? tx('The customer changed quantities on your bill (raised or lowered some items). Open it to see the new quantities, then accept or change the bill.', 'کسٹمر نے آپ کے بل کی تعداد بدلی ہے (کچھ چیزیں بڑھائیں یا کم کیں)۔ کھول کر نئی تعداد دیکھیں، پھر قبول کریں یا بل بدلیں۔')
            : tx('Accept and start packing.', 'قبول کریں اور پیک کرنا شروع کریں۔')}
        </p>
        {top.kind === 'rx' && <p className="mt-2 text-xs text-black/50">{tx('The customer\'s name and number stay hidden even after you accept.', 'کسٹمر کا نام اور نمبر قبول کے بعد بھی چھپا رہے گا۔')}</p>}
        {err && <p className="mt-2 rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
        {sure ? (
          // One tap must never lose a customer's order: "Mana karein" asks once more.
          <div className="mt-4 rounded-2xl bg-red-50 p-3">
            <p className="text-sm font-semibold text-red-800">
              {top.kind === 'rx' ? tx('Sure? This prescription will go to another pharmacy.', 'پکا؟ یہ نسخہ دوسری فارمیسی کو چلا جائے گا۔') : tx('Sure you want to reject? This customer\'s order will be taken away from you.', 'پکا منع کرنا ہے؟ کسٹمر کا یہ آرڈر آپ سے ہٹ جائے گا۔')}
            </p>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button disabled={busy} onClick={() => setSure(false)} className="h-11 rounded-xl border border-line bg-white font-semibold">{tx('No, go back', 'نہیں، واپس')}</button>
              <button disabled={busy} onClick={() => act(
                  () => (top.kind === 'rx' ? rxApi.decline(s.storeId, top.row.id, 'not_available') : ordersApi.reject(top.row.id, 'Rejected by the store')))}
                className="h-11 rounded-xl bg-red-600 font-bold text-white disabled:opacity-50">{tx('Yes, reject', 'ہاں، منع کریں')}</button>
            </div>
          </div>
        ) : null}
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button disabled={busy || sure} onClick={() => setSure(true)}
            className="h-12 rounded-xl border border-line font-semibold disabled:opacity-50">{tx('Reject', 'منع کریں')}</button>
          {handover || updated ? (
            <button autoFocus onClick={() => { window.location.href = '/orders/'; }}
              className="h-12 rounded-xl bg-brand font-bold text-white">{tx('Open and view', 'کھول کر دیکھیں')}</button>
          ) : (
          <button disabled={busy} autoFocus onClick={() => act(
              () => (top.kind === 'rx' ? rxApi.accept(s.storeId, top.row.id) : ordersApi.accept(top.row.id)),
              () => { window.location.href = top.kind === 'rx' ? `/prescriptions/?id=${top.row.id}` : '/orders/'; })}
            className="h-12 rounded-xl bg-brand font-bold text-white disabled:opacity-50">{tx('Accept', 'قبول کریں')}</button>
          )}
        </div>
        {items.length > 1 && <p className="mt-3 text-center text-sm text-black/50">{tx('Aur', 'مزید')} {items.length - 1} {tx('waiting', 'انتظار میں')}</p>}
      </div>
    </div>
  );
}
