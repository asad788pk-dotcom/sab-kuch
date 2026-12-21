'use client';
import { useEffect, useState } from 'react';
import { adminApi, rupees, type RiderRow } from '@/lib/admin';
import { Panel, Pill, Table, td } from './ui';
import { tx } from '@/lib/lang';

/** "12 sec pehle" from the last GPS point: stays fresh while the phone is locked if background GPS works. */
function ago(at: string | null): { text: string; fresh: boolean } {
  if (!at) return { text: tx('Not yet', 'ابھی تک نہیں'), fresh: false };
  const s = Math.max(0, Math.round((Date.now() - new Date(at).getTime()) / 1000));
  const text = s < 60 ? tx(`${s} sec ago`, `${s} سیکنڈ پہلے`) : s < 3600 ? tx(`${Math.floor(s / 60)} min ago`, `${Math.floor(s / 60)} منٹ پہلے`) : tx(`${Math.floor(s / 3600)} hours ago`, `${Math.floor(s / 3600)} گھنٹے پہلے`);
  return { text, fresh: s < 60 };
}

export function Riders({ city }: { city: number }) {
  const [rows, setRows] = useState<RiderRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => adminApi.riders(city).then(setRows).catch((e) => setErr((e as Error).message));
  useEffect(() => { load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, [city]); // eslint-disable-line react-hooks/exhaustive-deps

  const flip = async (r: RiderRow) => {
    try { await adminApi.verifyRider(r.id, !r.is_verified); await load(); } catch (e) { setErr((e as Error).message); }
  };
  const cash = (rows ?? []).reduce((a, r) => a + r.cash_in_hand, 0);

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-extrabold tracking-tight">{tx('Riders:', 'رائیڈرز:')} {(rows ?? []).filter((r) => r.is_online).length} {tx('online,', 'آن لائن،')} {rupees(cash)} {tx('cash with them', 'کیش ان کے پاس')}</h1>
      <p className="max-w-[70ch] text-black/60">{tx('Riders with a red bar hold cash near their limit: have them deposit it at the office. Unverified riders get no orders.', 'لال بار والے رائیڈر کی جیب میں کیش حد کے قریب ہے: ان سے دفتر میں جمع کروائیں۔ غیر تصدیق شدہ رائیڈر کو آرڈر نہیں ملتے۔')}</p>
      {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      <Panel>
        {!rows ? <p className="text-black/50">{tx('Loading…', 'لوڈ ہو رہا ہے…')}</p> : (
          <Table head={[tx('Rider', 'رائیڈر'), tx('Type', 'قسم'), tx('Status', 'حال'), tx('Last GPS', 'آخری GPS'), tx('Delivered today', 'آج ڈیلیور'), tx('Cash / balance', 'کیش / بیلنس'), tx('Rating', 'ریٹنگ'), '']}>
            {rows.map((r) => {
              const pct = r.cod_limit ? Math.min(100, (r.cash_in_hand / r.cod_limit) * 100) : 0;
              return (
                <tr key={r.id}>
                  <td className={`${td} font-semibold`}>{r.full_name ?? '—'}<div className="text-sm font-normal text-black/50">{r.phone}</div></td>
                  <td className={td}>{r.rider_type === 'store' ? tx('Store\'s own', 'اسٹور کا') : 'SAB KUCH'} · {r.vehicle_type}</td>
                  <td className={td}>{!r.is_verified ? <Pill tone="warn">{tx('Verification pending', 'تصدیق باقی')}</Pill> : r.is_online ? (r.is_busy ? <Pill tone="brand">{tx('On an order', 'آرڈر پر')}</Pill> : <Pill tone="ok">{tx('Free', 'فارغ')}</Pill>) : <Pill>{tx('Offline', 'آف لائن')}</Pill>}</td>
                  <td className={`${td} whitespace-nowrap text-sm`}>
                    {(() => { const a = ago(r.location_updated_at); return <span className={a.fresh ? 'font-semibold text-ok' : 'text-black/50'}>{a.text}</span>; })()}
                    {r.lat != null && r.lng != null && (
                      <a className="block text-brand underline" target="_blank" rel="noreferrer"
                        href={`https://www.openstreetmap.org/?mlat=${r.lat}&mlon=${r.lng}#map=17/${r.lat}/${r.lng}`}>{tx('On map', 'نقشے پر')}</a>
                    )}
                  </td>
                  <td className={`${td} text-right tabular-nums`}>{r.delivered_today}</td>
                  <td className={`${td} min-w-[170px]`}>
                    {r.money_mode === 'advance' ? (
                      <div className="text-sm">
                        <span className="rounded-full bg-brand/10 px-2 py-0.5 text-[12px] font-bold text-brand">{tx('Advance', 'پیشگی')}</span>
                        <span className={`ml-2 font-semibold tabular-nums ${(r.balance ?? 0) < (r.min_balance ?? 0) ? 'text-red-700' : ''}`}>{rupees(r.balance ?? 0)}</span>
                        <span className="text-black/45"> / {tx('min', 'کم از کم')} {rupees(r.min_balance ?? 0)}</span>
                      </div>
                    ) : <>
                    <div className="flex justify-between text-sm"><span className="font-semibold tabular-nums">{rupees(r.cash_in_hand)}</span><span className="text-black/45">/ {rupees(r.cod_limit)}</span></div>
                    <div className="mt-1 h-2 rounded-full bg-line"><div className={`h-2 rounded-full ${pct >= 80 ? 'bg-red-600' : 'bg-ok'}`} style={{ width: `${pct}%` }} /></div>
                    </>}
                  </td>
                  <td className={td}>{r.rating_avg ? `★ ${r.rating_avg.toFixed(1)}` : 'naya'}</td>
                  <td className={`${td} text-right`}>
                    <button onClick={() => flip(r)} className={`h-10 whitespace-nowrap rounded-xl px-3 text-sm font-semibold ${r.is_verified ? 'border border-line' : 'bg-ok text-white'}`}>
                      {r.is_verified ? tx('Suspend', 'روک دیں') : tx('Verify', 'تصدیق کریں')}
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
