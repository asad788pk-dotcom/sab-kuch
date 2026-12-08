'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DEMO } from '@/lib/api';
import { getMe, requireApprovedStore } from '@/lib/me';
import { getSession, setSession, type Session } from '@/lib/session';
import { getSocket } from '@/lib/socket';
import { kindLabel, num, rupees, rxApi, rxName, type InboxRow, type RxDetail } from '@/lib/rx';
import { Shell } from './Shell';
import { RxReview } from './RxReview';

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
  const [now, setNow] = useState(() => Date.now());
  const [closed, setClosed] = useState(false);

  useEffect(() => {
    const s = getSession();
    if (!s && !DEMO) { window.location.href = './login/'; return; }
    requireApprovedStore().then((ok) => {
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
      setSelected((cur) => cur ?? r.find((x) => !x.my_quotation_id)?.id ?? null);
      if (!DEMO) getMe().then((me) => setClosed(me.stores.find((x) => x.id === session.storeId)?.is_open === false)).catch(() => {});
    } catch (e) {
      setError((e as Error).message);
    }
  }, [session]);

  // New requests: socket push when live, plus a 5 second refresh as a safety net.
  useEffect(() => {
    if (!session) return;
    load();
    const t = setInterval(() => { load(); setNow(Date.now()); }, 5000);
    const sock = DEMO ? null : getSocket(session.accessToken);
    sock?.on('rx.new_request', load);
    sock?.on('rx.request_closed', load);
    return () => {
      clearInterval(t);
      sock?.off('rx.new_request', load);
      sock?.off('rx.request_closed', load);
    };
  }, [session, load]);

  useEffect(() => {
    if (!session || !selected) return setDetail(null);
    let live = true;
    setDetail(null);
    rxApi.view(session.storeId, selected).then((d) => live && setDetail(d)).catch((e) => live && setError((e as Error).message));
    return () => { live = false; };
  }, [session, selected]);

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
              <h1 className="text-2xl font-extrabold tracking-tight">Naye nuskhay</h1>
              <p className="text-sm text-black/55">Qareeb ke customers · har 5 second taaza</p>
            </div>
            <span className="rounded-full bg-brand px-2.5 py-0.5 text-sm font-bold text-white">{open.length}</span>
          </header>
          {error && <p className="mx-5 mb-2 rounded-lg bg-red-50 p-2 text-sm text-red-700">{error}</p>}
          {closed && (
            <p className="mx-5 mb-2 rounded-lg bg-warnbg p-2 text-sm font-semibold text-warn">
              Dukaan band hai, is liye naye nuskhay nahi aa rahe. Menu mein &quot;Dukaan kholein&quot; dabayein: qareeb ke abhi wale nuskhay foran yahan aa jayenge.
            </p>
          )}
          <ul className="flex gap-2 overflow-x-auto px-3 pb-3 lg:block lg:space-y-2 lg:overflow-visible">
            {open.length === 0 && <li className="px-2 py-6 text-black/50">Abhi koi naya nuskha nahi.</li>}
            {open.map((r) => {
              const conf = r.ai_overall_confidence == null ? null : Math.round(num(r.ai_overall_confidence) * 100);
              const left = minutesLeft(r.expires_at, now);
              return (
                <li key={r.id} className="w-64 shrink-0 lg:w-auto">
                  <button
                    onClick={() => setSelected(r.id)}
                    className={`w-full rounded-2xl border p-3 text-left transition ${selected === r.id ? 'border-brand bg-brand/5 ring-2 ring-brand' : 'border-line hover:border-black/30'}`}
                  >
                    <div className="flex items-center justify-between">
                      <b>{rxName(r.id, r.kind)}</b>
                      <span className={`text-sm font-semibold ${left < 10 ? 'text-brand' : 'text-black/55'}`}>{left} min baqi</span>
                    </div>
                    <div className="mt-1 text-sm text-black/60">
                      {(r.distance_m / 1000).toFixed(1)} km · {r.ai_line_count ? `${r.ai_line_count} dawaiyan` : 'AI parh nahi saka'}{r.kind && r.kind !== 'prescription' ? ` · ${kindLabel(r.kind)}` : ''}
                    </div>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {conf != null && r.kind !== 'medicine_list' && <span className={`rounded-full px-2 py-0.5 text-[13px] font-semibold ${conf >= 85 ? 'bg-okbg text-ok' : 'bg-warnbg text-warn'}`}>AI {conf}%</span>}
                      {r.status === 'ocr_failed' && <span className="rounded-full bg-warnbg px-2 py-0.5 text-[13px] font-semibold text-warn">Khud parhein</span>}
                      {r.ai_flags?.includes('not_a_prescription') && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[13px] font-semibold text-red-700">AI: nuskha nahi laga</span>}
                      {r.ai_flags?.includes('controlled_substance') && <span className="rounded-full bg-red-50 px-2 py-0.5 text-[13px] font-semibold text-red-700">Controlled dawai</span>}
                    </div>
                  </button>
                </li>
              );
            })}
          </ul>
          {done.length > 0 && (
            <div className="hidden px-5 pb-5 lg:block">
              <h2 className="mb-2 mt-3 text-sm font-semibold text-black/55">Qeemat bhej di ({done.length})</h2>
              {done.map((r) => (
                <div key={r.id} className="flex justify-between border-t border-line py-2 text-sm">
                  <span>{rxName(r.id)}</span><span className="font-semibold text-ok">Customer ka intezar</span>
                </div>
              ))}
            </div>
          )}
        </section>
        <section className="min-w-0 p-4 md:p-6">
          {!selected && <Empty />}
          {selected && !detail && <p className="p-6 text-black/50">Nuskha khul raha hai…</p>}
          {detail && (
            <RxReview
              key={detail.id}
              rx={detail}
              session={session}
              now={now}
              onSent={(total) => after(`${rxName(detail.id)}: qeemat bhej di (${rupees(total)}). Customer ke faislay ka intezar.`)}
              onDeclined={() => after(`${detail.id} chhor diya.`)}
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
        <div className="text-xl font-bold text-plum">Koi nuskha chunein</div>
        <p className="mt-1">Baayein list mein se naya nuskha kholein.</p>
      </div>
    </div>
  );
}
