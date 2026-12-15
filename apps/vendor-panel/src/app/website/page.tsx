'use client';
import { useCallback, useEffect, useState } from 'react';
import { Shell } from '@/components/Shell';
import { DEMO } from '@/lib/api';
import { connectionApi, publicLink, rs, type Connection } from '@/lib/biz';
import { requireApprovedStore } from '@/lib/me';
import { getSession, setSession, type Session } from '@/lib/session';
import { tx } from '@/lib/lang';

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

  if (DEMO) return <main className="p-6"><h1 className="text-xl font-semibold">{tx('Website (not in demo)', 'ویب سائٹ (ڈیمو میں نہیں)')}</h1></main>;
  if (!session) return null;
  const sid = session.storeId;
  const link = c ? publicLink(c.orderPagePath) : '';
  const embed = `<iframe src="${link}" style="width:100%;max-width:520px;height:720px;border:0" title="SAB KUCH order"></iframe>`;
  const box = 'rounded-2xl border border-line bg-white p-4';

  return (
    <Shell page="website" storeName={session.phone} onLogout={() => { setSession(null); window.location.href = '/login/'; }}>
      <main className="max-w-3xl space-y-4 p-4 md:p-6">
        <h1 className="text-3xl font-extrabold tracking-tight">{tx('Connect your website', 'اپنی ویب سائٹ سے جوڑیں')}</h1>
        <p className="text-black/60">{tx('Orders from your website, Facebook or WhatsApp also come to this panel, and SAB KUCH riders deliver them.', 'آپ کی ویب سائٹ، فیس بک یا واٹس ایپ سے آنے والے آرڈر بھی اسی پینل میں آئیں گے، اور SAB KUCH کے رائیڈر ڈیلیور کریں گے۔')}</p>
        {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
        {c && (
          <>
            <section className={box}>
              <h2 className="text-lg font-bold">{tx('1. Order link (easiest)', '1. آرڈر کا لنک (سب سے آسان)')}</h2>
              <p className="text-[15px] text-black/60">{tx('Put this link on a button on your website, your Facebook page or your WhatsApp status.', 'یہ لنک اپنی ویب سائٹ کے بٹن، فیس بک پیج یا واٹس ایپ اسٹیٹس پر لگا دیں۔')}</p>
              <div className="mt-2 flex gap-2"><input readOnly className="h-11 w-full rounded-xl border border-line px-3" value={link} />
                <button className="h-11 rounded-xl border border-line px-4 font-semibold" onClick={() => copy(link, 'link')}>{copied === 'link' ? tx('Copied', 'کاپی ہو گیا') : tx('Copy', 'کاپی')}</button></div>
              <p className="mt-3 text-sm text-black/55">{tx('To show the form inside your website, give this code to your developer:', 'ویب سائٹ کے اندر فارم دکھانا ہو تو ڈیولپر کو یہ کوڈ دیں:')}</p>
              <div className="mt-1 flex gap-2"><input readOnly className="h-11 w-full rounded-xl border border-line px-3 font-mono text-sm" value={embed} />
                <button className="h-11 rounded-xl border border-line px-4 font-semibold" onClick={() => copy(embed, 'embed')}>{copied === 'embed' ? tx('Copied', 'کاپی ہو گیا') : tx('Copy', 'کاپی')}</button></div>
            </section>

            <section className={box}>
              <h2 className="text-lg font-bold">{tx('2. API key for developers', '2. ڈیولپر کے لیے API key')}</h2>
              <p className="text-[15px] text-black/60">{tx('If your website has its own checkout, the developer can send orders directly to', 'اگر ویب سائٹ کا اپنا چیک آؤٹ ہے تو ڈیولپر آرڈر سیدھا')} <span className="font-mono">{publicLink('/v1/external/orders')}</span> {tx('. When the status changes we send a signed notice to your webhook.', 'پر بھیج سکتا ہے۔ اسٹیٹس بدلنے پر ہم آپ کے webhook پر signed خبر بھیجتے ہیں۔')}</p>
              <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
                {c.keys.map((k) => (
                  <li key={k.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                    <div className="min-w-0"><span className="font-semibold">{k.label}</span> <span className="font-mono text-sm text-black/55">{k.key_prefix}…</span>
                      <div className="truncate text-sm text-black/55">{k.webhook_url ?? tx('No webhook', 'Webhook نہیں')}</div></div>
                    {k.revoked_at ? <span className="text-sm text-black/50">{tx('Off', 'بند')}</span> : (
                      <span className="flex gap-1.5">
                        <button className="rounded-lg border border-line px-2 py-1 text-sm" onClick={() => { const u = window.prompt(tx('Webhook link (https://…), empty = remove', 'Webhook لنک (https://…)، خالی = ہٹا دیں'), k.webhook_url ?? ''); if (u !== null) void act(() => connectionApi.editKey(sid, k.id, u.trim() || null)); }}>Webhook</button>
                        <button className="rounded-lg border border-red-200 px-2 py-1 text-sm text-red-700" onClick={() => { if (window.confirm(tx('Turn off this key?', 'یہ key بند کریں؟'))) void act(() => connectionApi.revoke(sid, k.id)); }}>{tx('Turn off', 'بند کریں')}</button>
                      </span>
                    )}
                  </li>
                ))}
                {c.keys.length === 0 && <li className="p-3 text-black/50">{tx('No keys yet.', 'ابھی کوئی key نہیں۔')}</li>}
              </ul>
              {fresh ? (
                <div className="mt-3 rounded-xl bg-warnbg p-3">
                  <div className="text-sm font-semibold text-warn">{tx('The key and secret are shown only now. Give them to the developer safely.', 'Key اور secret صرف ابھی دکھیں گے۔ ڈیولپر کو محفوظ طریقے سے دیں۔')}</div>
                  <div className="mt-2 text-sm">API key</div><div className="select-all break-all font-mono font-bold">{fresh.apiKey}</div>
                  <div className="mt-2 text-sm">Webhook secret</div><div className="select-all break-all font-mono">{fresh.webhookSecret}</div>
                  <button className="mt-3 h-10 rounded-xl border border-line px-4 font-semibold" onClick={() => setFresh(null)}>{tx('I have saved it', 'میں نے محفوظ کر لی')}</button>
                </div>
              ) : (
                <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
                  <input className="h-11 rounded-xl border border-line px-3" placeholder={tx('Name, e.g. website', 'نام، جیسے website')} value={label} onChange={(e) => setLabel(e.target.value)} />
                  <input className="h-11 rounded-xl border border-line px-3" placeholder={tx('Webhook (optional) https://…', 'Webhook (اختیاری) https://…')} value={hook} onChange={(e) => setHook(e.target.value)} />
                  <button className="h-11 rounded-xl bg-brand px-4 font-bold text-white" onClick={() => act(async () => {
                    const k = await connectionApi.newKey(sid, { label: label || undefined, webhookUrl: hook || undefined });
                    setFresh({ apiKey: k.apiKey, webhookSecret: k.webhookSecret }); setLabel(''); setHook('');
                  })}>{tx('New key', 'نئی key')}</button>
                </div>
              )}
            </section>

            {c.recentOrders.length > 0 && (
              <section className={box}>
                <h2 className="text-lg font-bold">{tx('Orders from your website', 'ویب سائٹ سے آئے آرڈر')}</h2>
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
