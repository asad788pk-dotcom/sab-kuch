'use client';
import { Fragment, useEffect, useState } from 'react';
import { adminApi, RX_STATUS, type RxReachStore, type RxRow } from '@/lib/admin';
import { Panel, Pill, Table, td } from './ui';
import { tx } from '@/lib/lang';

const tone = (s: string) => (s === 'accepted' ? 'ok' : s === 'expired' || s === 'cancelled' ? 'bad' : s === 'quoted' ? 'ok' : 'brand') as 'ok' | 'bad' | 'brand';
const time = (iso: string) => new Date(iso).toLocaleString('en-PK', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const KIND: Record<string, string> = { prescription: tx('Prescription photo', 'نسخے کی تصویر'), medicine_list: tx('Typed list', 'لکھی فہرست'), medicine_photo: tx('Box photo', 'ڈبے کی تصویر') };

/**
 * Every prescription of the last 2 days, also the ones that never became an order.
 * "Kis ko gaya?" shows each store with the reason it did or did not get it.
 */
export function Prescriptions({ city }: { city: number }) {
  const [rows, setRows] = useState<RxRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [reach, setReach] = useState<RxReachStore[] | null>(null);

  useEffect(() => {
    const load = () => adminApi.prescriptions(city).then((r) => { setRows(r); setErr(null); }).catch((e) => setErr((e as Error).message));
    load();
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, [city]);

  useEffect(() => {
    setReach(null);
    if (!open) return;
    const load = () => adminApi.rxReach(open).then((r) => setReach(r.stores)).catch((e) => setErr((e as Error).message));
    load();
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, [open]);

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-extrabold tracking-tight">{tx('Prescriptions', 'نسخے')}</h1>
      <p className="text-black/60">{tx('Prescriptions from the last 2 days. An order is made only when the customer accepts a pharmacy\'s price. Press "Sent to whom?" to see each shop and why it wasn\'t reached.', 'پچھلے 2 دن کے نسخے۔ آرڈر صرف تب بنتا ہے جب کسٹمر کسی فارمیسی کی قیمت قبول کرے۔ "کس کو گیا؟" دبائیں: ہر دکان اور اس تک نہ پہنچنے کی وجہ نظر آئے گی۔')}</p>
      {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      <Panel>
        {!rows ? <p className="text-black/50">{tx('Loading…', 'لوڈ ہو رہا ہے…')}</p> : rows.length === 0 ? <p className="text-black/50">{tx('No prescriptions in the last 2 days.', 'پچھلے 2 دن میں کوئی نسخہ نہیں آیا۔')}</p> : (
          <Table head={[tx('Time', 'وقت'), tx('Customer', 'کسٹمر'), tx('Type', 'قسم'), tx('Status', 'حال'), tx('Pharmacies', 'فارمیسیاں'), tx('Prices', 'قیمتیں'), tx('Order', 'آرڈر'), '']}>
            {rows.map((r) => (
              <Fragment key={r.id}>
                <tr>
                  <td className={`${td} whitespace-nowrap`}>{time(r.created_at)}</td>
                  <td className={td}>{r.customer_name ?? '—'}<div className="text-sm text-black/50">{r.customer_phone}</div></td>
                  <td className={td}>{KIND[r.kind] ?? r.kind}{r.lines ? <div className="text-sm text-black/50">{r.lines} {tx('medicines', 'دوائیاں')}</div> : null}</td>
                  <td className={td}><Pill tone={tone(r.status)}>{RX_STATUS[r.status] ?? r.status}</Pill></td>
                  <td className={td}>{r.sent_to}{r.sent_to_names && <div className="max-w-[260px] text-sm text-black/50">{r.sent_to_names}</div>}</td>
                  <td className={`${td} tabular-nums`}>{r.quotes}</td>
                  <td className={td}>{r.order_number ?? '—'}</td>
                  <td className={td}>
                    <button onClick={() => setOpen(open === r.id ? null : r.id)} className="h-9 whitespace-nowrap rounded-full border border-line px-3 text-sm font-semibold">
                      {open === r.id ? tx('Close', 'بند کریں') : tx('Sent to whom?', 'کس کو گیا؟')}
                    </button>
                  </td>
                </tr>
                {open === r.id && (
                  <tr><td colSpan={8} className="border-b border-line bg-black/[0.02] p-3">
                    {!reach ? <p className="text-black/50">{tx('Loading…', 'لوڈ ہو رہا ہے…')}</p> : reach.length === 0 ? <p className="text-black/50">{tx('No shops in this city.', 'اس شہر میں کوئی دکان نہیں۔')}</p> : (
                      <ul className="space-y-1.5">
                        {reach.map((s) => (
                          <li key={s.id} className="flex flex-wrap items-center gap-2">
                            <Pill tone={s.got ? 'ok' : 'bad'}>{s.got ? tx('Reached', 'ملا') : tx('Not reached', 'نہیں ملا')}</Pill>
                            <b>{s.store_name}</b>
                            <span className="text-sm text-black/50">{(s.distance_m / 1000).toFixed(1)} {tx('km away · area', 'کلومیٹر دور · علاقہ')} {(s.service_radius_m / 1000).toFixed(1)} {tx('km', 'کلومیٹر')}</span>
                            <span className="text-sm">{s.reason}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </td></tr>
                )}
              </Fragment>
            ))}
          </Table>
        )}
      </Panel>
    </div>
  );
}
