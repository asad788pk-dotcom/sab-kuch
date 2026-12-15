'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { BillButton, PhotoChat } from '@/components/PhotoChat';
import { Shell } from '@/components/Shell';
import { DEMO } from '@/lib/api';
import { bookingsApi, rs, SLOT, STATUS, type Booking } from '@/lib/biz';
import { requireApprovedStore } from '@/lib/me';
import { getSession, setSession, type Session } from '@/lib/session';
import { getSocket } from '@/lib/socket';
import { ding } from '@/lib/timer';
import { tx } from '@/lib/lang';

/** Service partner (plumber, electrician ...): new jobs nearby, take one, go, finish with the customer's 4-digit code. */
export default function BookingsPage() {
  const [session, setS] = useState<Session | null>(null);
  const [open, setOpen] = useState<Booking[]>([]);
  const [mine, setMine] = useState<Booking[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [take, setTake] = useState<Booking | null>(null);
  const [finish, setFinish] = useState<Booking | null>(null);
  const seen = useRef(new Set<string>());

  useEffect(() => {
    if (DEMO) return;
    const s = getSession();
    if (!s) { window.location.href = '/login/'; return; }
    requireApprovedStore(['service']).then((ok) => ok && setS(s));
  }, []);

  const load = useCallback(async () => {
    if (!session) return;
    try {
      const [o, m] = await Promise.all([bookingsApi.open(session.storeId), bookingsApi.mine(session.storeId)]);
      if (o.some((b) => !seen.current.has(b.id))) ding();
      o.forEach((b) => seen.current.add(b.id));
      setOpen(o); setMine(m); setErr(null);
    } catch (e) { setErr((e as Error).message); }
  }, [session]);

  useEffect(() => {
    if (!session) return;
    load();
    const t = setInterval(load, 10000);
    const sock = getSocket(session.accessToken);
    sock.on('booking.new', load); sock.on('booking.closed', load); sock.on('booking.status', load);
    return () => { clearInterval(t); sock.off('booking.new', load); sock.off('booking.closed', load); sock.off('booking.status', load); };
  }, [session, load]);

  async function act(id: string, f: () => Promise<unknown>) {
    setBusy(id); setErr(null);
    try { await f(); await load(); } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  }

  if (DEMO) return <main className="p-6"><h1 className="text-xl font-semibold">{tx('Bookings (not in demo)', 'بکنگ (ڈیمو میں نہیں)')}</h1></main>;
  if (!session) return null;
  const sid = session.storeId;
  const active = mine.filter((b) => ['accepted', 'on_the_way', 'started'].includes(b.status));
  const done = mine.filter((b) => !['accepted', 'on_the_way', 'started'].includes(b.status)).slice(0, 20);

  return (
    <Shell page="bookings" storeName={session.phone} onLogout={() => { setSession(null); window.location.href = '/login/'; }}>
      <main className="space-y-6 p-4 md:p-6">
        <h1 className="text-3xl font-extrabold tracking-tight">{tx('Jobs', 'کام')}</h1>
        {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}

        <section>
          <h2 className="text-lg font-bold">{tx('New jobs nearby (', 'قریب میں نئے کام (')}{open.length})</h2>
          <p className="text-sm text-black/55">{tx('The customer\'s name, number and full address show after you take the job. Whoever takes it first gets it.', 'کسٹمر کا نام، نمبر اور پورا پتہ کام لینے کے بعد دکھتا ہے۔ جو پہلے لے، کام اسی کا۔')}</p>
          <div className="mt-3 grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(300px,1fr))]">
            {open.map((b) => (
              <article key={b.id} className="rounded-2xl border border-line bg-white p-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-lg font-bold">{b.category ?? tx('Jobs', 'کام')}</div>
                    <div className="text-sm text-black/55">{b.booking_number}</div>
                  </div>
                  {b.asked_for_you && <span className="rounded-full bg-brand/10 px-2.5 py-0.5 text-[13px] font-semibold text-brand">{tx('Chose you', 'آپ کو چنا')}</span>}
                </div>
                <p className="mt-2 text-[15px]">{b.description}</p>
                <div className="mt-2 flex flex-wrap gap-1.5 text-sm">
                  <span className="rounded-full bg-black/5 px-2.5 py-0.5">{b.preferred_date} · {SLOT[b.time_slot] ?? b.time_slot}</span>
                  {b.area && <span className="rounded-full bg-black/5 px-2.5 py-0.5">{b.area}</span>}
                  {b.distance_m != null && <span className="rounded-full bg-black/5 px-2.5 py-0.5">{(b.distance_m / 1000).toFixed(1)} {tx('km', 'کلومیٹر')}</span>}
                </div>
                <div className="mt-3"><PhotoChat topic="booking" id={b.id} startOpen={false} title={tx('Customer\'s photos', 'کسٹمر کی تصویریں')} /></div>
                <div className="grid grid-cols-2 gap-2">
                  <button disabled={busy === b.id} className="h-11 rounded-xl border border-line font-semibold disabled:opacity-50" onClick={() => act(b.id, () => bookingsApi.decline(sid, b.id))}>{tx('No', 'نہیں')}</button>
                  <button disabled={busy === b.id} className="h-11 rounded-xl bg-brand font-bold text-white disabled:opacity-50" onClick={() => setTake(b)}>{tx('Take job', 'کام لیں')}</button>
                </div>
              </article>
            ))}
            {open.length === 0 && <p className="text-black/50">{tx('No new jobs right now. A bell rings when one arrives.', 'ابھی کوئی نیا کام نہیں۔ نیا آتے ہی گھنٹی بجے گی۔')}</p>}
          </div>
        </section>

        <section>
          <h2 className="text-lg font-bold">{tx('My active jobs (', 'میرے چل رہے کام (')}{active.length})</h2>
          <div className="mt-3 grid gap-3 [grid-template-columns:repeat(auto-fill,minmax(300px,1fr))]">
            {active.map((b) => (
              <article key={b.id} className="rounded-2xl border border-line bg-white p-4">
                <div className="flex items-start justify-between gap-2">
                  <div><div className="text-lg font-bold">{b.category ?? tx('Jobs', 'کام')}</div><div className="text-sm text-black/55">{b.booking_number}</div></div>
                  <span className="rounded-full bg-okbg px-2.5 py-0.5 text-[13px] font-semibold text-ok">{STATUS[b.status]}</span>
                </div>
                <p className="mt-2 text-[15px]">{b.description}</p>
                <dl className="mt-2 space-y-0.5 text-[15px]">
                  <div><span className="text-black/55">{tx('Customer:', 'کسٹمر:')}</span> {b.customer_name ?? '—'} {b.customer_phone && <a className="font-semibold underline" href={`tel:${b.customer_phone}`}>{b.customer_phone}</a>}</div>
                  <div><span className="text-black/55">{tx('Address:', 'پتہ:')}</span> {b.address_text}</div>
                  <div><span className="text-black/55">{tx('Time:', 'وقت:')}</span> {b.preferred_date} · {SLOT[b.time_slot] ?? b.time_slot}</div>
                  <div><span className="text-black/55">{tx('Visit fee:', 'وزٹ فیس:')}</span> {rs(b.visit_fee)}{b.estimate != null && <> {tx('· estimate', '· اندازہ')} {rs(b.estimate)}</>}</div>
                </dl>
                {b.lat != null && b.lng != null && <a className="mt-1 inline-block text-sm underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${b.lat},${b.lng}`}>{tx('Directions on map', 'نقشے پر راستہ')}</a>}
                <div className="mt-3"><PhotoChat topic="booking" id={b.id} startOpen={false} /></div>
                <div className="flex flex-wrap gap-2">
                  {b.status === 'accepted' && <button disabled={busy === b.id} className="h-11 rounded-xl bg-plum px-4 font-bold text-white" onClick={() => act(b.id, () => bookingsApi.status(sid, b.id, 'on_the_way'))}>{tx('I\'m on the way', 'راستے میں ہوں')}</button>}
                  {b.status !== 'started' && <button disabled={busy === b.id} className="h-11 rounded-xl border border-line px-4 font-semibold" onClick={() => act(b.id, () => bookingsApi.status(sid, b.id, 'started'))}>{tx('Start work', 'کام شروع')}</button>}
                  <button disabled={busy === b.id} className="h-11 rounded-xl bg-ok px-4 font-bold text-white" onClick={() => setFinish(b)}>{tx('Job completed', 'کام مکمل')}</button>
                  {b.status !== 'started' && <button disabled={busy === b.id} className="h-11 rounded-xl border border-line px-4 text-sm"
                    onClick={() => { if (window.confirm(tx('Drop this job? It will be given to someone else.', 'یہ کام چھوڑ دیں؟ کسی اور کو دے دیا جائے گا۔'))) void act(b.id, () => bookingsApi.release(sid, b.id)); }}>{tx('Can\'t do it', 'نہیں کر سکتا')}</button>}
                </div>
              </article>
            ))}
            {active.length === 0 && <p className="text-black/50">{tx('No active jobs.', 'کوئی چل رہا کام نہیں۔')}</p>}
          </div>
        </section>

        {done.length > 0 && (
          <section>
            <h2 className="text-lg font-bold">{tx('Past jobs', 'پچھلے کام')}</h2>
            <ul className="mt-2 divide-y divide-line rounded-2xl border border-line bg-white">
              {done.map((b) => (
                <li key={b.id} className="flex flex-wrap justify-between gap-2 p-3 text-[15px]">
                  <span>{b.booking_number} · {b.category}</span>
                  <span className="flex flex-wrap items-center gap-2">{STATUS[b.status]}{b.final_amount != null && <> · {rs(b.final_amount)}{b.commission_amount != null && <span className="text-black/50"> {tx('(commission', '(کمیشن')} {rs(b.commission_amount)})</span>}</>}
                    <BillButton kind="booking" id={b.id} className="h-9 text-sm" /></span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>

      {take && <TakeDialog b={take} onClose={() => setTake(null)} onTake={(x) => { const b = take; setTake(null); void act(b.id, () => bookingsApi.accept(sid, b.id, x)); }} />}
      {finish && <FinishDialog b={finish} onClose={() => setFinish(null)} onDone={async (amt, code) => { await bookingsApi.complete(sid, finish.id, amt, code); setFinish(null); await load(); }} />}
    </Shell>
  );
}

function TakeDialog({ b, onClose, onTake }: { b: Booking; onClose: () => void; onTake: (x: { visitFee?: number; estimate?: number; note?: string }) => void }) {
  const [fee, setFee] = useState(b.suggested_visit_fee != null ? String(Number(b.suggested_visit_fee)) : '');
  const [est, setEst] = useState('');
  const [note, setNote] = useState('');
  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-5">
        <h2 className="text-xl font-bold">{b.category ?? tx('Jobs', 'کام')} {tx(': take it?', 'لیں؟')}</h2>
        <p className="mt-1 text-black/60">{tx('The customer will see your name, number and fee at once.', 'کسٹمر کو آپ کا نام، نمبر اور فیس فوراً دکھ جائے گی۔')}</p>
        <label className="mt-3 block font-semibold">{tx('Visit fee (Rs)', 'وزٹ فیس (روپے)')}<input className="mt-1 h-11 w-full rounded-xl border border-line px-3" inputMode="numeric" value={fee} onChange={(e) => setFee(e.target.value)} /></label>
        <label className="mt-3 block font-semibold">{tx('Job estimate (Rs, if known)', 'کام کا اندازہ (روپے، اگر معلوم ہو)')}<input className="mt-1 h-11 w-full rounded-xl border border-line px-3" inputMode="numeric" value={est} onChange={(e) => setEst(e.target.value)} /></label>
        <label className="mt-3 block font-semibold">{tx('Note for the customer', 'کسٹمر کے لیے نوٹ')}<input className="mt-1 h-11 w-full rounded-xl border border-line px-3" value={note} onChange={(e) => setNote(e.target.value)} placeholder={tx('e.g. I\'ll be there by 4', 'جیسے: 4 بجے تک پہنچ جاؤں گا')} /></label>
        <div className="mt-4 flex justify-end gap-2">
          <button className="h-11 rounded-xl border border-line px-4 font-semibold" onClick={onClose}>{tx('Back', 'واپس')}</button>
          <button className="h-11 rounded-xl bg-brand px-4 font-bold text-white" onClick={() => onTake({
            ...(fee !== '' ? { visitFee: Number(fee) } : {}), ...(est !== '' ? { estimate: Number(est) } : {}), ...(note ? { note } : {}) })}>{tx('Yes, take the job', 'ہاں، کام لیں')}</button>
        </div>
      </div>
    </div>
  );
}

function FinishDialog({ b, onClose, onDone }: { b: Booking; onClose: () => void; onDone: (amount: number, code: string) => Promise<void> }) {
  const [amt, setAmt] = useState(String(Number(b.estimate ?? b.visit_fee ?? 0)));
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4">
      <div className="w-full max-w-md rounded-2xl bg-white p-5">
        <h2 className="text-xl font-bold">{tx('Job completed', 'کام مکمل')}</h2>
        <p className="mt-1 text-black/60">{tx('Collect the full amount (including the visit fee) in cash, and enter the 4-digit code shown in the customer\'s app here.', 'کسٹمر سے کل رقم (وزٹ فیس ملا کر) نقد لیں، اور ان کی ایپ میں لکھا 4 ہندسوں کا کوڈ یہاں لکھیں۔')}</p>
        <label className="mt-3 block font-semibold">{tx('Total collected (Rs)', 'کل رقم لی (روپے)')}<input className="mt-1 h-11 w-full rounded-xl border border-line px-3" inputMode="numeric" value={amt} onChange={(e) => setAmt(e.target.value)} /></label>
        <label className="mt-3 block font-semibold">{tx('Customer\'s code', 'کسٹمر کا کوڈ')}<input className="mt-1 h-12 w-full rounded-xl border border-line px-3 text-xl tracking-[0.4em]" inputMode="numeric" maxLength={4} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} /></label>
        {err && <p className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button className="h-11 rounded-xl border border-line px-4 font-semibold" onClick={onClose}>{tx('Back', 'واپس')}</button>
          <button disabled={busy || code.length !== 4 || amt === ''} className="h-11 rounded-xl bg-ok px-4 font-bold text-white disabled:opacity-40"
            onClick={async () => { setBusy(true); setErr(null); try { await onDone(Number(amt), code); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); } }}>{tx('Complete', 'مکمل کریں')}</button>
        </div>
      </div>
    </div>
  );
}
