'use client';
import { useEffect, useState } from 'react';
import { adminApi, rupees, type RiderRow } from '@/lib/admin';
import { Panel, Pill, Table, td } from './ui';

export function Riders({ city }: { city: number }) {
  const [rows, setRows] = useState<RiderRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => adminApi.riders(city).then(setRows).catch((e) => setErr((e as Error).message));
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [city]); // eslint-disable-line react-hooks/exhaustive-deps

  const flip = async (r: RiderRow) => {
    try { await adminApi.verifyRider(r.id, !r.is_verified); await load(); } catch (e) { setErr((e as Error).message); }
  };
  const cash = (rows ?? []).reduce((a, r) => a + r.cash_in_hand, 0);

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-extrabold tracking-tight">Riders: {(rows ?? []).filter((r) => r.is_online).length} online, {rupees(cash)} cash un ke paas</h1>
      <p className="max-w-[70ch] text-black/60">Laal bar wale rider ki jeb mein cash hadd ke qareeb hai: un se office mein jama karwayein. Ghair-tasdeeq rider ko order nahi milte.</p>
      {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      <Panel>
        {!rows ? <p className="text-black/50">Load ho raha hai…</p> : (
          <Table head={['Rider', 'Qisam', 'Haal', 'Aaj deliver', 'Jeb mein cash', 'Rating', '']}>
            {rows.map((r) => {
              const pct = r.cod_limit ? Math.min(100, (r.cash_in_hand / r.cod_limit) * 100) : 0;
              return (
                <tr key={r.id}>
                  <td className={`${td} font-semibold`}>{r.full_name ?? '—'}<div className="text-sm font-normal text-black/50">{r.phone}</div></td>
                  <td className={td}>{r.rider_type === 'store' ? 'Store ka' : 'SAB KUCH'} · {r.vehicle_type}</td>
                  <td className={td}>{!r.is_verified ? <Pill tone="warn">Tasdeeq baqi</Pill> : r.is_online ? (r.is_busy ? <Pill tone="brand">Order par</Pill> : <Pill tone="ok">Free</Pill>) : <Pill>Offline</Pill>}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.delivered_today}</td>
                  <td className={`${td} min-w-[170px]`}>
                    <div className="flex justify-between text-sm"><span className="font-semibold tabular-nums">{rupees(r.cash_in_hand)}</span><span className="text-black/45">/ {rupees(r.cod_limit)}</span></div>
                    <div className="mt-1 h-2 rounded-full bg-line"><div className={`h-2 rounded-full ${pct >= 80 ? 'bg-red-600' : 'bg-ok'}`} style={{ width: `${pct}%` }} /></div>
                  </td>
                  <td className={td}>{r.rating_avg ? `★ ${r.rating_avg.toFixed(1)}` : 'naya'}</td>
                  <td className={`${td} text-right`}>
                    <button onClick={() => flip(r)} className={`h-10 whitespace-nowrap rounded-xl px-3 text-sm font-semibold ${r.is_verified ? 'border border-line' : 'bg-ok text-white'}`}>
                      {r.is_verified ? 'Rok dein' : 'Tasdeeq karein'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </Table>
        )}
      </Panel>
    </div>
  );
}
