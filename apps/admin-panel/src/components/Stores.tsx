'use client';
import { useEffect, useState } from 'react';
import { adminApi, type StoreRow } from '@/lib/admin';
import { Panel, Pill, Table, td } from './ui';
import { tx } from '@/lib/lang';

export function Stores({ city }: { city: number }) {
  const [rows, setRows] = useState<StoreRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => adminApi.stores(city).then(setRows).catch((e) => setErr((e as Error).message));
  useEffect(() => { load(); }, [city]); // eslint-disable-line react-hooks/exhaustive-deps

  const flip = async (s: StoreRow) => {
    try { await adminApi.verifyStore(s.id, !s.is_verified); await load(); } catch (e) { setErr((e as Error).message); }
  };
  const waiting = (rows ?? []).filter((s) => !s.is_verified).length;

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-extrabold tracking-tight">{tx('Stores', 'اسٹورز')} {waiting > 0 && <span className="text-warn">· {waiting} {tx('awaiting verification', 'تصدیق باقی')}</span>}</h1>
      <p className="max-w-[70ch] text-black/60">{tx('Verify a pharmacy once its drug licence is checked and at least one registered pharmacist is linked. Unverified stores are not sent prescriptions.', 'فارمیسی کی تب تصدیق کریں جب ڈرگ لائسنس چیک ہو جائے اور کم از کم ایک رجسٹرڈ فارماسسٹ جڑا ہو۔ غیر تصدیق شدہ اسٹور کو نسخے نہیں بھیجے جاتے۔')}</p>
      {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      <Panel>
        {!rows ? <p className="text-black/50">{tx('Loading…', 'لوڈ ہو رہا ہے…')}</p> : (
          <Table head={[tx('Store', 'اسٹور'), tx('Area', 'علاقہ'), tx('Licence', 'لائسنس'), tx('Pharmacist', 'فارماسسٹ'), tx('Rating', 'ریٹنگ'), tx('Status', 'حال'), '']}>
            {rows.map((s) => (
              <tr key={s.id}>
                <td className={`${td} font-semibold`}>{s.store_name}<div className="text-sm font-normal text-black/50">{s.phone}</div></td>
                <td className={td}>{s.address}</td>
                <td className={`${td} whitespace-nowrap`}>{s.license_or_reg_no ?? '—'}<div className="text-sm text-black/50">{s.license_expiry ? tx(`expires ${s.license_expiry}`, `میعاد ${s.license_expiry}`) : ''}</div></td>
                <td className={td}>{s.pharmacists > 0 ? <Pill tone="ok">{s.pharmacists}</Pill> : <Pill tone="bad">{tx('none', 'کوئی نہیں')}</Pill>}</td>
                <td className={td}>{s.rating_avg ? `★ ${s.rating_avg.toFixed(1)}` : 'naya'}</td>
                <td className={td}>{s.is_verified ? (s.is_open ? <Pill tone="ok">{tx('Open', 'کھلا')}</Pill> : <Pill>{tx('Closed', 'بند')}</Pill>) : <Pill tone="warn">{tx('Verification pending', 'تصدیق باقی')}</Pill>}</td>
                <td className={`${td} text-right`}>
                  <button onClick={() => flip(s)} disabled={!s.is_verified && s.pharmacists === 0}
                    title={!s.is_verified && s.pharmacists === 0 ? tx('Register a pharmacist first', 'پہلے فارماسسٹ رجسٹر کریں') : undefined}
                    className={`h-10 whitespace-nowrap rounded-xl px-3 text-sm font-semibold disabled:opacity-40 ${s.is_verified ? 'border border-line' : 'bg-ok text-white'}`}>
                    {s.is_verified ? tx('Undo verification', 'تصدیق واپس') : tx('Verify', 'تصدیق کریں')}
                  </button>
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
    </div>
  );
}
