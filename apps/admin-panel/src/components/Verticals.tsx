'use client';
import { useEffect, useState } from 'react';
import { adminApi, type VerticalRow } from '@/lib/admin';
import { Panel, Pill, Toggle } from './ui';

/** Turn a whole business line on or off for the city. Customers' home screens follow within a minute. */
export function Verticals({ city }: { city: number }) {
  const [rows, setRows] = useState<VerticalRow[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<VerticalRow | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [rateFor, setRateFor] = useState<VerticalRow | null>(null);
  const [rateText, setRateText] = useState('');

  const load = () => adminApi.verticals(city).then(setRows).catch((e) => setErr((e as Error).message));
  useEffect(() => { load(); }, [city]); // eslint-disable-line react-hooks/exhaustive-deps

  async function apply(v: VerticalRow) {
    setConfirm(null);
    setBusy(v.id);
    try {
      await adminApi.toggleVertical(city, v.id, !v.city_active);
      await load();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  async function saveRate(v: VerticalRow, useDefault: boolean) {
    const n = Number(rateText.trim());
    if (!useDefault && !(rateText.trim() !== '' && n >= 0 && n <= 50)) { setErr('Commission 0 se 50 ke darmiyan likhein, jaise 5 ya 8.5'); return; }
    setRateFor(null);
    setBusy(v.id);
    try {
      await adminApi.setVerticalCommission(city, v.id, !!v.city_active, useDefault ? null : Math.round(n * 100) / 100);
      await load();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-extrabold tracking-tight">Khaanay: Multan mein kya khula hai</h1>
      <p className="max-w-[70ch] text-black/60">Yahan se poora business on ya off hota hai. Off khaana customer app mein &quot;Jald aa raha hai&quot; dikhata hai aur us ke stores ko orders nahi aate. Har tabdeeli audit log mein likhi jati hai.</p>
      {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(260px,1fr))]">
        {(rows ?? []).map((v) => (
          <Panel key={v.id}>
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-xl font-bold">{v.name}</div>
                <div className="mt-1">{v.city_active ? <Pill tone="ok">Khula hai</Pill> : <Pill>Band</Pill>}</div>
              </div>
              <Toggle on={!!v.city_active} disabled={busy === v.id} label={`${v.name} on/off`} onChange={() => setConfirm(v)} />
            </div>
            <dl className="mt-4 space-y-1 text-[15px]">
              <div className="flex justify-between"><dt className="text-black/55">Talaash ka daira</dt><dd>{((v.search_radius_m ?? 3000) / 1000).toFixed(1)} km</dd></div>
              <div className="flex items-center justify-between gap-2"><dt className="text-black/55">Commission</dt>
                <dd className="flex items-center gap-2">
                  {Number(v.commission_rate ?? v.default_commission_rate)}%
                  {v.commission_rate == null && <span className="text-sm text-black/45">(default)</span>}
                  <button disabled={busy === v.id} onClick={() => { setErr(null); setRateText(String(Number(v.commission_rate ?? v.default_commission_rate))); setRateFor(v); }}
                    className="rounded-lg border border-line px-2 py-0.5 text-sm font-semibold">Badlein</button>
                </dd></div>
              <div className="flex justify-between"><dt className="text-black/55">Shuru hua</dt><dd>{v.launched_at ? new Date(v.launched_at).toLocaleDateString('en-PK') : 'abhi nahi'}</dd></div>
            </dl>
          </Panel>
        ))}
      </div>
      {rateFor && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5">
            <h2 className="text-xl font-bold">{rateFor.name}: Multan ka commission</h2>
            <p className="mt-2 text-black/65">
              Har order ki dawaiyon/saman ki qeemat ka kitna feesad platform ka hoga. Sirf naye orders par lagega: pehle se lage orders apna commission rakhte hain.
              Default {Number(rateFor.default_commission_rate)}% hai.
            </p>
            <label className="mt-4 block font-semibold" htmlFor="rate">Commission %</label>
            <input id="rate" inputMode="decimal" value={rateText} onChange={(e) => setRateText(e.target.value)}
              className="mt-1 h-11 w-full rounded-xl border border-line px-3" />
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button onClick={() => setRateFor(null)} className="h-11 rounded-xl border border-line px-4 font-semibold">Wapas</button>
              <button onClick={() => saveRate(rateFor, true)} className="h-11 rounded-xl border border-line px-4 font-semibold">Default par wapas</button>
              <button onClick={() => saveRate(rateFor, false)} className="h-11 rounded-xl bg-plum px-4 font-bold text-white">Mehfooz karein</button>
            </div>
          </div>
        </div>
      )}
      {confirm && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-5">
            <h2 className="text-xl font-bold">{confirm.name} {confirm.city_active ? 'band' : 'shuru'} karein?</h2>
            <p className="mt-2 text-black/65">
              {confirm.city_active
                ? `Multan ke customers ko ${confirm.name} nazar aana band ho jayega. Chal rahe orders poore honge.`
                : `Multan ke sab customers ko ${confirm.name} foran nazar aane lagega. Pehle yaqeen kar lein ke stores aur riders tayyar hain.`}
            </p>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button onClick={() => setConfirm(null)} className="h-11 rounded-xl border border-line px-4 font-semibold">Wapas</button>
              <button onClick={() => apply(confirm)} className={`h-11 rounded-xl px-4 font-bold text-white ${confirm.city_active ? 'bg-red-600' : 'bg-ok'}`}>
                Haan, {confirm.city_active ? 'band' : 'shuru'} karein
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
