'use client';
import { useEffect, useState } from 'react';
import { adminApi, rupees, STATUS_LABEL, type OrderRow, type Overview, type RiderRow } from '@/lib/admin';
import { Panel, Pill } from './ui';
import type { Tab } from './AdminApp';
import { tx } from '@/lib/lang';

export function Dashboard({ city, go }: { city: number; go: (t: Tab) => void }) {
  const [o, setO] = useState<Overview | null>(null);
  const [live, setLive] = useState<OrderRow[]>([]);
  const [riders, setRiders] = useState<RiderRow[]>([]);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const load = () =>
      Promise.all([adminApi.overview(city), adminApi.orders(city), adminApi.riders(city)])
        .then(([a, b, c]) => { setO(a); setLive(b.filter((x) => !['delivered', 'cancelled', 'rejected'].includes(x.status))); setRiders(c); setErr(null); })
        .catch((e) => setErr((e as Error).message));
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [city]);

  if (err) return <p className="rounded-xl bg-red-50 p-4 text-red-700">{err}</p>;
  if (!o) return <p className="text-black/50">{tx('Loading…', 'لوڈ ہو رہا ہے…')}</p>;

  const ocrPct = o.prescriptions.rx_today ? Math.round((o.prescriptions.ocr_confident / o.prescriptions.rx_today) * 100) : 0;
  const convPct = o.prescriptions.rx_today ? Math.round((o.prescriptions.rx_converted / o.prescriptions.rx_today) * 100) : 0;
  const maxH = Math.max(1, ...o.hourly.map((h) => h.orders));
  const codRisk = riders.filter((r) => r.cod_limit > 0 && r.cash_in_hand / r.cod_limit >= 0.8);
  const alerts = [
    o.stores.awaiting_verification > 0 && { t: tx(`${o.stores.awaiting_verification} stores waiting for verification`, `${o.stores.awaiting_verification} اسٹور تصدیق کے انتظار میں`), tab: 'stores' as Tab },
    o.riders.awaiting_verification > 0 && { t: tx(`${o.riders.awaiting_verification} riders waiting for verification`, `${o.riders.awaiting_verification} رائیڈر تصدیق کے انتظار میں`), tab: 'riders' as Tab },
    ...codRisk.map((r) => ({ t: tx(`${r.full_name} holds ${rupees(r.cash_in_hand)} cash (near the limit)`, `${r.full_name} کے پاس ${rupees(r.cash_in_hand)} کیش (حد کے قریب)`), tab: 'riders' as Tab })),
  ].filter(Boolean) as { t: string; tab: Tab }[];

  const kpis = [
    { l: tx('Orders today', 'آج کے آرڈرز'), v: String(o.orders.orders_today), s: tx(`${o.orders.delivered_today} delivered`, `${o.orders.delivered_today} ڈیلیور ہو چکے`) },
    { l: tx('Running now', 'ابھی چل رہے'), v: String(o.orders.live_orders), s: tx(`${o.orders.cancelled_today} cancelled`, `${o.orders.cancelled_today} منسوخ`) },
    { l: tx('Sales (delivered)', 'سیل (ڈیلیور شدہ)'), v: rupees(o.orders.gmv_today), s: tx(`Commission ${rupees(o.orders.commission_today)}`, `کمیشن ${rupees(o.orders.commission_today)}`) },
    { l: tx('Delivery time', 'ڈیلیوری کا وقت'), v: tx(`${Math.round(o.orders.avg_delivery_min)} min`, `${Math.round(o.orders.avg_delivery_min)} منٹ`), s: tx('order to door, average', 'آرڈر سے گھر تک، اوسط') },
    { l: tx('Riders online', 'آن لائن رائیڈرز'), v: String(o.riders.online), s: tx(`${o.riders.busy} on an order`, `${o.riders.busy} آرڈر پر`) },
    { l: tx('AI read clearly', 'AI نے صاف پڑھا'), v: `${ocrPct}%`, s: tx(`${o.prescriptions.rx_today} prescriptions, ${o.prescriptions.ocr_failed} unreadable`, `${o.prescriptions.rx_today} نسخے، ${o.prescriptions.ocr_failed} پڑھ نہیں سکا`) },
    { l: tx('Prescription to order', 'نسخے سے آرڈر'), v: `${convPct}%`, s: tx(`${o.prescriptions.rx_expired} expired unanswered`, `${o.prescriptions.rx_expired} بغیر جواب ختم`) },
    { l: tx('Stores open', 'کھلے اسٹورز'), v: String(o.stores.open), s: tx('verified', 'تصدیق شدہ') },
  ];

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-3xl font-extrabold tracking-tight md:text-4xl">{tx('Today', 'آج')} {o.orders.orders_today} {tx('orders,', 'آرڈرز،')} {rupees(o.orders.gmv_today)} {tx('in sales', 'کی سیل')}</h1>
        <p className="mt-1 text-black/55">{tx('Multan · refreshes every 15 seconds', 'ملتان · ہر 15 سیکنڈ تازہ')}</p>
      </header>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map((k) => (
          <div key={k.l} className="rounded-2xl border border-line bg-white p-4">
            <div className="text-sm text-black/55">{k.l}</div>
            <div className="mt-1 whitespace-nowrap text-[clamp(22px,2.4vw,30px)] font-extrabold tracking-tight">{k.v}</div>
            <div className="text-[13px] text-black/50">{k.s}</div>
          </div>
        ))}
      </div>

      <div className="grid gap-4 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Panel title={tx('Orders per hour', 'ہر گھنٹے کے آرڈرز')}>
          <div className="flex h-56 items-end gap-1.5 border-b border-line pb-1">
            {o.hourly.map((h) => (
              <div key={h.hour} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1">
                <span className="text-[13px] font-semibold">{h.orders}</span>
                <div className="w-full rounded-t-md bg-brand" style={{ height: `${(h.orders / maxH) * 180}px` }} />
              </div>
            ))}
          </div>
          <div className="mt-1 flex gap-1.5">
            {o.hourly.map((h) => <span key={h.hour} className="min-w-0 flex-1 text-center text-[13px] text-black/50">{h.hour % 12 || 12}{h.hour < 12 ? 'am' : 'pm'}</span>)}
          </div>
        </Panel>

        <Panel title={tx('Needs attention', 'توجہ چاہیے')}>
          {alerts.length === 0 ? <p className="text-black/50">{tx('All good.', 'سب ٹھیک ہے۔')}</p> : (
            <ul className="space-y-2">
              {alerts.map((a, i) => (
                <li key={i}>
                  <button onClick={() => go(a.tab)} className="flex w-full items-center justify-between gap-3 rounded-xl bg-warnbg px-3 py-2.5 text-left text-warn">
                    <span className="font-semibold">{a.t}</span><span aria-hidden>›</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>

      <Panel title={tx(`Orders running now (${live.length})`, `ابھی چل رہے آرڈرز (${live.length})`)} right={<button onClick={() => go('orders')} className="text-sm font-semibold text-brand">{tx('All orders ›', 'سب آرڈرز ›')}</button>}>
        {live.length === 0 ? <p className="text-black/50">{tx('No orders running.', 'کوئی آرڈر نہیں چل رہا۔')}</p> : (
          <ul className="grid gap-2 [grid-template-columns:repeat(auto-fill,minmax(240px,1fr))]">
            {live.slice(0, 8).map((x) => (
              <li key={x.id} className="rounded-xl border border-line p-3">
                <div className="flex justify-between gap-2"><b>{x.order_number}</b><Pill tone="brand">{STATUS_LABEL[x.status] ?? x.status}</Pill></div>
                <div className="mt-1 text-sm text-black/60">{x.store_name}{x.rider_name ? ` · ${x.rider_name}` : ''}</div>
                <div className="text-sm font-semibold">{rupees(x.total_amount)} · {x.payment_method}</div>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
