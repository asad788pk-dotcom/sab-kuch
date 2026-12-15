'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, fileUrl } from '@/lib/api';
import { getSession } from '@/lib/session';
import { getSocket } from '@/lib/socket';
import { ding } from '@/lib/timer';
import { inPartnerApp, openOutside } from '@/lib/app-bridge';
import { tx } from '@/lib/lang';

/** topic: booking (a service job), order (an order), shop (a customer's question before ordering). */
export type Topic = 'booking' | 'order' | 'shop';
export interface PhotoMsg { id: string; sender: 'customer' | 'store' | 'office'; body: string | null; image_url: string | null; link_url: string | null; created_at: string }
interface Thread { topic: Topic; id: string; title: string; subtitle: string | null; canSend: boolean }

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
const MAX_PHOTO = 8 * 1024 * 1024;

export const photoChat = {
  read: (storeId: string, topic: Topic, id: string) =>
    api<{ thread: Thread; messages: PhotoMsg[] }>(`/partner/${storeId}/chat/${topic}/${id}`),
  send: (storeId: string, topic: Topic, id: string, m: { body?: string; link?: string; photo?: File }) => {
    const f = new FormData();
    if (m.body) f.append('body', m.body);
    if (m.link) f.append('link', m.link);
    if (m.photo) f.append('photo', m.photo);
    return api<PhotoMsg>(`/partner/${storeId}/chat/${topic}/${id}`, { method: 'POST', body: f });
  },
};

/** Opens the printable bill (order or service job) in a new tab; the browser's print screen also saves a PDF. */
export async function openBill(kind: 'order' | 'booking', id: string) {
  if (inPartnerApp()) {
    // Android partner app: the bill opens in the phone's browser, which prints it or saves it as PDF.
    try { const r = await api<{ url: string }>(`/bills/${kind}/${id}/link`); openOutside(fileUrl(r.url)); }
    catch (e) { alert((e as Error).message); }
    return;
  }
  // Open the tab first (inside the click), so the browser doesn't block it as a pop-up.
  const w = window.open('', '_blank');
  try {
    const r = await api<{ url: string }>(`/bills/${kind}/${id}/link`);
    if (w) w.location.href = fileUrl(r.url); else window.location.href = fileUrl(r.url);
  } catch (e) {
    w?.close();
    alert((e as Error).message);
  }
}

export function BillButton({ kind, id, className = '' }: { kind: 'order' | 'booking'; id: string; className?: string }) {
  return (
    <button type="button" onClick={() => openBill(kind, id)} className={`h-10 rounded-xl border border-line bg-white px-3 font-semibold ${className}`}>
      {tx('🖨 Bill print / PDF', '🖨 بل پرنٹ / PDF')}
    </button>
  );
}

/** Tells a photo file apart from anything else the customer's or the shop's computer offers. */
function checkPhoto(f: File): string | null {
  if (!PHOTO_TYPES.includes(f.type)) return tx('Only a photo (JPG, PNG or WEBP) can be added.', 'صرف تصویر (JPG, PNG یا WEBP) لگ سکتی ہے۔');
  if (f.size > MAX_PHOTO) return tx('The photo is larger than 8 MB. Use a smaller photo.', 'تصویر 8 MB سے بڑی ہے۔ چھوٹی تصویر لگائیں۔');
  return null;
}

/**
 * Photos, internet links and text between the business and the customer. On a phone the photo button
 * opens the camera or gallery; on a computer it opens the file picker (a picture saved from the internet works too).
 */
