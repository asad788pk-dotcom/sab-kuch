'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { getSession } from '@/lib/session';
import { rupees } from '@/lib/rx';
import { shareSheet } from '@/lib/app-bridge';
import { lang, tx } from '@/lib/lang';

type Row = Record<string, any>;
const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/v1';
const pkDay = (back = 0) => new Date(Date.now() + 5 * 3600_000 - back * 86400_000).toISOString().slice(0, 10);
const when = (v?: string | null) => (v ? new Date(v).toLocaleString('en-PK', { timeZone: 'Asia/Karachi', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');

/** Any period's account: bills, commission, own share, payouts and collections, with a one-click Excel sheet. */
export function PeriodLedger({ storeId }: { storeId: string }) {
  const [p, setP] = useState({ from: pkDay(29), to: pkDay() });
  const [d, setD] = useState<Row | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const q = `from=${p.from}&to=${p.to}`;
  const load = () => api<Row>(`/stores/${storeId}/ledger?${q}`).then((x) => { setD(x); setErr(null); }).catch((e) => setErr((e as Error).message));
  useEffect(() => { void load(); }, [storeId]);

  const sheet = async () => {
    const r = await fetch(`${BASE}/stores/${storeId}/ledger?${q}&format=csv`, { headers: { authorization: `Bearer ${getSession()?.accessToken ?? ''}`, 'x-lang': lang() } });
    if (!r.ok) { setErr(tx('The sheet could not be made. Try again.', 'شیٹ نہیں بنی۔ دوبارہ کوشش کریں۔')); return; }
    const blob = await r.blob();
    // Android partner app: no downloads in the app, so the sheet goes to the phone's share menu (Files, Drive, WhatsApp).
    if (shareSheet(`hisaab_${p.from}_${p.to}.csv`, await blob.text())) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a'); a.href = url; a.download = `hisaab_${p.from}_${p.to}.csv`; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const s = d?.summary;
  return (
    <section className="mt-8 rounded-2xl border border-line bg-white p-4">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 className="text-xl font-extrabold">{tx('Account for any period', 'کسی بھی مدت کا حساب')}</h2>
        <div className="flex flex-wrap gap-2">
          <input type="date" className="h-10 rounded-lg border border-line px-2" value={p.from} onChange={(e) => setP({ ...p, from: e.target.value })} aria-label={tx('From', 'کب سے')} />
          <input type="date" className="h-10 rounded-lg border border-line px-2" value={p.to} onChange={(e) => setP({ ...p, to: e.target.value })} aria-label={tx('To', 'کب تک')} />
          <button className="h-10 rounded-lg border border-line px-3 font-semibold" onClick={() => { void load(); }}>{tx('Show', 'دکھائیں')}</button>
          <button className="h-10 rounded-lg bg-plum px-3 font-semibold text-white" onClick={() => { void sheet(); }}>{tx('Excel sheet', 'Excel شیٹ')}</button>
        </div>
      </div>
      {err && <p className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
      {s && (
        <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <Box l={tx(`Orders (${s.orders})`, `آرڈر (${s.orders})`)} v={rupees(s.bills)} /><Box l={tx('Commission deducted', 'کمیشن کٹا')} v={rupees(s.commission)} />
          <Box l={tx('Your share', 'آپ کا حصہ')} v={rupees(s.yourShare)} /><Box l={tx('Cash with you', 'آپ کے پاس کیش')} v={rupees(s.cashAtBusiness)} />
          {s.serviceJobs > 0 && <Box l={tx(`Service jobs (${s.serviceJobs})`, `سروس کام (${s.serviceJobs})`)} v={tx(`${rupees(s.serviceBills)} · commission ${rupees(s.serviceCommission)}`, `${rupees(s.serviceBills)} · کمیشن ${rupees(s.serviceCommission)}`)} />}
          <Box l={tx('Payout sheets pending', 'ادائیگی شیٹ باقی')} v={rupees(s.payoutSheetsPending)} /><Box l={tx('Received in this period', 'اس مدت میں ملا')} v={rupees(s.paidOutInPeriod)} />
          <Box l={tx('Balance now', 'ابھی بیلنس')} v={s.balanceNow >= 0 ? tx(`${rupees(s.balanceNow)} the company will pay`, `${rupees(s.balanceNow)} کمپنی دے گی`) : tx(`${rupees(-s.balanceNow)} you owe`, `${rupees(-s.balanceNow)} آپ نے دینا ہے`)} />
        </div>
      )}
      {d && d.collections.length > 0 && (
        <p className="mt-3 text-sm text-black/60">{tx('Commission collected from you:', 'آپ سے لی گئی کمیشن:')} {d.collections.map((c: Row) => `${rupees(c.amount)} (${when(c.created_at)})`).join(' · ')}</p>
      )}
    </section>
  );
}

function Box({ l, v }: { l: string; v: string }) {
  return <div className="rounded-xl border border-line p-3"><div className="text-black/55">{l}</div><div className="text-lg font-bold tabular-nums">{v}</div></div>;
}

const CATS: [string, string][] = [['payment', tx('Money / account', 'پیسے / حساب')], ['rider', tx('Rider', 'رائیڈر')], ['late', tx('Late', 'دیر')], ['app_problem', tx('Panel problem', 'پینل کا مسئلہ')], ['account', tx('Login', 'لاگ اِن')], ['other', tx('Something else', 'کچھ اور')]];

/** Help: the company's helpline and a complaint to the call center. No customer or rider numbers are ever shown here. */
export function HelpBox() {
  const [c, setC] = useState<Row | null>(null);
  const [mine, setMine] = useState<Row[]>([]);
  const [f, setF] = useState({ category: 'payment', orderNumber: '', subject: '', description: '' });
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = () => api<Row[]>('/support/tickets/mine').then(setMine).catch(() => {});
  useEffect(() => { api<Row>('/support/contact').then(setC).catch(() => {}); void load(); }, []);
  return (
    <section className="mt-8 rounded-2xl border border-line bg-white p-4">
      <h2 className="text-xl font-extrabold">{tx('Help / complaint', 'مدد / شکایت')}</h2>
      {c?.helpline && <p className="mt-1">{tx('Helpline:', 'ہیلپ لائن:')} <a className="font-bold underline" href={`tel:${c.helpline}`}>{c.helpline}</a> ({c.hours})</p>}
      <form className="mt-3 grid gap-2 md:grid-cols-2" onSubmit={(e) => {
        e.preventDefault(); setErr(null); setMsg(null);
        api<Row>('/support/tickets', { method: 'POST', body: JSON.stringify({ ...f, orderNumber: f.orderNumber || undefined }) })
          .then((t) => { setMsg(tx(`Complaint ${t.ticketNumber} registered. The company will reply soon.`, `شکایت ${t.ticketNumber} درج ہو گئی۔ کمپنی جلد جواب دے گی۔`)); setF({ ...f, subject: '', description: '', orderNumber: '' }); void load(); })
          .catch((x) => setErr((x as Error).message));
      }}>
        <select className="h-11 rounded-xl border border-line px-3" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} aria-label={tx('Type', 'قسم')}>
          {CATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <input className="h-11 rounded-xl border border-line px-3" placeholder={tx('Order number (if any)', 'آرڈر نمبر (ہو تو)')} value={f.orderNumber} onChange={(e) => setF({ ...f, orderNumber: e.target.value })} aria-label={tx('Order number', 'آرڈر نمبر')} />
        <input className="h-11 rounded-xl border border-line px-3 md:col-span-2" placeholder={tx('Subject', 'مختصر')} value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} aria-label={tx('Subject', 'مختصر')} />
        <textarea className="min-h-20 rounded-xl border border-line p-3 md:col-span-2" placeholder={tx('Details', 'تفصیل')} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} aria-label={tx('Details', 'تفصیل')} />
        <button disabled={!f.subject || !f.description} className="h-11 rounded-xl bg-brand font-bold text-white disabled:opacity-50 md:col-span-2">{tx('Send', 'بھیجیں')}</button>
      </form>
      {msg && <p className="mt-2 rounded-lg bg-okbg p-2 text-sm text-ok">{msg}</p>}
      {err && <p className="mt-2 rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
      {mine.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm">
          {mine.map((t) => <li key={t.id}><b>{t.ticket_number}</b> · {t.subject} · {t.status === 'resolved' || t.status === 'closed' ? tx('resolved', 'حل ہو گئی') : tx('in progress', 'کام ہو رہا ہے')}{t.resolution ? ` · ${t.resolution}` : ''}</li>)}
        </ul>
      )}
    </section>
  );
}
