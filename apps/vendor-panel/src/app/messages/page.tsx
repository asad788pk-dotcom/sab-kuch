'use client';
import { useCallback, useEffect, useState } from 'react';
import { PhotoChat, type Topic } from '@/components/PhotoChat';
import { Shell } from '@/components/Shell';
import { api, DEMO } from '@/lib/api';
import { requireApprovedStore } from '@/lib/me';
import { getSession, setSession, type Session } from '@/lib/session';
import { getSocket } from '@/lib/socket';
import { ding } from '@/lib/timer';

interface Row {
  topic: Topic; id: string; number: string | null; customer_name: string;
  last_body: string | null; last_is_photo: boolean; last_sender: string; last_at: string; unread: number;
}
const WHAT: Record<Topic, string> = { shop: 'Sawal (order se pehle)', order: 'Order', booking: 'Kaam' };

/** Every photo / message thread with customers: questions before ordering, orders and service jobs. */
export default function MessagesPage() {
  const [session, setS] = useState<Session | null>(null);
  const [rows, setRows] = useState<Row[]>([]);
  const [pick, setPick] = useState<Row | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (DEMO) return;
    const s = getSession();
    if (!s) { window.location.href = '/login/'; return; }
    requireApprovedStore(['shop', 'service']).then((ok) => ok && setS(s));
  }, []);

  const load = useCallback(async () => {
    if (!session) return;
    try { setRows(await api<Row[]>(`/partner/${session.storeId}/chats`)); setErr(null); } catch (e) { setErr((e as Error).message); }
  }, [session]);

  useEffect(() => {
    if (!session) return;
    load();
    const t = setInterval(load, 15000);
    const sock = getSocket(session.accessToken);
    const on = (p: { message: { sender: string } }) => { if (p.message.sender === 'customer') ding(); load(); };
    sock.on('chat.message', on);
    return () => { clearInterval(t); sock.off('chat.message', on); };
  }, [session, load]);

  if (DEMO) return <main className="p-6"><h1 className="text-xl font-semibold">Paigham (demo mein nahi)</h1></main>;
  if (!session) return null;
  return (
    <Shell page="messages" storeName={session.phone} onLogout={() => { setSession(null); window.location.href = '/login/'; }}>
      <main className="p-4 md:p-6">
        <h1 className="text-3xl font-extrabold tracking-tight">Paigham aur tasveerein</h1>
        <p className="text-sm text-black/55">Customer tasveer bhej kar poochte hain (&quot;yeh cheez hai?&quot;, &quot;yeh nalka theek ho jayega?&quot;). Aap bhi apne saman ki tasveer bhej sakte hain.</p>
        {err && <p className="mt-3 rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
        <div className="mt-4 grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
          <ul className="divide-y divide-line self-start rounded-2xl border border-line bg-white">
            {rows.length === 0 && <li className="p-4 text-black/50">Abhi koi paigham nahi. Naya aate hi ghanti bajegi.</li>}
            {rows.map((r) => (
              <li key={`${r.topic}:${r.id}`}>
                <button onClick={() => { setPick(r); setTimeout(load, 1500); }}
                  className={`flex w-full items-start justify-between gap-3 p-3 text-left ${pick?.id === r.id ? 'bg-screen' : 'hover:bg-black/[.02]'}`}>
                  <span className="min-w-0">
                    <span className="block font-semibold">{r.customer_name} · <span className="font-normal text-black/55">{WHAT[r.topic]}{r.number ? ` ${r.number}` : ''}</span></span>
                    <span className="block truncate text-sm text-black/60">
                      {r.last_sender === 'store' ? 'Aap: ' : ''}{r.last_is_photo ? '🖼 Tasveer ' : ''}{r.last_body ?? ''}
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-xs text-black/45">
                    {new Date(r.last_at).toLocaleString('en-PK', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
                    {r.unread > 0 && <span className="mt-1 block rounded-full bg-brand px-2 py-0.5 text-center font-bold text-white">{r.unread}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div>
            {pick
              ? <PhotoChat key={`${pick.topic}:${pick.id}`} topic={pick.topic} id={pick.id} title={`${pick.customer_name} · ${WHAT[pick.topic]}${pick.number ? ` ${pick.number}` : ''}`} />
              : <p className="rounded-2xl border border-dashed border-line p-6 text-center text-black/50">Baat dekhne ke liye baayen se koi paigham chunein.</p>}
          </div>
        </div>
      </main>
    </Shell>
  );
}