export function PhotoChat({ topic, id, startOpen = true, title }: { topic: Topic; id: string; startOpen?: boolean; title?: string }) {
  const storeId = getSession()?.storeId ?? '';
  const token = getSession()?.accessToken ?? '';
  const [thread, setThread] = useState<Thread | null>(null);
  const [msgs, setMsgs] = useState<PhotoMsg[]>([]);
  const [open, setOpen] = useState(startOpen);
  const [text, setText] = useState('');
  const [link, setLink] = useState('');
  const [showLink, setShowLink] = useState(false);
  const [photos, setPhotos] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [big, setBig] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);

  const load = useCallback(() => photoChat.read(storeId, topic, id)
    .then((r) => { setThread(r.thread); setMsgs(r.messages); })
    .catch((e) => setErr((e as Error).message)), [storeId, topic, id]);

  useEffect(() => {
    if (!open) return;
    load();
    const sock = getSocket(token);
    const on = (p: { topic: Topic; topicId: string; message: PhotoMsg }) => {
      if (p.topic !== topic || p.topicId !== id) return;
      setMsgs((m) => (m.some((x) => x.id === p.message.id) ? m : [...m, p.message]));
      if (p.message.sender === 'customer') ding();
    };
    sock.on('chat.message', on);
    // Photo links are signed for an hour: reload now and then (also covers a dropped socket).
    const t = setInterval(load, 30_000);
    return () => { sock.off('chat.message', on); clearInterval(t); };
  }, [open, load, token, topic, id]);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [msgs, open]);

  const pick = (fs: FileList | null) => {
    if (!fs) return;
    const next = [...photos];
    for (const f of Array.from(fs)) {
      const bad = checkPhoto(f);
      if (bad) { setErr(bad); continue; }
      if (next.length < 4) next.push(f);
    }
    setPhotos(next);
    if (file.current) file.current.value = '';
  };

  const send = async () => {
    const body = text.trim();
    const l = link.trim();
    if (!body && !l && photos.length === 0) return;
    setBusy(true); setErr(null);
    try {
      const out: PhotoMsg[] = [];
      out.push(await photoChat.send(storeId, topic, id, { body: body || undefined, link: l ? (/^https?:\/\//i.test(l) ? l : `https://${l}`) : undefined, photo: photos[0] }));
      for (const p of photos.slice(1)) out.push(await photoChat.send(storeId, topic, id, { photo: p }));
      setMsgs((x) => [...x, ...out.filter((o) => !x.some((y) => y.id === o.id))]);
      setText(''); setLink(''); setShowLink(false); setPhotos([]);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  const fromCustomer = msgs.filter((m) => m.sender === 'customer').length;
  return (
    <section className="mb-4 rounded-2xl border border-line bg-white">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left">
        <span className="font-bold">{title ?? tx('Photos / chat with customer', 'کسٹمر سے تصویر / بات')}</span>
        <span className="shrink-0 text-sm text-black/55">{msgs.length ? tx(`${msgs.length} messages` + (fromCustomer ? ` · ${fromCustomer} from customer` : ''), `${msgs.length} پیغام` + (fromCustomer ? ` · ${fromCustomer} کسٹمر کے` : '')) : tx('Photo, link, message', 'تصویر، لنک، پیغام')} {open ? '▲' : '▼'}</span>
      </button>
      {open && (
        <div className="border-t border-line p-3">
          <div ref={list} className="max-h-96 space-y-2 overflow-y-auto">
            {msgs.length === 0 && <p className="text-sm text-black/50">{tx('No messages yet. You can send a photo of your item, a web link or a message.', 'ابھی کوئی پیغام نہیں۔ آپ اپنے سامان کی تصویر، انٹرنیٹ کا لنک یا پیغام بھیج سکتے ہیں۔')}</p>}
            {msgs.map((m) => {
              const mine = m.sender === 'store';
              return (
                <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
                  <div className={`max-w-[85%] rounded-2xl px-2 py-2 text-[15px] ${mine ? 'bg-plum text-white' : m.sender === 'office' ? 'bg-amber-50' : 'bg-screen'}`}>
                    {m.image_url && (
                      <button type="button" onClick={() => setBig(fileUrl(m.image_url!))} className="block" aria-label={tx('Enlarge photo', 'تصویر بڑی کریں')}>
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={fileUrl(m.image_url)} alt={tx('Sent photo', 'بھیجی گئی تصویر')} className="max-h-60 max-w-full rounded-xl object-cover" />
                      </button>
                    )}
                    {m.link_url && (
                      <a href={m.link_url} target="_blank" rel="noopener noreferrer nofollow" className={`mt-1 block break-all px-1 underline ${mine ? 'text-white' : 'text-brand'}`}>
                        🔗 {m.link_url}
                      </a>
                    )}
                    {m.body && <p className="mt-1 whitespace-pre-wrap px-1">{m.body}</p>}
                    <div className={`mt-0.5 px-1 text-[11px] ${mine ? 'text-white/60' : 'text-black/45'}`}>
                      {mine ? tx('You', 'آپ') : m.sender === 'office' ? tx('SAB KUCH office', 'SAB KUCH آفس') : tx('Customer', 'کسٹمر')} · {new Date(m.created_at).toLocaleTimeString('en-PK', { hour: 'numeric', minute: '2-digit' })}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
          {err && <p className="mt-2 rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
          {thread && !thread.canSend ? (
            <p className="mt-3 rounded-lg bg-screen p-2 text-sm text-black/60">{tx('You can see the customer\'s photos. Accept the job first to reply.', 'کسٹمر کی تصویریں دیکھ سکتے ہیں۔ جواب دینے کے لیے پہلے کام قبول کریں۔')}</p>
          ) : (
            <div className="mt-3 space-y-2">
              {(photos.length > 0 || showLink) && (
                <div className="flex flex-wrap items-center gap-2">
                  {photos.map((p, i) => (
                    <span key={i} className="flex items-center gap-1 rounded-full bg-screen px-3 py-1 text-sm">
                      🖼 {p.name.slice(0, 24)}
                      <button type="button" aria-label={tx('Remove', 'ہٹائیں')} onClick={() => setPhotos(photos.filter((_, j) => j !== i))} className="ml-1 text-black/50">✕</button>
                    </span>
                  ))}
                  {showLink && (
                    <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://… (internet ka link)" maxLength={800} aria-label={tx('Web link', 'انٹرنیٹ کا لنک')}
                      className="h-10 min-w-[220px] flex-1 rounded-xl border border-line px-3" />
                  )}
                </div>
              )}
              <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); send(); }}>
                <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => pick(e.target.files)} />
                <button type="button" onClick={() => file.current?.click()} disabled={busy || photos.length >= 4}
                  className="h-11 shrink-0 rounded-xl border border-line bg-white px-3 font-semibold">{tx('📷 Photo', '📷 تصویر')}</button>
                <button type="button" onClick={() => setShowLink((s) => !s)} className="h-11 shrink-0 rounded-xl border border-line bg-white px-3 font-semibold">{tx('🔗 Link', '🔗 لنک')}</button>
                <input value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} placeholder={tx('Write a message…', 'پیغام لکھیں…')} aria-label={tx('Message for the customer', 'کسٹمر کے لیے پیغام')}
                  className="h-11 min-w-[160px] flex-1 rounded-xl border border-line px-3" />
                <button disabled={busy || (!text.trim() && !link.trim() && photos.length === 0)} className="h-11 shrink-0 rounded-xl bg-plum px-4 font-semibold text-white disabled:opacity-40">
                  {busy ? '…' : tx('Send', 'بھیجیں')}
                </button>
              </form>
              <p className="text-xs text-black/45">{tx('Do not ask for the customer\'s number or payment details here. The customer sees only your code name.', 'کسٹمر کا نمبر یا ادائیگی کی تفصیل یہاں نہ مانگیں۔ کسٹمر کو صرف آپ کا کوڈ نام نظر آتا ہے۔')}</p>
            </div>
          )}
        </div>
      )}
      {big && (
        <div role="dialog" aria-label={tx('Photo', 'تصویر')} onClick={() => setBig(null)} className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={big} alt={tx('Large photo', 'بڑی تصویر')} className="max-h-full max-w-full rounded-xl" />
        </div>
      )}
    </section>
  );
}
