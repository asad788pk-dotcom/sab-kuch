'use client';
import { useEffect, useState } from 'react';
import { Shell } from '@/components/Shell';
import { DEMO } from '@/lib/api';
import { requireApprovedStore } from '@/lib/me';
import { accountApi, type Account, type CommissionRule } from '@/lib/orders';
import { rupees } from '@/lib/rx';
import { getSession, setSession, type Session } from '@/lib/session';
import { HelpBox, PeriodLedger } from '@/components/Ledger';
import { StoreBankCard } from '@/components/RegFields';
import { tx } from '@/lib/lang';

const WHERE: Record<string, string> = { rider: tx('With the rider', 'رائیڈر کے پاس'), company: tx('With the company', 'کمپنی کے پاس'), shop: tx('With you (own rider)', 'آپ کے پاس (اپنا رائیڈر)') };

/** "0%", "5%", "Rs 50 per order", with any minimum / maximum. */
function ruleText(r: CommissionRule) {
  const main = r.type === 'fixed' ? tx(`${rupees(r.fixed)} per order`, `ہر آرڈر پر ${rupees(r.fixed)}`) : `${r.rate}%`;
  const lim = [r.min != null ? tx(`min ${rupees(r.min)}`, `کم از کم ${rupees(r.min)}`) : '', r.max != null ? tx(`max ${rupees(r.max)}`, `زیادہ سے زیادہ ${rupees(r.max)}`) : ''].filter(Boolean).join(' · ');
  return lim ? `${main} (${lim})` : main;
}
const pkDate = (iso: string) => new Date(iso).toLocaleDateString('en-GB', { timeZone: 'Asia/Karachi', day: 'numeric', month: 'short', year: 'numeric' });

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

  if (DEMO) return <main className="p-6"><h1 className="text-xl font-semibold">{tx('Accounts (not in demo)', 'حساب (ڈیمو میں نہیں)')}</h1></main>;
  if (!session) return null;
  const s = a?.summary;
  return (
    <Shell page="wallet" storeName={session.phone} onLogout={() => { setSession(null); window.location.href = '/login/'; }}>
      <div className="p-4 md:p-6">
        <h1 className="text-2xl font-extrabold tracking-tight">{tx('Accounts', 'حساب')}</h1>
        <p className="text-sm text-black/55">{tx('Delivered orders only. Delivery charges belong to the SAB KUCH rider and are not part of your account.', 'صرف ڈیلیور ہو چکے آرڈر۔ ڈیلیوری چارجز SAB KUCH رائیڈر کے ہیں، آپ کے حساب میں نہیں آتے۔')}</p>
        {error && <p className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
        {a?.commission && (
          <p className="mt-3 rounded-xl bg-black/[.04] p-3 text-sm">
            {tx('Your commission now:', 'آپ کا کمیشن ابھی:')} <b>{ruleText(a.commission.now)}</b>
            {a.commission.now.type === 'percent' && a.commission.now.rate === 0 && a.commission.now.min == null && <> {tx('(no commission: the whole bill is yours)', '(کوئی کمیشن نہیں: پورا بل آپ کا)')}</>}
            {a.commission.next && <>{' · '}{tx(`From ${pkDate(a.commission.next.from)}:`, `${pkDate(a.commission.next.from)} سے:`)} <b>{ruleText(a.commission.next)}</b></>}
          </p>
        )}
        {s && (
          <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Fig label={tx('Due to you (pending)', 'آپ کو ملنا ہے (باقی)')} value={rupees(Math.max(0, s.pendingPayout))} strong
              note={s.pendingPayout < 0 ? tx(`You owe the company ${rupees(-s.pendingPayout)} commission (orders delivered by your own rider)`, `آپ نے کمپنی کو ${rupees(-s.pendingPayout)} کمیشن دینا ہے (اپنے رائیڈر والے آرڈر)`) : tx('Sent to your account every week', 'ہر ہفتے آپ کے اکاؤنٹ میں بھیجا جاتا ہے')} />
            <Fig label={tx('Of this, with the rider', 'اس میں سے رائیڈر کے پاس')} value={rupees(s.withRiders)} note={tx('The rider has not deposited it with the company yet', 'رائیڈر نے ابھی کمپنی میں جمع نہیں کروایا')} />
            <Fig label={tx('Of this, with the company', 'اس میں سے کمپنی کے پاس')} value={rupees(s.withCompany)} note={tx('The rider has deposited it', 'رائیڈر جمع کروا چکا')} />
            <Fig label={tx('Paid out', 'مل چکا')} value={rupees(s.paidOut)} note={tx('Past payments', 'پچھلی ادائیگیاں')} />
            <Fig label={tx(`Medicine bills (${s.orders} orders)`, `دوائیوں کے بل (${s.orders} آرڈر)`)} value={rupees(s.bills)} />
            <Fig label={tx('Commission', 'کمیشن')} value={rupees(s.commission)} />
            <Fig label={tx('Your share', 'آپ کا حصہ')} value={rupees(s.yourShare)} note={tx('Bill − commission', 'بل − کمیشن')} />
            <Fig label={tx('Delivery (rider\'s/company\'s)', 'ڈیلیوری (رائیڈر/کمپنی کی)')} value={rupees(s.deliveryNotYours)} note={tx('Not your money', 'آپ کی رقم نہیں')} />
          </div>
        )}
        <div className="mt-6 overflow-x-auto rounded-2xl border border-line bg-white">
          <table className="rtable w-full text-sm">
            <thead className="bg-black/[.03] text-left text-black/60">
              <tr>
                <th className="px-3 py-2">{tx('Order', 'آرڈر')}</th><th className="px-3 py-2 text-right">{tx('Medicine bill', 'دوائی کا بل')}</th><th className="px-3 py-2 text-right">{tx('Commission', 'کمیشن')}</th>
                <th className="px-3 py-2 text-right">{tx('Your share', 'آپ کا حصہ')}</th><th className="px-3 py-2 text-right">{tx('Delivery', 'ڈیلیوری')}</th>
                <th className="px-3 py-2 text-right">{tx('Customer paid', 'کسٹمر نے دیے')}</th><th className="px-3 py-2">{tx('Who holds the cash', 'کیش کس کے پاس')}</th>
              </tr>
            </thead>
            <tbody>
              {a?.orders.length === 0 && <tr><td colSpan={7} className="px-3 py-6 text-center text-black/50">{tx('No delivered orders yet.', 'ابھی کوئی ڈیلیور ہوا آرڈر نہیں۔')}</td></tr>}
              {a?.orders.map((o) => (
                <tr key={o.id} className="border-t border-line">
                  <td className="px-3 py-2 font-semibold">{o.order_number}<div className="text-xs font-normal text-black/50">{new Date(o.delivered_at).toLocaleString('en-PK')}</div></td>
                  <td className="px-3 py-2 text-right tabular-nums">{rupees(o.bill)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">−{rupees(o.commission)}</td>
                  <td className="px-3 py-2 text-right font-bold tabular-nums">{rupees(o.your_share)}</td>
                  <td className="px-3 py-2 text-right tabular-nums text-black/50">{rupees(o.delivery_fee)}{o.delivery_mode === 'platform_rider' ? tx('(rider)', '(رائیڈر)') : tx('(yours)', '(آپ کی)')}</td>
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
