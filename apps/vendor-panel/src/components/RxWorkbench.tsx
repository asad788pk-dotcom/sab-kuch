'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DEMO } from '@/lib/api';
import { getMe, requireApprovedStore } from '@/lib/me';
import { getSession, setSession, type Session } from '@/lib/session';
import { getSocket } from '@/lib/socket';
import { kindLabel, num, rupees, rxApi, rxName, supplyLabel, type InboxRow, type RxDetail } from '@/lib/rx';
import { Countdown, left, useNow } from '@/lib/timer';
import { Shell } from './Shell';
import { RxChat } from './RxChat';
import { RxReview } from './RxReview';
import { tx } from '@/lib/lang';

function minutesLeft(iso: string, now: number) {
  return Math.max(0, Math.round((new Date(iso).getTime() - now) / 60_000));
}

export function RxWorkbench() {
  const [session, setS] = useState<Session | null>(null);
  const [ready, setReady] = useState(false);
  const [rows, setRows] = useState<InboxRow[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [detail, setDetail] = useState<RxDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const now = useNow();
  const [closed, setClosed] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const s = getSession();
    if (!s && !DEMO) { window.location.href = './login/'; return; }
    requireApprovedStore(['rx']).then((ok) => {
      if (!ok) return;
      setS(s);
      setReady(true);
    });
  }, []);

  const load = useCallback(async () => {
    if (!session) return;
    try {
      const r = await rxApi.inbox(session.storeId);
      setRows(r);
      setError(null);
      const want = new URLSearchParams(window.location.search).get('id');
      setSelected((cur) => cur ?? (want && r.some((x) => x.id === want) ? want : null) ?? r.find((x) => !x.my_quotation_id && x.accepted_at)?.id ?? null);
      if (!DEMO) getMe().then((me) => setClosed(me.stores.find((x) => x.id === session.storeId)?.is_open === false)).catch(() => {});
    } catch (e) {
      setError((e as Error).message);
    }
  }, [session]);

  // New requests: socket push when live, plus a 5 second refresh as a safety net.
  useEffect(() => {
    if (!session) return;
    load();
    const t = setInterval(load, 5000);
    const sock = DEMO ? null : getSocket(session.accessToken);
    // The AI reading arrives a few seconds after the photo: refresh the open prescription if it had none.
    const onNew = (p: { requestId: string; extraction: unknown }) => {
      load();
      if (p.extraction) setDetail((d) => (d && d.id === p.requestId && !d.ai_extracted_data ? (setReloadKey((k) => k + 1), d) : d));
    };
    sock?.on('rx.new_request', onNew);
    sock?.on('rx.request_closed', load);
    return () => {
      clearInterval(t);
      sock?.off('rx.new_request', onNew);
      sock?.off('rx.request_closed', load);
    };
  }, [session, load]);

  useEffect(() => {
    if (!session || !selected) return setDetail(null);
    let live = true;
    setDetail(null);
    rxApi.view(session.storeId, selected).then((d) => live && setDetail(d)).catch((e) => live && setError((e as Error).message));
    return () => { live = false; };
  }, [session, selected, reloadKey]);

  const open = useMemo(() => rows.filter((r) => !r.my_quotation_id), [rows]);
  const done = useMemo(() => rows.filter((r) => r.my_quotation_id), [rows]);

  if (!ready || !session) return null;

  const flash = (t: string) => { setToast(t); setTimeout(() => setToast(null), 3500); };
  const after = async (msg: string) => {
    flash(msg);
    setSelected(null); // load() then opens the next waiting prescription
    await load();
  };

  return (
    <Shell storeName={DEMO ? 'Ali Medical Store, Gulgasht' : session.phone} onLogout={() => { setSession(null); window.location.href = './login/'; }}>
      <div className="grid min-h-screen lg:grid-cols-[300px_minmax(0,1fr)]">
        <section className="border-b border-line bg-white lg:border-b-0 lg:border-r">
          <header className="flex items-end justify-between px-5 pb-3 pt-5">
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight">{tx('New prescriptions', 'نئے نسخے')}</h1>
              <p className="text-sm text-black/55">{tx('Nearby customers · refreshed every 5 seconds', 'قریب کے کسٹمر · ہر 5 سیکنڈ تازہ')}</p>
            </div>
            <span className="rounded-full bg-brand px-2.5 py-0.5 text-sm font-bold text-white">{open.length}</span>
          </header>
          {error && <p className="mx-5 mb-2 rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
          {closed && (
            <p className="mx-5 mb-2 rounded-lg bg-warnbg p-2 text-sm font-semibold text-warn">
              {tx('The shop is closed, so no new prescriptions are coming. Press "Open shop" in the menu: nearby prescriptions will appear here at once.', 'دکان بند ہے، اس لیے نئے نسخے نہیں آ رہے۔ مینو میں "دکان کھولیں" دبائیں: قریب کے ابھی والے نسخے فوراً یہاں آ جائیں گے۔')}
            </p>
          )}
          <ul className="flex gap-2 overflow-x-auto px-3 pb-3 lg:block lg:space-y-2 lg:overflow-visible">
            {open.length === 0 && <li className="px-2 py-6 text-black/50">{tx('No new prescriptions right now.', 'ابھی کوئی نیا نسخہ نہیں۔')}</li>}
            {open.map((r) => {
              const conf = r.ai_overall_confidence == null ? null : Math.round(num(r.ai_overall_confidence) * 100);
              const minsLeft = minutesLeft(r.expires_at, now);
              return (
                <li key={r.id} className="w-64 shrink-0 lg:w-auto">
                  <button
                    onClick={() => setSelected(r.id)}
                    className={`w-full rounded-2xl border p-3 text-left transition ${selected === r.id ? 'border-brand bg-brand/5 ring-2 ring-brand' : 'border-line hover:border-black/30'}`}
                  >
                    <div className="flex items-center justify-between">
                      <b>{rxName(r.id, r.kind)}</b>
                      {(() => {
                        const due = r.accepted_at ? r.quote_by : r.accept_by;
                        const l = left(due, now);
                        return <span className={`tabular-nums text-sm font-bold ${r.accepted_at ? 'text-plum' : 'text-brand'}`}>{l ? `${r.accepted_at ? tx('Price', 'قیمت') : tx('Accept', 'قبول')} ${l}` : tx(`${minsLeft} min`, `${minsLeft} منٹ`)}</span>;
                      })()}
                    </div>
                    <div className="mt-1 text-sm text-black/60">
                      {(r.distance_m / 1000).toFixed(1)} {tx('km ·', 'کلومیٹر ·')} {r.ai_reading ? tx('AI is reading…', 'AI پڑھ رہا ہے…') : r.ai_line_count ? tx(`${r.ai_line_count} medicines`, `${r.ai_line_count} دوائیاں`) : tx('AI could not read it', 'AI پڑھ نہیں سکا')}{r.kind && r.kind !== 'prescription' ? ` · ${kindLabel(r.kind)}` : ''}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {conf != null && r.kind !== 'medicine_list' && <span className={`rounded-full px-2 py-0.5 text-[13px] font-semibold ${conf >= 85 ? 'bg-okbg text-ok' : 'bg-warnbg text-warn'}`}>AI {conf}%</span>}
                      {r.status === 'ocr_failed' && <span className="rounded-full bg-warnbg px-2 py-0.5 text-[13px] font-semibold text-warn">{tx('Read yourself', 'خود پڑھیں')}</span>}
                      {r.supply_days ? <span className="rounded-full bg-warnbg px-2 py-0.5 text-[13px] font-semibold text-warn">{tx('Only', 'صرف')} {supplyLabel(r.supply_days)}</span> : null}
                      {r.ai_flags?.includes('not_a_prescription') && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[13px] font-semibold text-red-700">{tx('AI: does not look like a prescription', 'AI: نسخہ نہیں لگا')}</span>}
                      {r.ai_flags?.includes('controlled_substance') && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[13px] font-semibold text-red-700">{tx('Controlled medicine', 'کنٹرولڈ دوائی')}</span>}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
          {done.length > 0 && (
            <div className="hidden px-5 pb-5 lg:block">
              <h2 className="mb-2 mt-3 text-sm font-semibold text-black/55">{tx('Price sent (', 'قیمت بھیج دی (')}{done.length})</h2>
              {done.map((r) => (
                <div key={r.id} className="flex justify-between border-t border-line py-2 text-sm">
                  <span>{rxName(r.id)}</span>
                  {r.my_quotation_status === 'rejected'
                    ? <span className="font-semibold text-black/50">{tx('Customer declined', 'کسٹمر نے منع کر دیا')}</span>
                    : <span className="font-semibold text-ok">{tx('Waiting for customer', 'کسٹمر کا انتظار')}</span>}
                </div>
              ))}
            </div>
          )}
        </section>
        <section className="min-w-0 p-4 md:p-6">
          {!selected && <Empty />}
          {selected && !detail && <p className="p-6 text-black/50">{tx('Opening prescription…', 'نسخہ کھل رہا ہے…')}</p>}
          {detail && (() => {
            const row = rows.find((x) => x.id === detail.id);
            if (!row || row.my_quotation_id) return null;
            return (
              <div className="mb-4 grid gap-2 sm:grid-cols-[1fr_auto]">
                {row.accepted_at
                  ? <Countdown label={tx('Time to send price', 'قیمت بھیجنے کا وقت')} start={row.accepted_at} due={row.quote_by} now={now} />
                  : <Countdown label={tx('Time to accept', 'قبول کرنے کا وقت')} start={row.notified_at} due={row.accept_by} now={now} />}
                {!row.accepted_at && (
                  <button onClick={async () => { try { await rxApi.accept(session.storeId, row.id); await load(); } catch (e) { setError((e as Error).message); } }}
                    className="h-12 rounded-xl bg-brand px-5 font-bold text-white">{tx('Accept', 'قبول کریں')}</button>
                )}
              </div>
            );
          })()}
          {detail && !DEMO && rows.find((x) => x.id === detail.id)?.accepted_at && (
            <RxChat key={detail.id} storeId={session.storeId} requestId={detail.id} token={session.accessToken} />
          )}
          {detail && !detail.ai_extracted_data && rows.find((x) => x.id === detail.id)?.ai_reading && (
            <p className="mb-3 rounded-xl bg-okbg p-3 text-sm font-semibold text-ok">{tx('AI is reading the prescription; medicines will appear here in a few seconds. You can also start yourself from the photo.', 'AI نسخہ پڑھ رہا ہے، دوائیاں چند سیکنڈ میں یہاں آ جائیں گی۔ آپ تصویر دیکھ کر خود بھی شروع کر سکتے ہیں۔')}</p>
          )}
          {detail && (
            <RxReview
              key={`${detail.id}-${reloadKey}`}
              rx={detail}
              session={session}
              now={now}
              onSent={(total) => after(tx(`${rxName(detail.id)}: price sent (${rupees(total)}). Waiting for the customer's decision.`, `${rxName(detail.id)}: قیمت بھیج دی (${rupees(total)})۔ کسٹمر کے فیصلے کا انتظار۔`))}
              onDeclined={() => after(tx(`${detail.id} skipped.`, `${detail.id} چھوڑ دیا۔`))}
            />
          )}
        </section>
      </div>
      {toast && (
        <div role="status" className="fixed bottom-5 left-1/2 z-50 w-max max-w-[calc(100vw-32px)] -translate-x-1/2 rounded-xl bg-plum px-4 py-3 text-white shadow-lg">{toast}</div>
      )}
    </Shell>
  );
}

function Empty() {
  return (
    <div className="grid h-full min-h-[50vh] place-items-center text-center text-black/55">
      <div>
        <div className="text-xl font-bold text-plum">{tx('Choose a prescription', 'کوئی نسخہ چنیں')}</div>
        <p className="mt-1">{tx('Open a new prescription from the list.', 'فہرست میں سے نیا نسخہ کھولیں۔')}</p>
      </div>
    </div>
  );
}
