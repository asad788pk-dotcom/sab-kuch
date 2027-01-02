'use client';
import { useEffect, useState } from 'react';
import { adminApi, rupees, type RiderRow } from '@/lib/admin';
import { Panel, Pill, Table, td } from './ui';
import { tx } from '@/lib/lang';
import { api, DEMO, hasPerm } from '@/lib/api';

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

  // Pilot switch: SAB KUCH riders on/off. Off = every shop delivers with its own rider.
  const [sw, setSw] = useState<{ platformRiders: boolean; waitingForRider: number } | null>(null);
  const [swBusy, setSwBusy] = useState(false);
  useEffect(() => { if (!DEMO) api<{ platformRiders: boolean; waitingForRider: number }>('/admin/delivery-settings').then(setSw).catch(() => {}); }, []);
  const flipRiders = async () => {
    if (!sw) return;
    const on = !sw.platformRiders;
    if (!confirm(on ? tx('Turn SAB KUCH riders ON? New orders will again be offered to SAB KUCH riders.', 'SAB KUCH رائیڈر چالو کریں؟ نئے آرڈر پھر SAB KUCH رائیڈرز کو جائیں گے۔')
                    : tx('Turn SAB KUCH riders OFF? Every shop will deliver its orders with its own rider.', 'SAB KUCH رائیڈر بند کریں؟ ہر دکان اپنے آرڈر اپنے رائیڈر سے خود پہنچائے گی۔'))) return;
    setSwBusy(true);
    try { await api('/admin/delivery-settings', { method: 'PUT', body: JSON.stringify({ platformRiders: on }) }); setSw({ ...sw, platformRiders: on }); }
    catch (e) { setErr((e as Error).message); } finally { setSwBusy(false); }
  };

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-extrabold tracking-tight">{tx('Riders:', 'رائیڈرز:')} {(rows ?? []).filter((r) => r.is_online).length} {tx('online,', 'آن لائن،')} {rupees(cash)} {tx('cash with them', 'کیش ان کے پاس')}</h1>
      <p className="max-w-[70ch] text-black/60">{tx('Riders with a red bar hold cash near their limit: have them deposit it at the office. Unverified riders get no orders.', 'لال بار والے رائیڈر کی جیب میں کیش حد کے قریب ہے: ان سے دفتر میں جمع کروائیں۔ غیر تصدیق شدہ رائیڈر کو آرڈر نہیں ملتے۔')}</p>
      {sw && (
        <div className={`rounded-2xl border p-4 ${sw.platformRiders ? 'border-line bg-white' : 'border-amber-300 bg-amber-50'}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="text-lg font-bold">{sw.platformRiders ? tx('SAB KUCH riders: ON', 'SAB KUCH رائیڈر: چالو') : tx('SAB KUCH riders: OFF (each shop delivers itself)', 'SAB KUCH رائیڈر: بند (ہر دکان اپنی ڈیلیوری خود کرے)')}</div>
              <p className="max-w-[70ch] text-sm text-black/60">{sw.platformRiders
                ? tx('Orders from shops without their own riders go to SAB KUCH riders.', 'جن دکانوں کے اپنے رائیڈر نہیں، ان کے آرڈر SAB KUCH رائیڈرز کو جاتے ہیں۔')
                : tx('No order goes to SAB KUCH riders. The shop packs, sends its own rider, and enters the customer\'s 4-digit code in its panel.', 'کوئی آرڈر SAB KUCH رائیڈر کو نہیں جاتا۔ دکان پیک کر کے اپنا رائیڈر بھیجتی ہے اور کسٹمر کا 4 ہندسوں کا کوڈ اپنے پینل میں لکھتی ہے۔')}</p>
            </div>
            {hasPerm('settings.manage') && (
              <button disabled={swBusy} onClick={flipRiders} className={`h-11 rounded-xl px-4 font-semibold text-white ${sw.platformRiders ? 'bg-amber-600' : 'bg-ok'} disabled:opacity-50`}>
                {sw.platformRiders ? tx('Turn riders off', 'رائیڈر بند کریں') : tx('Turn riders on', 'رائیڈر چالو کریں')}
              </button>
            )}
          </div>
        </div>
      )}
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
