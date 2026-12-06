'use client';
import { useEffect, useState } from 'react';
import { adminApi, rupees, type PayoutRow } from '@/lib/admin';
import { Panel, Pill, Table, td } from './ui';

/** Monday of last week, as the payout sheet's period start (Pakistan dates). */
function lastWeekStart() {
  const d = new Date();
  const day = (d.getDay() + 6) % 7; // Monday = 0
  d.setDate(d.getDate() - day - 7);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function Payouts() {
  const [period, setPeriod] = useState(lastWeekStart);
  const [rows, setRows] = useState<PayoutRow[] | null>(null);
  const [refFor, setRefFor] = useState<PayoutRow | null>(null);
  const [ref, setRef] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const load = () => adminApi.payouts(period).then(setRows).catch((e) => setErr((e as Error).message));
  useEffect(() => { setRows(null); load(); }, [period]); // eslint-disable-line react-hooks/exhaustive-deps

  const act = async (f: () => Promise<unknown>) => { try { await f(); await load(); } catch (e) { setErr((e as Error).message); } };
  const total = (rows ?? []).reduce((a, r) => a + Number(r.net_amount), 0);
  const unpaid = (rows ?? []).filter((r) => r.status !== 'paid').reduce((a, r) => a + Number(r.net_amount), 0);

  const copyCsv = async () => {
    const head = 'payee,type,period,gross,commission,net,status,account,transfer_ref';
    const lines = (rows ?? []).map((r) => [r.payee, r.owner_type, `${r.period_start}..${r.period_end}`, r.gross_sales, r.commission, r.net_amount, r.status, r.account_number ?? '', r.transfer_ref ?? '']
      .map((v) => `"${String(v).replace(/"/g, '""')}"`).join(','));
    try { await navigator.clipboard.writeText([head, ...lines].join('\n')); setCopied(true); setTimeout(() => setCopied(false), 2000); } catch { setErr('Copy nahi ho saka.'); }
  };

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-extrabold tracking-tight">Payouts: {rupees(unpaid)} dena baqi</h1>
      <div className="flex flex-wrap items-end gap-3">
        <label className="text-sm font-semibold">Hafta shuru
          <input type="date" value={period} onChange={(e) => setPeriod(e.target.value)} className="mt-1 block h-11 rounded-xl border border-line px-3 text-base font-normal" />
        </label>
        <button onClick={copyCsv} className="h-11 rounded-xl border border-line bg-white px-4 font-semibold">{copied ? 'Copy ho gaya' : 'Excel ke liye copy (CSV)'}</button>
        <span className="text-black/55">Kul {rupees(total)} · {rows?.length ?? 0} payees</span>
      </div>
      {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      <Panel>
        {!rows ? <p className="text-black/50">Load ho raha hai…</p> : rows.length === 0 ? (
          <div className="flex flex-wrap items-center gap-3">
            <p className="text-black/50">Is haftay ki payout sheet abhi nahi bani. (Har Monday subah 6 baje khud banti hai.)</p>
            <button
              onClick={() => act(async () => { const r = await adminApi.generatePayouts(); if (r.periodStart) setPeriod(r.periodStart); })}
              className="h-11 rounded-xl bg-plum px-4 font-semibold text-white">Pichlay haftay ki sheet abhi banayein</button>
          </div>
        ) : (
          <Table head={['Kis ko', 'Account', 'Sale', 'Commission', 'Dena hai', 'Haal', '']}>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className={`${td} font-semibold`}>{r.payee}<div className="text-sm font-normal text-black/50">{r.owner_type === 'store' ? 'Store' : 'Rider'}</div></td>
                <td className={`${td} whitespace-nowrap`}>{r.method}<div className="text-sm text-black/50">{r.account_number}</div></td>
                <td className={`${td} text-right tabular-nums`}>{rupees(r.gross_sales)}</td>
                <td className={`${td} text-right tabular-nums`}>{rupees(r.commission)}</td>
                <td className={`${td} text-right tabular-nums font-bold`}>{rupees(r.net_amount)}</td>
                <td className={td}>{r.status === 'paid' ? <Pill tone="ok">Paid · {r.transfer_ref}</Pill> : r.status === 'approved' ? <Pill tone="brand">Approved</Pill> : <Pill tone="warn">Draft</Pill>}</td>
                <td className={`${td} text-right`}>
                  {r.status === 'draft' && <button onClick={() => act(() => adminApi.approvePayout(r.id))} className="h-10 rounded-xl bg-plum px-3 text-sm font-semibold text-white">Approve</button>}
                  {r.status === 'approved' && <button onClick={() => { setRefFor(r); setRef(''); }} className="h-10 whitespace-nowrap rounded-xl bg-ok px-3 text-sm font-semibold text-white">Paise bhej diye</button>}
                </td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
      {refFor && (
        <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
          <form className="w-full max-w-md rounded-2xl bg-white p-5" onSubmit={(e) => { e.preventDefault(); if (ref.trim()) { const r = refFor; setRefFor(null); act(() => adminApi.paidPayout(r.id, ref.trim())); } }}>
            <h2 className="text-xl font-bold">{refFor.payee} ko {rupees(refFor.net_amount)} bhej diye?</h2>
            <label className="mt-3 block text-sm font-semibold">Bank / JazzCash transaction no.
              <input autoFocus value={ref} onChange={(e) => setRef(e.target.value)} className="mt-1 h-11 w-full rounded-xl border border-line px-3 text-base font-normal" />
            </label>
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={() => setRefFor(null)} className="h-11 rounded-xl border border-line px-4 font-semibold">Wapas</button>
              <button disabled={!ref.trim()} className="h-11 rounded-xl bg-ok px-4 font-bold text-white disabled:opacity-40">Paid mark karein</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
