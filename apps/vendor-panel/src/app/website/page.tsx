'use client';
import { useCallback, useEffect, useState } from 'react';
import { Shell } from '@/components/Shell';
import { DEMO } from '@/lib/api';
import { connectionApi, publicLink, rs, type Connection } from '@/lib/biz';
import { requireApprovedStore } from '@/lib/me';
import { getSession, setSession, type Session } from '@/lib/session';

/** Connect the shop's own website / Facebook page: a ready order page link, or an API key for their developer. */
export default function WebsitePage() {
  const [session, setS] = useState<Session | null>(null);
  const [c, setC] = useState<Connection | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [hook, setHook] = useState('');
  const [fresh, setFresh] = useState<{ apiKey: string; webhookSecret: string } | null>(null);
  const [copied, setCopied] = useState('');

  useEffect(() => {
    if (DEMO) return;
    const s = getSession();
    if (!s) { window.location.href = '/login/'; return; }
    requireApprovedStore(['shop', 'service']).then((ok) => ok && setS(s));
  }, []);
  const load = useCallback(() => { if (session) connectionApi.get(session.storeId).then(setC).catch((e) => setErr((e as Error).message)); }, [session]);
  useEffect(() => { load(); }, [load]);

  async function act(f: () => Promise<unknown>) { setErr(null); try { await f(); load(); } catch (e) { setErr((e as Error).message); } }
  const copy = (s: string, what: string) => { void navigator.clipboard?.writeText(s); setCopied(what); setTimeout(() => setCopied(''), 1500); };

  if (DEMO) return <main className="p-6"><h1 className="text-xl font-semibold">Website (demo mein nahi)</h1></main>;
  if (!session) return null;
  const sid = session.storeId;
  const link = c ? publicLink(c.orderPagePath) : '';
  const embed = `<iframe src="${link}" style="width:100%;max-width:520px;height:720px;border:0" title="SAB KUCH order"></iframe>`;
  const box = 'rounded-2xl border border-line bg-white p-4';

  return (
    <Shell page="website" storeName={session.phone} onLogout={() => { setSession(null); window.location.href = '/login/'; }}>
      <main className="max-w-3xl space-y-4 p-4 md:p-6">
        <h1 className="text-3xl font-extrabold tracking-tight">Apni website se jorein</h1>
        <p className="text-black/60">Aap ki website, Facebook ya WhatsApp se aane wale orders bhi isi panel mein aayenge, aur SAB KUCH ke rider deliver karenge.</p>
        {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
        {c && (
          <>
            <section className={box}>
              <h2 className="text-lg font-bold">1. Order ka link (sab se aasaan)</h2>
              <p className="text-[15px] text-black/60">Yeh link apni website ke button, Facebook page ya WhatsApp status par laga dein.</p>
              <div className="mt-2 flex gap-2"><input readOnly className="h-11 w-full rounded-xl border border-line px-3" value={link} />
                <button className="h-11 rounded-xl border border-line px-4 font-semibold" onClick={() => copy(link, 'link')}>{copied === 'link' ? 'Copy ho gaya' : 'Copy'}</button></div>
              <p className="mt-3 text-sm text-black/55">Website ke andar form dikhana ho to developer ko yeh code dein:</p>
              <div className="mt-1 flex gap-2"><input readOnly className="h-11 w-full rounded-xl border border-line px-3 font-mono text-sm" value={embed} />
                <button className="h-11 rounded-xl border border-line px-4 font-semibold" onClick={() => copy(embed, 'embed')}>{copied === 'embed' ? 'Copy ho gaya' : 'Copy'}</button></div>
            </section>

            <section className={box}>
              <h2 className="text-lg font-bold">2. Developer ke liye API key</h2>
              <p className="text-[15px] text-black/60">Agar website ka apna checkout hai to developer order seedha <span className="font-mono">{publicLink('/v1/external/orders')}</span> par bhej sakta hai. Status badalne par hum aap ke webhook par signed khabar bhejte hain.</p>
              <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
                {c.keys.map((k) => (
                  <li key={k.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                    <div className="min-w-0"><span className="font-semibold">{k.label}</span> <span className="font-mono text-sm text-black/55">{k.key_prefix}…</span>
                      <div className="truncate text-sm text-black/55">{k.webhook_url ?? 'Webhook nahi'}</div></div>
                    {k.revoked_at ? <span className="text-sm text-black/50">Band</span> : (
                      <span className="flex gap-1.5">
                        <button className="rounded-lg border border-line px-2 py-1 text-sm" onClick={() => { const u = window.prompt('Webhook link (https://…), khali = hata dein', k.webhook_url ?? ''); if (u !== null) void act(() => connectionApi.editKey(sid, k.id, u.trim() || null)); }}>Webhook</button>
                        <button className="rounded-lg border border-red-200 px-2 py-1 text-sm text-red-700" onClick={() => { if (window.confirm('Yeh key band karein?')) void act(() => connectionApi.revoke(sid, k.id)); }}>Band karein</button>
                      </span>
                    )}
                  </li>
                ))}
                {c.keys.length === 0 && <li className="p-3 text-black/50">Abhi koi key nahi.</li>}
              </ul>
              {fresh ? (
                <div className="mt-3 rounded-xl bg-warnbg p-3">
                  <div className="text-sm font-semibold text-warn">Key aur secret sirf abhi dikhenge. Developer ko mehfooz tareeqe se dein.</div>
                  <div className="mt-2 text-sm">API key</div><div className="select-all break-all font-mono font-bold">{fresh.apiKey}</div>
                  <div className="mt-2 text-sm">Webhook secret</div><div className="select-all break-all font-mono">{fresh.webhookSecret}</div>
                  <button className="mt-3 h-10 rounded-xl border border-line px-4 font-semibold" onClick={() => setFresh(null)}>Maine save kar li</button>
                </div>
              ) : (
                <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
                  <input className="h-11 rounded-xl border border-line px-3" placeholder="Naam, jaise website" value={label} onChange={(e) => setLabel(e.target.value)} />
                  <input className="h-11 rounded-xl border border-line px-3" placeholder="Webhook (optional) https://…" value={hook} onChange={(e) => setHook(e.target.value)} />
                  <button className="h-11 rounded-xl bg-brand px-4 font-bold text-white" onClick={() => act(async () => {
                    const k = await connectionApi.newKey(sid, { label: label || undefined, webhookUrl: hook || undefined });
                    setFresh({ apiKey: k.apiKey, webhookSecret: k.webhookSecret }); setLabel(''); setHook('');
                  })}>Nayi key</button>
                </div>
              )}
            </section>

            {c.recentOrders.length > 0 && (
              <section className={box}>
                <h2 className="text-lg font-bold">Website se aaye orders</h2>
                <ul className="mt-2">{c.recentOrders.map((o) => (
                  <li key={o.id} className="flex flex-wrap justify-between gap-2 border-b border-line py-1.5 text-[15px]">
                    <span>{o.order_number}{o.external_ref && <span className="text-black/50"> ({o.external_ref})</span>}</span><span>{rs(o.total_amount)} · {o.status}</span>
                  </li>))}</ul>
              </section>
            )}
          </>
        )}
      </main>
    </Shell>
  );
}
