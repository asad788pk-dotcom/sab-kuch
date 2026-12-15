'use client';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { getSession } from '@/lib/session';
import { rupees } from '@/lib/rx';
import { shareSheet } from '@/lib/app-bridge';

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
    const r = await fetch(`${BASE}/stores/${storeId}/ledger?${q}&format=csv`, { headers: { authorization: `Bearer ${getSession()?.accessToken ?? ''}` } });
    if (!r.ok) { setErr('Sheet nahi bani. Dobara koshish karein.'); return; }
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
        <h2 className="text-xl font-extrabold">Kisi bhi muddat ka hisaab</h2>
        <div className="flex flex-wrap gap-2">
          <input type="date" className="h-10 rounded-lg border border-line px-2" value={p.from} onChange={(e) => setP({ ...p, from: e.target.value })} aria-label="Kab se" />
          <input type="date" className="h-10 rounded-lg border border-line px-2" value={p.to} onChange={(e) => setP({ ...p, to: e.target.value })} aria-label="Kab tak" />
          <button className="h-10 rounded-lg border border-line px-3 font-semibold" onClick={() => { void load(); }}>Dikhayein</button>
          <button className="h-10 rounded-lg bg-plum px-3 font-semibold text-white" onClick={() => { void sheet(); }}>Excel sheet</button>
        </div>
      </div>
      {err && <p className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
      {s && (
        <div className="mt-3 grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
          <Box l={`Orders (${s.orders})`} v={rupees(s.bills)} /><Box l="Commission kata" v={rupees(s.commission)} />
          <Box l="Aap ka hissa" v={rupees(s.yourShare)} /><Box l="Aap ke paas cash" v={rupees(s.cashAtBusiness)} />
          {s.serviceJobs > 0 && <Box l={`Service kaam (${s.serviceJobs})`} v={`${rupees(s.serviceBills)} · commission ${rupees(s.serviceCommission)}`} />}
          <Box l="Payout sheet baqi" v={rupees(s.payoutSheetsPending)} /><Box l="Is muddat mein mila" v={rupees(s.paidOutInPeriod)} />
          <Box l="Abhi balance" v={s.balanceNow >= 0 ? `${rupees(s.balanceNow)} company dey gi` : `${rupees(-s.balanceNow)} aap ne dena hai`} />
        </div>
      )}
      {d && d.collections.length > 0 && (
        <p className="mt-3 text-sm text-black/60">Aap se li gayi commission: {d.collections.map((c: Row) => `${rupees(c.amount)} (${when(c.created_at)})`).join(' · ')}</p>
      )}
    </section>
  );
}

function Box({ l, v }: { l: string; v: string }) {
  return <div className="rounded-xl border border-line p-3"><div className="text-black/55">{l}</div><div className="text-lg font-bold tabular-nums">{v}</div></div>;
}

const CATS: [string, string][] = [['payment', 'Paisay / hisaab'], ['rider', 'Rider'], ['late', 'Der'], ['app_problem', 'Panel ka masla'], ['account', 'Login'], ['other', 'Kuch aur']];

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
      <h2 className="text-xl font-extrabold">Madad / shikayat</h2>
      {c?.helpline && <p className="mt-1">Helpline: <a className="font-bold underline" href={`tel:${c.helpline}`}>{c.helpline}</a> ({c.hours})</p>}
      <form className="mt-3 grid gap-2 md:grid-cols-2" onSubmit={(e) => {
        e.preventDefault(); setErr(null); setMsg(null);
        api<Row>('/support/tickets', { method: 'POST', body: JSON.stringify({ ...f, orderNumber: f.orderNumber || undefined }) })
          .then((t) => { setMsg(`Shikayat ${t.ticketNumber} darj ho gayi. Company jald jawab degi.`); setF({ ...f, subject: '', description: '', orderNumber: '' }); void load(); })
          .catch((x) => setErr((x as Error).message));
      }}>
        <select className="h-11 rounded-xl border border-line px-3" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} aria-label="Qisam">
          {CATS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <input className="h-11 rounded-xl border border-line px-3" placeholder="Order number (ho to)" value={f.orderNumber} onChange={(e) => setF({ ...f, orderNumber: e.target.value })} aria-label="Order number" />
        <input className="h-11 rounded-xl border border-line px-3 md:col-span-2" placeholder="Mukhtasar" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} aria-label="Mukhtasar" />
        <textarea className="min-h-20 rounded-xl border border-line p-3 md:col-span-2" placeholder="Tafseel" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} aria-label="Tafseel" />
        <button disabled={!f.subject || !f.description} className="h-11 rounded-xl bg-brand font-bold text-white disabled:opacity-50 md:col-span-2">Bhejein</button>
      </form>
      {msg && <p className="mt-2 rounded-lg bg-okbg p-2 text-sm text-ok">{msg}</p>}
      {err && <p className="mt-2 rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
      {mine.length > 0 && (
        <ul className="mt-3 space-y-1 text-sm">
          {mine.map((t) => <li key={t.id}><b>{t.ticket_number}</b> · {t.subject} · {t.status === 'resolved' || t.status === 'closed' ? 'hal ho gayi' : 'kaam ho raha'}{t.resolution ? ` · ${t.resolution}` : ''}</li>)}
        </ul>
      )}
    </section>
  );
}
