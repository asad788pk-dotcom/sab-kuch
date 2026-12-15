'use client';
import { useEffect, useState } from 'react';
import { Shell } from '@/components/Shell';
import { DEMO } from '@/lib/api';
import { requireApprovedStore } from '@/lib/me';
import { accountApi, type Account } from '@/lib/orders';
import { rupees } from '@/lib/rx';
import { getSession, setSession, type Session } from '@/lib/session';
import { HelpBox, PeriodLedger } from '@/components/Ledger';
import { StoreBankCard } from '@/components/RegFields';

const WHERE: Record<string, string> = { rider: 'Rider ke paas', company: 'Company ke paas', shop: 'Aap ke paas (apna rider)' };

/** Hisaab: per delivered order, the pharmacy's own share (bill minus commission), where the cash is, what is still to be paid. */
export default function WalletPage() {
  const [session, setS] = useState<Session | null>(null);
  const [a, setA] = useState<Account | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (DEMO) return;
    const s = getSession();
    if (!s) { window.location.href = '/login/'; return; }
    requireApprovedStore().then((ok) => ok && setS(s));
  }, []);
  useEffect(() => {
    if (!session) return;
    const load = () => accountApi.get(session.storeId).then((x) => { setA(x); setError(null); }).catch((e) => setError((e as Error).message));
    load();
    const t = setInterval(load, 15000);
    return () => clearInterval(t);
  }, [session]);

  if (DEMO) return <main className="p-6"><h1 className="text-xl font-semibold">Hisaab (demo mein nahi)</h1></main>;
  if (!session) return null;
  const s = a?.summary;
  return (
    <Shell page="wallet" storeName={session.phone} onLogout={() => { setSession(null); window.location.href = '/login/'; }}>
      <div className="p-4 md:p-6">
        <h1 className="text-2xl font-extrabold tracking-tight">Hisaab</h1>
        <p className="text-sm text-black/55">Sirf deliver ho chuke orders. Delivery charges SAB KUCH rider ke hain, aap ke hisaab mein nahi aate.</p>
        {error && <p className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
        {s && (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Fig label="Aap ko milna hai (pending)" value={rupees(Math.max(0, s.pendingPayout))} strong
              note={s.pendingPayout < 0 ? `Aap ne company ko ${rupees(-s.pendingPayout)} commission dena hai (apne rider wale orders)` : 'Har hafte aap ke account mein bheja jata hai'} />
            <Fig label="Is mein se rider ke paas" value={rupees(s.withRiders)} note="Rider ne abhi company mein jama nahi karwaya" />
            <Fig label="Is mein se company ke paas" value={rupees(s.withCompany)} note="Rider jama karwa chuka" />
            <Fig label="Mil chuka" value={rupees(s.paidOut)} note="Pichli payments" />
            <Fig label={`Dawaiyon ke bill (${s.orders} orders)`} value={rupees(s.bills)} />
            <Fig label="Commission" value={rupees(s.commission)} />
            <Fig label="Aap ka hissa" value={rupees(s.yourShare)} note="Bill − commission" />
            <Fig label="Delivery (rider/company ki)" value={rupees(s.deliveryNotYours)} note="Aap ki raqam nahi" />
          </div>
        )}
        <div className="mt-6 overflow-x-auto rounded-2xl border border-line bg-white">
          <table className="rtable w-full text-sm">
            <thead className="bg-black/[.03] text-left text-black/60">
              <tr>
                <th className="px-3 py-2">Order</th><th className="px-3 py-2 text-right">Dawai ka bill</th><th className="px-3 py-2 text-right">Commission</th>
                <th className="px-3 py-2 text-right">Aap ka hissa</th><th className="px-3 py-2 text-right">Delivery</th>
                <th className="px-3 py-2 text-right">Customer ne diye</th><th className="px-3 py-2">Cash kis ke paas</th>
              </tr>
            </thead>
            <tbody>
              {a?.orders.length === 0 && <tr><td colSpan={7} className="px-3 py-6 text-center text-black/50">Abhi koi deliver hua order nahi.</td></tr>}
              {a?.orders.map((o) => (
                <tr key={o.id} className="border-t border-line">
                  <td className="px-3 py-2 font-semibold">{o.order_number}<div className="text-xs font-normal text-black/50">{new Date(o.delivered_at).toLocaleString('en-PK')}</div></td>
                  <td className="px-3 py-2 text-right tabular-nums">{rupees(o.bill)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">−{rupees(o.commission)}</td>
                  <td className="px-3 py-2 text-right font-bold tabular-nums">{rupees(o.your_share)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-black/50">{rupees(o.delivery_fee)}{o.delivery_mode === 'platform_rider' ? ' (rider)' : ' (aap ki)'}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-black/50">{rupees(o.customer_paid)}</td>
                  <td className="px-3 py-2">{WHERE[o.cash_with]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <StoreBankCard storeId={session.storeId} />
        <PeriodLedger storeId={session.storeId} />
        <HelpBox />
      </div>
    </Shell>
  );
}

function Fig({ label, value, note, strong }: { label: string; value: string; note?: string; strong?: boolean }) {
  return (
    <div className={`rounded-2xl border p-4 ${strong ? 'border-brand bg-brand/5' : 'border-line bg-white'}`}>
      <div className="text-sm text-black/60">{label}</div>
      <div className={`tabular-nums font-black ${strong ? 'text-3xl text-brand' : 'text-2xl'}`}>{value}</div>
      {note && <div className="mt-1 text-xs text-black/50">{note}</div>}
    </div>
  );
}
