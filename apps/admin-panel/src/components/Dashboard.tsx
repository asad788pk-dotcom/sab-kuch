'use client';
import { useEffect, useState } from 'react';
import { adminApi, rupees, STATUS_LABEL, type OrderRow, type Overview, type RiderRow } from '@/lib/admin';
import { Panel, Pill } from './ui';
import type { Tab } from './AdminApp';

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
  if (!o) return <p className="text-black/50">Load ho raha hai…</p>;

  const ocrPct = o.prescriptions.rx_today ? Math.round((o.prescriptions.ocr_confident / o.prescriptions.rx_today) * 100) : 0;
  const convPct = o.prescriptions.rx_today ? Math.round((o.prescriptions.rx_converted / o.prescriptions.rx_today) * 100) : 0;
  const maxH = Math.max(1, ...o.hourly.map((h) => h.orders));
  const codRisk = riders.filter((r) => r.cod_limit > 0 && r.cash_in_hand / r.cod_limit >= 0.8);
  const alerts = [
    o.stores.awaiting_verification > 0 && { t: `${o.stores.awaiting_verification} store tasdeeq ke intezar mein`, tab: 'stores' as Tab },
    o.riders.awaiting_verification > 0 && { t: `${o.riders.awaiting_verification} rider tasdeeq ke intezar mein`, tab: 'riders' as Tab },
    ...codRisk.map((r) => ({ t: `${r.full_name} ke paas ${rupees(r.cash_in_hand)} cash (hadd ke qareeb)`, tab: 'riders' as Tab })),
  ].filter(Boolean) as { t: string; tab: Tab }[];

  const kpis = [
    { l: 'Orders aaj', v: String(o.orders.orders_today), s: `${o.orders.delivered_today} deliver ho chukay` },
    { l: 'Abhi chal rahe', v: String(o.orders.live_orders), s: `${o.orders.cancelled_today} cancel` },
    { l: 'Sale (delivered)', v: rupees(o.orders.gmv_today), s: `Commission ${rupees(o.orders.commission_today)}` },
    { l: 'Delivery ka waqt', v: `${Math.round(o.orders.avg_delivery_min)} min`, s: 'order se ghar tak, ausat' },
    { l: 'Riders online', v: String(o.riders.online), s: `${o.riders.busy} order par` },
    { l: 'AI ne saaf parha', v: `${ocrPct}%`, s: `${o.prescriptions.rx_today} nuskhay, ${o.prescriptions.ocr_failed} parh nahi saka` },
    { l: 'Nuskha se order', v: `${convPct}%`, s: `${o.prescriptions.rx_expired} bina jawab expire` },
    { l: 'Stores khulay', v: String(o.stores.open), s: 'tasdeeq shuda' },
  ];

  return (
    <div className="space-y-5">
      <header>
        <h1 className="text-3xl font-extrabold tracking-tight md:text-4xl">Aaj {o.orders.orders_today} orders, {rupees(o.orders.gmv_today)} ki sale</h1>
        <p className="mt-1 text-black/55">Multan · har 15 second taaza</p>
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
        <Panel title="Har ghantay ke orders">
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

        <Panel title="Tawajjo chahiye">
          {alerts.length === 0 ? <p className="text-black/50">Sab theek hai.</p> : (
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

      <Panel title={`Abhi chal rahe orders (${live.length})`} right={<button onClick={() => go('orders')} className="text-sm font-semibold text-brand">Sab orders ›</button>}>
        {live.length === 0 ? <p className="text-black/50">Koi order nahi chal raha.</p> : (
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
