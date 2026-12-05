'use client';
import { useEffect, useState } from 'react';
import { adminApi, type StoreRow } from '@/lib/admin';
import { Panel, Pill, Table, td } from './ui';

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
      <h1 className="text-3xl font-extrabold tracking-tight">Stores {waiting > 0 && <span className="text-warn">· {waiting} tasdeeq baqi</span>}</h1>
      <p className="max-w-[70ch] text-black/60">Pharmacy ko tab tasdeeq karein jab drug licence check ho jaye aur kam az kam aik registered pharmacist juda ho. Ghair-tasdeeq store ko nuskhay nahi bheje jate.</p>
      {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      <Panel>
        {!rows ? <p className="text-black/50">Load ho raha hai…</p> : (
          <Table head={['Store', 'Ilaqa', 'Licence', 'Pharmacist', 'Rating', 'Haal', '']}>
            {rows.map((s) => (
              <tr key={s.id}>
                <td className={`${td} font-semibold`}>{s.store_name}<div className="text-sm font-normal text-black/50">{s.phone}</div></td>
                <td className={td}>{s.address}</td>
                <td className={`${td} whitespace-nowrap`}>{s.license_or_reg_no ?? '—'}<div className="text-sm text-black/50">{s.license_expiry ? `muddat ${s.license_expiry}` : ''}</div></td>
                <td className={td}>{s.pharmacists > 0 ? <Pill tone="ok">{s.pharmacists}</Pill> : <Pill tone="bad">koi nahi</Pill>}</td>
                <td className={td}>{s.rating_avg ? `★ ${s.rating_avg.toFixed(1)}` : 'naya'}</td>
                <td className={td}>{s.is_verified ? (s.is_open ? <Pill tone="ok">Khula</Pill> : <Pill>Band</Pill>) : <Pill tone="warn">Tasdeeq baqi</Pill>}</td>
                <td className={`${td} text-right`}>
                  <button onClick={() => flip(s)} disabled={!s.is_verified && s.pharmacists === 0}
                    title={!s.is_verified && s.pharmacists === 0 ? 'Pehle pharmacist register karein' : undefined}
                    className={`h-10 whitespace-nowrap rounded-xl px-3 text-sm font-semibold disabled:opacity-40 ${s.is_verified ? 'border border-line' : 'bg-ok text-white'}`}>
                    {s.is_verified ? 'Tasdeeq wapas' : 'Tasdeeq karein'}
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
