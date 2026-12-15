'use client';
import { SignupBadge } from './BankBox';
import { useEffect, useState } from 'react';
import { adminApi, type CustomerRow } from '@/lib/admin';
import { Panel, Pill, Table, td } from './ui';

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-PK', { dateStyle: 'medium' }) : '—');

/** Customers who signed up in the app: search by name or number. */
export function Customers({ city }: { city: number }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<CustomerRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => adminApi.customers(city, q.trim() || undefined).then(setRows).catch((e) => setErr((e as Error).message)), 300);
    return () => clearTimeout(t);
  }, [city, q]);

  const registered = (rows ?? []).filter((r) => r.registered_at).length;
  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-extrabold tracking-tight">Customers: {rows?.length ?? '…'} <span className="text-xl font-semibold text-black/50">({registered} ne form bhara)</span></h1>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Naam ya mobile se dhoondein" className="h-11 w-full max-w-md rounded-xl border border-line bg-white px-3" />
      {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      <Panel>
        {!rows ? <p className="text-black/50">Load ho raha hai…</p> : (
          <Table head={['Customer', 'Pata', 'Orders', 'Nuskhay/lists', 'Register', 'Aakhri login']}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={`${td} font-semibold`}>{r.full_name ?? <Pill tone="warn">Form nahi bhara</Pill>}<div className="text-sm font-normal text-black/50">{r.phone}{r.email ? ` · ${r.email}` : ''}</div><SignupBadge source={r.signup_source} verified={r.is_phone_verified} /></td>
                <td className={`${td} max-w-[280px] text-sm`}>{r.address ?? '—'}</td>
                <td className={`${td} tabular-nums`}>{r.orders} <span className="text-sm text-black/50">({r.delivered} delivered)</span></td>
                <td className={`${td} tabular-nums`}>{r.requests}</td>
                <td className={td}>{day(r.registered_at ?? r.created_at)}</td>
                <td className={td}>{day(r.last_login_at)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
    </div>
  );
}
