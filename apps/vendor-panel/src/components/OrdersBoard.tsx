'use client';
import { useCallback, useEffect, useState } from 'react';
import { requireApprovedStore } from '@/lib/me';
import { getSession, setSession, type Session } from '@/lib/session';
import { getSocket } from '@/lib/socket';
import { rupees } from '@/lib/rx';
import { ACTIVE, ordersApi, STATUS_UR, type ChangeLine, type OrderDetail, type StoreOrder } from '@/lib/orders';
import { Countdown, useNow } from '@/lib/timer';
import { BillButton, PhotoChat } from './PhotoChat';
import { Shell } from './Shell';
import { tx } from '@/lib/lang';

/** Live order board: accept / reject / packed (calls a rider) / own-rider delivery with the customer's OTP. */
export function OrdersBoard() {
  const [session, setS] = useState<Session | null>(null);
  const [rows, setRows] = useState<StoreOrder[]>([]);
  const [details, setDetails] = useState<Record<string, OrderDetail>>({});
  const [error, setError] = useState<string | null>(null);
  // A failed button press stays on screen until the next press; the 5-second refresh must not wipe it.
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  /** Per order: raised medicines the shop has less of -> how many it can send. */
  const [short, setShort] = useState<Record<string, Record<string, number>>>({});
  const now = useNow();

  useEffect(() => {
    const s = getSession();
    if (!s) { window.location.href = '/login/'; return; }
    requireApprovedStore(['rx', 'shop']).then((ok) => ok && setS(s));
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
    const evs = ['order.new', 'order.status', 'order.withdrawn', 'order.change_decided'] as const;
    for (const e of evs) sock.on(e, load);
    return () => { clearInterval(t); for (const e of evs) sock.off(e, load); };
  }, [session, load]);

  if (!session) return null;

  const act = async (id: string, fn: () => Promise<unknown>) => {
    setBusy(id);
    setActionError(null);
    try { await fn(); await load(); } catch (e) { setActionError((e as Error).message); } finally { setBusy(null); }
  };

  const active = rows.filter((o) => ACTIVE.includes(o.status));
  const past = rows.filter((o) => !ACTIVE.includes(o.status)).slice(0, 15);

  return (
    <Shell page="orders" storeName={session.phone} onLogout={() => { setSession(null); window.location.href = '/login/'; }}>
      <div className="p-4 md:p-6">
        <h1 className="text-2xl font-extrabold tracking-tight">{tx('Orders', 'آرڈر')}</h1>
        <p className="text-sm text-black/55">{tx('Orders arrive here once the customer accepts the price · refreshed every 5 seconds', 'کسٹمر نے قیمت مان لی تو آرڈر یہاں آتا ہے · ہر 5 سیکنڈ تازہ')}</p>
        {actionError && (
          <p role="alert" className="mt-3 flex items-start justify-between gap-2 rounded-lg bg-red-50 p-2 text-sm text-red-700">
            <span>{actionError}</span>
            <button onClick={() => setActionError(null)} aria-label={tx('Close', 'بند کریں')} className="px-1 font-bold">×</button>
          </p>
        )}
        {error && <p className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
        <div className="mt-4 grid gap-3 lg:grid-cols-2">
          {active.length === 0 && <p className="py-8 text-black/50">{tx('No active orders right now.', 'ابھی کوئی چلتا آرڈر نہیں۔')}</p>}
          {active.map((o) => {
            const d = details[o.id];
            return (
              <article key={o.id} className={`rounded-2xl border bg-white p-4 ${o.status === 'placed' && (o.handover_count ?? 0) > 0 ? 'border-amber-400 ring-2 ring-amber-200' : o.status === 'placed' && o.customer_changed ? 'border-sky-400 ring-2 ring-sky-200' : 'border-line'}`}>
                <div className="flex items-center justify-between">
                  <b className="text-lg">{o.order_number}</b>
                  <span className="rounded-full bg-brand/10 px-2.5 py-0.5 text-sm font-semibold text-brand">{STATUS_UR[o.status] ?? o.status}</span>
                </div>
                {o.timer_due_at && o.timer_label && (
                  <div className="mt-2"><Countdown label={o.timer_label} start={o.timer_started_at} due={o.timer_due_at} now={now} done={tx('Late', 'دیر ہو گئی')} /></div>
                )}
                <div className="mt-1 text-sm text-black/60">
                  {d?.subtotal != null && o.delivery_mode === 'platform_rider'
                    ? <>{tx('Your bill', 'آپ کا بل')} <b className="text-black">{rupees(Number(d.subtotal))}</b> {tx('· delivery', '· ڈیلیوری')} {rupees(Number(d.delivery_fee))} {tx('for the rider · customer pays', 'رائیڈر کی · کسٹمر دے گا')} {rupees(Number(o.total_amount))}</>
                    : rupees(Number(o.total_amount))} · {o.payment_method === 'COD' ? tx('Cash on delivery', 'کیش آن ڈیلیوری') : o.payment_method} ·{' '}
                  {o.delivery_mode === 'platform_rider' ? tx('SAB KUCH rider', 'SAB KUCH رائیڈر') : o.delivery_mode === 'store_rider' ? tx('Own rider', 'اپنا رائیڈر') : tx('Customer pickup', 'کسٹمر خود لے گا')}
                </div>
                {o.status === 'placed' && (o.handover_count ?? 0) > 0 && (
                  <div className="mt-3 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
                    <b>{tx('This order was passed to you from another pharmacy.', 'یہ آرڈر دوسری فارمیسی سے آپ کو بھیجا گیا ہے۔')}</b> {tx('The customer agrees to the bill below. Check the prescription and medicines carefully: if everything is in stock,', 'کسٹمر نیچے والے بل پر راضی ہے۔ نسخہ اور دوائیاں غور سے دیکھیں: سب موجود ہیں تو')} <b>{tx('Accept', 'قبول کریں')}</b> {tx('it. If a medicine is missing or must change,', '۔ کوئی دوائی نہیں ہے یا بدلنی ہے تو')}
                    <b> {tx('Change bill', 'بل بدلیں')}</b>{tx(': the customer will be asked to approve again.', ': کسٹمر سے دوبارہ منظوری لی جائے گی۔')}
                  </div>
                )}
                {o.customer_changed && ['placed', 'accepted'].includes(o.status) && o.change_status !== 'pending' && (
                  <CustomerUpdate order={o} detail={d} short={short[o.id] ?? {}}
                    setShort={(itemId, q) => setShort((x) => {
                      const cur = { ...(x[o.id] ?? {}) };
                      if (q == null) delete cur[itemId]; else cur[itemId] = q;
                      return { ...x, [o.id]: cur };
                    })} />
                )}
                {o.change_status === 'pending' && (
                  <p className="mt-3 rounded-xl bg-sky-50 p-3 text-sm font-semibold text-sky-900">{tx('New bill sent to the customer. Waiting for approval…', 'نیا بل کسٹمر کو بھیجا ہے۔ منظوری کا انتظار…')}</p>
                )}
                {d?.rx && o.status === 'placed' && (
                  <div className="mt-3">
                    {d.rx.image_urls.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {d.rx.image_urls.map((u, n) => (
                          <a key={u} href={u} target="_blank" rel="noreferrer"><img src={u} alt={tx(`Customer's prescription ${n + 1}`, `کسٹمر کا نسخہ ${n + 1}`)} className="h-24 w-24 rounded-lg border border-line object-cover" /></a>
                        ))}
                      </div>
                    )}
                    {!!d.rx.customer_items?.length && (
                      <p className="mt-2 text-sm text-black/60">{tx('The customer wrote:', 'کسٹمر نے لکھا:')} {d.rx.customer_items.map((x) => `${x.name}${x.quantity ? ` × ${x.quantity}` : ''}${x.unit ? ` ${x.unit}` : ''}`).join(', ')}</p>
                    )}
                    {d.rx.customer_note && <p className="mt-1 text-sm text-black/60">{tx('Note:', 'نوٹ:')} {d.rx.customer_note}</p>}
                  </div>
                )}
                {d && (
                  <ul className="mt-3 space-y-1 border-t border-line pt-3 text-[15px]">
                    {d.items.map((i) => (
                      <li key={i.id} className="flex justify-between gap-3">
                        <span>
                          {i.quantity} × {i.product_name} <span className="text-black/50">({i.variant_label})</span>
                          {i.quoted_quantity != null && i.quoted_quantity !== i.quantity && (
                            <span className={`ml-1.5 rounded-full px-2 py-0.5 text-xs font-bold ${i.quantity > i.quoted_quantity ? 'bg-sky-100 text-sky-900' : 'bg-black/5 text-black/60'}`}>
                              {tx('was', 'بل میں')} {i.quoted_quantity} {tx('on the bill', 'تھا')}
                            </span>
                          )}
                        </span>
                        <span>{rupees(Number(i.line_total))}</span>
                      </li>
                    ))}
                    {d.delivery_address && <li className="pt-1 text-sm text-black/55">{tx('Address:', 'پتہ:')} {d.delivery_address}</li>}
                    {d.rider_name && <li className="text-sm text-black/55">{tx('Rider:', 'رائیڈر:')} {d.rider_name} {d.rider_phone}</li>}
                    {d.rider_money_mode === 'advance' && o.payment_method === 'COD' && o.delivery_mode === 'platform_rider' && (
                      <li className="mt-1 rounded-xl bg-amber-50 p-2.5 text-sm font-semibold text-amber-900">
                        {tx('The rider pays you in cash at pickup:', 'رائیڈر پیک اٹھاتے وقت آپ کو نقد دے گا:')}{' '}
                        <b>{rupees(Number(d.subtotal ?? 0) - Number(d.discount_amount ?? 0) - Number(d.commission_amount ?? 0))}</b>
                        <span className="block font-normal">{tx('(your bill minus SAB KUCH commission). This order is not in your weekly payout.', '(آپ کا بل، SAB KUCH کمیشن کم کر کے)۔ یہ آرڈر ہفتہ وار ادائیگی میں نہیں آئے گا۔')}</span>
                      </li>
                    )}
                  </ul>
                )}
                <div className="mt-3 flex flex-wrap gap-2">
                  {o.status === 'placed' && o.change_status !== 'pending' && (
                    <>
                      <button disabled={busy === o.id} onClick={() => act(o.id, () => ordersApi.accept(o.id,
                        Object.entries(short[o.id] ?? {}).map(([itemId, quantity]) => ({ itemId, quantity }))))}
                        className="rounded-xl bg-brand px-4 py-2 font-semibold text-white disabled:opacity-50">
                        {Object.keys(short[o.id] ?? {}).length ? tx('Send what is in stock, Accept', 'جتنی ہے اتنی بھیجیں، قبول کریں') : tx('Accept', 'قبول کریں')}
                      </button>
                      {o.order_flow === 'prescription_quote' && d && editing !== o.id && (
                        <button disabled={busy === o.id} onClick={() => setEditing(o.id)} className="rounded-xl border border-amber-400 bg-amber-50 px-4 py-2 font-semibold text-amber-900">{tx('Change bill', 'بل بدلیں')}</button>
                      )}
                      <button disabled={busy === o.id} onClick={() => act(o.id, () => ordersApi.reject(o.id, 'Rejected by the store'))} className="rounded-xl border border-line px-4 py-2 font-semibold">{tx('Reject', 'منع کریں')}</button>
                    </>
                  )}
                  {o.status === 'accepted' && o.delivery_mode === 'platform_rider' && (
                    o.has_rider ? (
                      <p className="w-full rounded-xl bg-ok/10 p-2.5 text-sm font-semibold text-ok">{tx('A rider is on the way. Finish packing.', 'رائیڈر آ رہا ہے۔ پیکنگ مکمل کریں۔')}</p>
                    ) : o.rider_called ? (
                      <p className="w-full rounded-xl bg-sky-50 p-2.5 text-sm font-semibold text-sky-800">{tx('Asking the nearest rider…', 'قریب ترین رائیڈر سے پوچھا جا رہا ہے…')}</p>
                    ) : (
                      <button disabled={busy === o.id} onClick={() => act(o.id, () => ordersApi.callRider(o.id))}
                        className="rounded-xl border-2 border-brand px-4 py-2 font-semibold text-brand disabled:opacity-50">
                        {tx('Call rider now (while packing)', 'ابھی رائیڈر بلائیں (پیکنگ کے دوران)')}
                      </button>
                    )
                  )}
                  {o.status === 'accepted' && (
                    <PackChecklist order={o} detail={d} busy={busy === o.id} onPacked={() => act(o.id, () => ordersApi.ready(o.id))} />
                  )}
                  {o.delivery_mode === 'store_rider' && ['ready_for_pickup', 'picked_up'].includes(o.status) && <OwnDelivery id={o.id} onDone={load} />}
                  {o.status !== 'placed' && <BillButton kind="order" id={o.id} />}
                </div>
                <div className="mt-3"><PhotoChat topic="order" id={o.id} startOpen={false} /></div>
                {editing === o.id && d && (
                  <ChangeBill detail={d} onCancel={() => setEditing(null)}
                    onSend={(lines, note) => act(o.id, async () => { await ordersApi.change(o.id, lines, note); setEditing(null); })} />
                )}
              </article>
            );
          })}
        </div>
        {past.length > 0 && (
          <>
            <h2 className="mb-2 mt-8 text-sm font-semibold text-black/55">{tx('Past orders', 'پچھلے آرڈر')}</h2>
            <div className="rounded-2xl border border-line bg-white">
              {past.map((o) => (
                <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2 text-sm last:border-0">
                  <span>{o.order_number}</span><span>{o.delivery_mode === 'platform_rider' && o.subtotal != null ? tx(`Bill ${rupees(Number(o.subtotal))}`, `بل ${rupees(Number(o.subtotal))}`) : rupees(Number(o.total_amount))}</span><span className="font-semibold">{STATUS_UR[o.status] ?? o.status}</span>
                  {o.status === 'delivered' && <BillButton kind="order" id={o.id} className="h-8 text-sm" />}
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </Shell>
  );
}

/**
 * "Order update hua": the customer changed quantities on the pharmacist's bill before ordering.
 * Shows each change (bill -> now), medicines taken off, and anything above the customer's chosen days.
 */
function CustomerUpdate({ order, detail, short, setShort }: {
  order: StoreOrder; detail?: OrderDetail;
  short: Record<string, number>; setShort: (itemId: string, q: number | null) => void;
}) {
  const changed = (detail?.items ?? []).filter((i) => i.quoted_quantity != null && i.quoted_quantity !== i.quantity);
  const over = (detail?.items ?? []).filter((i) => i.supply_max != null && i.quantity > i.supply_max);
  const removed = detail?.removed_items ?? [];
  const placed = order.status === 'placed';
  return (
    <div className="mt-3 rounded-xl border border-sky-300 bg-sky-50 p-3 text-sm text-sky-950">
      <b>{tx('🔄 Order updated: the customer changed quantities on your bill.', '🔄 آرڈر اپڈیٹ ہوا: کسٹمر نے آپ کے بل کی تعداد بدلی ہے۔')}</b>
      {(changed.length > 0 || removed.length > 0) && (
        <ul className="mt-1.5 space-y-1">
          {changed.map((i) => {
            const raised = i.quantity > (i.quoted_quantity ?? 0);
            const key = String(i.id);
            const has = short[key];
            return (
              <li key={i.id}>
                {i.product_name}{tx(': bill had', ': بل میں')} <b>{i.quoted_quantity}</b> {tx('→ now', '→ اب')} <b>{i.quantity}</b>{' '}
                {raised ? <span className="font-semibold text-sky-800">{tx('(raised)', '(بڑھائی)')}</span> : <span className="text-black/55">{tx('(lowered)', '(کم کی)')}</span>}
                {placed && raised && (
                  <span className="ml-2 inline-flex flex-wrap items-center gap-1.5">
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-amber-300 bg-white px-2 py-0.5 text-amber-900">
                      <input type="checkbox" className="accent-amber-600" checked={has != null}
                        onChange={(e) => setShort(key, e.target.checked ? (i.quoted_quantity ?? 1) : null)} />
                      {tx('Not that many in stock', 'اتنی موجود نہیں')}
                    </label>
                    {has != null && (
                      <label className="inline-flex items-center gap-1">
                        {tx('Can send:', 'بھیج سکتے ہیں:')}
                        <input type="number" min={i.quoted_quantity ?? 1} max={i.quantity - 1} value={has}
                          onChange={(e) => {
                            const v = Math.round(Number(e.target.value));
                            if (Number.isFinite(v)) setShort(key, Math.min(i.quantity - 1, Math.max(i.quoted_quantity ?? 1, v)));
                          }}
                          className="w-16 rounded-lg border border-line px-1.5 py-0.5" />
                        <span className="text-black/55">{tx('(at least', '(کم از کم')} {i.quoted_quantity}{tx(', the bill quantity)', '، بل والی)')}</span>
                      </label>
                    )}
                  </span>
                )}
              </li>
            );
          })}
          {removed.map((r) => <li key={r.name} className="text-black/60">{r.name}{tx(': bill had', ': بل میں')} {r.quantity} {tx('→ removed by the customer', '→ کسٹمر نے ہٹا دی')}</li>)}
        </ul>
      )}
      {over.length > 0 && (
        <p className="mt-2 rounded-lg bg-amber-100 p-2 font-semibold text-amber-900">
          ⚠ {over.map((i) => tx(`${i.product_name} (${i.quantity}, days limit ${i.supply_max})`, `${i.product_name} (${i.quantity}، دنوں کی حد ${i.supply_max})`)).join(', ')}{tx(': more than the number of days the customer chose. Check the prescription and decide.', ': کسٹمر کی چنی ہوئی دنوں کی حد سے زیادہ۔ نسخہ دیکھ کر فیصلہ کریں۔')}
        </p>
      )}
      {placed ? (
        <p className="mt-2">{tx('The new bill is below. Check the new quantities: if everything is in stock,', 'نیا بل نیچے ہے۔ نئی تعداد چیک کریں: سب موجود ہے تو')} <b>{tx('Accept', 'قبول کریں')}</b> {tx('and pack exactly that. If a raised medicine is short, tick', 'کر کے اتنی ہی پیک کریں۔ بڑھائی ہوئی دوائی اتنی نہیں ہے تو اس پر')} <b>{tx('Not that many in stock', 'اتنی موجود نہیں')}</b> {tx('on it and write how many you have: on Accept the bill fixes itself and the customer is told this medicine is not available in the raised quantity, so the earlier quantity (or what you have) is coming. If you have even less than the bill quantity, use', 'لگائیں اور جتنی ہے لکھیں: قبول کرنے پر بل خود ٹھیک ہو گا اور کسٹمر کو بتایا جائے گا کہ یہ دوائی بڑھائی ہوئی تعداد میں نہیں، پہلے والی (یا جتنی ہے) بھیجی جا رہی ہے۔ بل والی تعداد سے بھی کم ہے تو')} <b>{tx('Change bill', 'بل بدلیں')}</b> {tx('(the customer approves again) or', '(کسٹمر سے دوبارہ منظوری) یا')} <b>{tx('Reject', 'منع کریں')}</b>.</p>
      ) : detail?.customer_notice ? (
        <div className="mt-2 rounded-lg bg-white p-2">
          <b>{tx('The customer was told:', 'کسٹمر کو بتایا گیا:')}</b>
          <p className="mt-1 whitespace-pre-line text-black/70">{detail.customer_notice}</p>
          <p className="mt-1">{tx('Now pack the quantities below.', 'اب نیچے والی تعداد پیک کریں۔')}</p>
        </div>
      ) : (
        <p className="mt-2">{tx('Pack according to the new quantities.', 'نئی تعداد کے حساب سے پیک کریں۔')}</p>
      )}
    </div>
  );
}

/**
 * Pack step (Figma P4): tick every medicine and the safety checks; "Pack ho gaya" opens only when all are ticked.
 * Shows what the customer pays and what the shop keeps after commission.
 */
function PackChecklist({ order, detail, busy, onPacked }: { order: StoreOrder; detail?: OrderDetail; busy: boolean; onPacked: () => void }) {
  const checks = [
    ...(detail?.items ?? []).map((i) => `${i.product_name}${i.variant_label ? ` (${i.variant_label})` : ''} × ${i.quantity}`),
    tx('Expiry date checked (more than 6 months)', 'ایکسپائری تاریخ چیک کی (6 مہینے سے زیادہ)'),
    tx('Bill printed and attached to the pack', 'بل پرنٹ کر کے پیک پر لگایا'),
    tx('Pack sealed', 'پیک سیل کیا'),
  ];
  const [done, setDone] = useState<Record<number, boolean>>({});
  const all = checks.every((_, n) => done[n]);
  const bill = Number(detail?.subtotal ?? order.subtotal ?? 0);
  const share = bill - Number(detail?.commission_amount ?? 0);
  return (
    <div className="w-full">
      <div className="rounded-xl border border-line p-3">
        <b className="text-sm">{tx('Pack checklist', 'پیک چیک لسٹ')}</b>
        <ul className="mt-2 space-y-1.5">
          {checks.map((c, n) => (
            <li key={c + n}>
              <label className="flex cursor-pointer items-center gap-2 text-[15px]">
                <input type="checkbox" className="h-4 w-4 accent-[#0f9d58]" checked={!!done[n]} onChange={(e) => setDone((x) => ({ ...x, [n]: e.target.checked }))} />
                <span className={done[n] ? 'text-black/50 line-through' : ''}>{c}</span>
              </label>
            </li>
          ))}
        </ul>
      </div>
      <p className="mt-2 rounded-xl bg-amber-50 p-2.5 text-sm text-amber-900">{tx('⚠ Do not open or change the medicine pack. The customer must get it sealed.', '⚠ دوائی کا پیک کھولنا یا بدلنا منع ہے۔ کسٹمر کو پیک سیل شدہ ملنا چاہیے۔')}</p>
      {detail && order.payment_method === 'COD' && (
        <div className="mt-2 rounded-xl border border-line p-2.5 text-sm">
          <div className="flex justify-between"><span>{tx('Cash from customer', 'کسٹمر سے کیش')}{order.delivery_mode === 'platform_rider' ? tx('(rider collects)', '(رائیڈر لے گا)') : ''}</span><b>{rupees(Number(order.total_amount))}</b></div>
          <div className="flex justify-between text-ok"><span>{tx('You get (after commission)', 'آپ کو ملے گا (کمیشن کے بعد)')}</span><b>{rupees(share)}</b></div>
        </div>
      )}
      <button disabled={busy || !all} onClick={onPacked} className="mt-2 rounded-xl bg-ok px-4 py-2 font-semibold text-white disabled:opacity-50">
        {tx('Packed', 'پیک ہو گیا')}{order.delivery_mode === 'platform_rider' && !order.has_rider && !order.rider_called ? tx(', call a rider', '، رائیڈر بلائیں') : ''}
      </button>
      {!all && <span className="ml-2 text-sm text-black/50">{tx('Tick everything first', 'پہلے سب ٹک کریں')}</span>}
    </div>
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
      <input value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 4))} placeholder={tx('Customer\'s 4-digit code', 'کسٹمر کا 4 ہندسوں کا کوڈ')} className="w-56 rounded-xl border border-line px-3 py-2" />
      <button className="rounded-xl bg-ok px-4 py-2 font-semibold text-white">{tx('Deliver', 'ڈیلیور')}</button>
      {msg && <span className="text-sm text-red-700">{msg}</span>}
    </form>
  );
}

/**
 * The pharmacy changes a bill the customer already accepted (medicine not in stock, substitute, less quantity).
 * Every changed line carries a note for the customer; the customer approves or declines the new bill.
 */
function ChangeBill({ detail, onSend, onCancel }: { detail: OrderDetail; onSend: (l: ChangeLine[], note?: string) => void; onCancel: () => void }) {
  type Row = ChangeLine & { key: string; was?: string; gone?: boolean };
  const [rows, setRows] = useState<Row[]>(() => detail.items.map((i) => ({
    key: i.id, was: i.product_name, name: i.product_name, label: i.variant_label, quantity: i.quantity, unitPrice: Number(i.unit_price), note: '' })));
  const [note, setNote] = useState('');
  const set = (k: string, p: Partial<Row>) => setRows((r) => r.map((x) => (x.key === k ? { ...x, ...p } : x)));
  const kept = rows.filter((r) => !r.gone && r.name.trim() && r.quantity > 0);
  const total = kept.reduce((s, r) => s + r.unitPrice * r.quantity, 0);
  const autoNote = (r: Row) => {
    if (r.note?.trim()) return r.note.trim();
    if (r.was && r.name.trim() !== r.was) return tx(`${r.was} was not available, this instead`, `${r.was} دستیاب نہیں تھی، اس کی جگہ یہ`);
    return undefined;
  };
  const removed = rows.filter((r) => r.gone && r.was);
  return (
    <div className="mt-3 rounded-xl border border-amber-300 bg-amber-50/50 p-3">
      <p className="text-sm font-semibold">{tx('Change bill · change a medicine (substitute), quantity or price. Write a note for the customer for every change.', 'بل بدلیں · دوائی کا نام بدلیں (جگہ دوسری دوائی)، تعداد یا قیمت۔ ہر بدلاؤ پر کسٹمر کے لیے نوٹ لکھیں۔')}</p>
      <div className="mt-2 space-y-2">
        {rows.map((r) => (
          <div key={r.key} className={`grid grid-cols-12 gap-2 ${r.gone ? 'opacity-40' : ''}`}>
            <input aria-label={tx('Medicine', 'دوائی')} value={r.name} onChange={(e) => set(r.key, { name: e.target.value })} className="col-span-5 rounded-lg border border-line px-2 py-1.5" />
            <input aria-label={tx('Quantity', 'تعداد')} type="number" min={1} value={r.quantity} onChange={(e) => set(r.key, { quantity: Math.max(1, Number(e.target.value) || 1) })} className="col-span-2 rounded-lg border border-line px-2 py-1.5" />
            <input aria-label={tx('Price', 'قیمت')} type="number" min={0} value={r.unitPrice} onChange={(e) => set(r.key, { unitPrice: Math.max(0, Number(e.target.value) || 0) })} className="col-span-2 rounded-lg border border-line px-2 py-1.5" />
            <button type="button" onClick={() => set(r.key, { gone: !r.gone })} className="col-span-3 rounded-lg border border-line bg-white px-2 py-1.5 text-sm">{r.gone ? tx('Put back', 'واپس رکھیں') : tx('Not available, remove', 'نہیں ہے، ہٹائیں')}</button>
            {!r.gone && (r.was !== r.name || r.note) && (
              <input aria-label={tx('Note for the customer', 'کسٹمر کے لیے نوٹ')} placeholder={r.was && r.was !== r.name ? tx(`${r.was} was not available, this instead`, `${r.was} دستیاب نہیں تھی، اس کی جگہ یہ`) : tx('Note', 'نوٹ')}
                value={r.note} onChange={(e) => set(r.key, { note: e.target.value })} className="col-span-12 rounded-lg border border-line px-2 py-1.5 text-sm" />
            )}
          </div>
        ))}
      </div>
      <button type="button" onClick={() => setRows((r) => [...r, { key: 'new' + r.length, name: '', label: '', quantity: 1, unitPrice: 0, note: '' }])}
        className="mt-2 text-sm font-semibold text-brand">{tx('+ New medicine', '+ نئی دوائی')}</button>
      <input placeholder={tx('General note for the customer (optional)', 'کسٹمر کے لیے عام نوٹ (ضروری نہیں)')} value={note} onChange={(e) => setNote(e.target.value)} className="mt-2 w-full rounded-lg border border-line px-2 py-1.5 text-sm" />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <span className="font-semibold">{tx('Medicines:', 'دوائیاں:')} {rupees(total)}</span>
        <button type="button" disabled={!kept.length} onClick={() => onSend(
          kept.map((r) => ({ name: r.name.trim(), label: r.label, quantity: r.quantity, unitPrice: r.unitPrice, note: autoNote(r) })),
          [note.trim(), ...removed.map((r) => tx(`${r.was} was not available`, `${r.was} دستیاب نہیں تھی`))].filter(Boolean).join(' · ') || undefined)}
          className="rounded-xl bg-brand px-4 py-2 font-semibold text-white disabled:opacity-50">{tx('Send to the customer for approval', 'کسٹمر کو منظوری کے لیے بھیجیں')}</button>
        <button type="button" onClick={onCancel} className="rounded-xl border border-line px-4 py-2 font-semibold">{tx('Back', 'واپس')}</button>
      </div>
    </div>
  );
}
