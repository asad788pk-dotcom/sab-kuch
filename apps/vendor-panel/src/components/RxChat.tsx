'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { fileUrl } from '@/lib/api';
import { rxApi, type ChatMessage } from '@/lib/rx';
import { getSocket } from '@/lib/socket';
import { ding } from '@/lib/timer';
import { tx } from '@/lib/lang';

/**
 * Chat with the customer about this prescription: typed messages and voice notes (hold-free: tap to
 * start, tap to send). E.g. "Poora course chahiye ya 3 din ka?" before sending prices.
 */
export function RxChat({ storeId, requestId, token }: { storeId: string; requestId: string; token: string }) {
  const [msgs, setMsgs] = useState<ChatMessage[]>([]);
  const [open, setOpen] = useState(true);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [rec, setRec] = useState<{ r: MediaRecorder; started: number } | null>(null);
  const [secs, setSecs] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [big, setBig] = useState<string | null>(null);

  const load = useCallback(() => rxApi.chat(storeId, requestId).then(setMsgs).catch((e) => setErr((e as Error).message)), [storeId, requestId]);
  useEffect(() => {
    load();
    const sock = getSocket(token);
    const on = (p: { requestId: string; message: ChatMessage }) => {
      if (p.requestId !== requestId) return;
      setMsgs((m) => (m.some((x) => x.id === p.message.id) ? m : [...m, p.message]));
      if (p.message.sender === 'customer') { ding(); setOpen(true); }
    };
    sock.on('rx.chat', on);
    return () => { sock.off('rx.chat', on); };
  }, [load, token, requestId]);
  useEffect(() => { list.current?.scrollTo({ top: list.current.scrollHeight }); }, [msgs, open]);
  useEffect(() => {
    if (!rec) return;
    const t = setInterval(() => setSecs(Math.round((Date.now() - rec.started) / 1000)), 250);
    return () => clearInterval(t);
  }, [rec]);

  const sendPhotos = async (fs: FileList | null) => {
    for (const f of Array.from(fs ?? []).slice(0, 4)) {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.type)) { setErr(tx('Only a photo (JPG, PNG or WEBP) can be added.', 'صرف تصویر (JPG, PNG یا WEBP) لگ سکتی ہے۔')); continue; }
      await send({ photo: f });
    }
    if (file.current) file.current.value = '';
  };

  const send = async (m: { body?: string; audio?: Blob; audioSec?: number; photo?: File }) => {
    setBusy(true); setErr(null);
    try {
      const out = await rxApi.say(storeId, requestId, m);
      setMsgs((x) => (x.some((y) => y.id === out.id) ? x : [...x, out]));
      if (m.body) setText('');
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  const mic = async () => {
    if (rec) { rec.r.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const r = new MediaRecorder(stream);
      const parts: Blob[] = [];
      const started = Date.now();
      r.ondataavailable = (e) => e.data.size && parts.push(e.data);
      r.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        setRec(null);
        const sec = Math.max(1, Math.round((Date.now() - started) / 1000));
        send({ audio: new Blob(parts, { type: (r.mimeType || 'audio/webm').split(';')[0] }), audioSec: sec });
      };
      r.start();
      setSecs(0);
      setRec({ r, started });
      setTimeout(() => r.state === 'recording' && r.stop(), 120_000); // 2 minutes at most
    } catch {
      setErr(tx('No microphone permission. Allow the mic in the browser.', 'مائیک کی اجازت نہیں ملی۔ براؤزر میں مائیک کی اجازت دیں۔'));
    }
  };

  const unread = msgs.filter((m) => m.sender === 'customer').length;
  return (
    <section className="mb-4 rounded-2xl border border-line bg-white">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between px-4 py-3 text-left">
        <span className="font-bold">{tx('Talk to the customer', 'کسٹمر سے بات کریں')}</span>
        <span className="text-sm text-black/55">{msgs.length ? tx(`${msgs.length} messages` + (unread ? ` · ${unread} from customer` : ''), `${msgs.length} پیغام` + (unread ? ` · ${unread} کسٹمر کے` : '')) : tx('Ask about quantity or course', 'تعداد یا کورس پوچھیں')} {open ? '▲' : '▼'}</span>
      </button>
      {open && (
        <div className="border-t border-line p-3">
          <div ref={list} className="max-h-64 space-y-2 overflow-y-auto">
            {msgs.length === 0 && <p className="text-sm text-black/50">{tx('e.g. "Do you need the full course (7 days) or only 3 days?" The answer will appear here.', 'مثلاً: "پورا کورس (7 دن) چاہیے یا صرف 3 دن کا؟" جواب یہاں آئے گا۔')}</p>}
            {msgs.map((m) => (
              <div key={m.id} className={`flex ${m.sender === 'store' ? 'justify-end' : 'justify-start'}`}>
                <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-[15px] ${m.sender === 'store' ? 'bg-plum text-white' : 'bg-screen'}`}>
                  {m.image_url && (
                    <button type="button" onClick={() => setBig(fileUrl(m.image_url!))} className="block" aria-label={tx('Enlarge photo', 'تصویر بڑی کریں')}>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={fileUrl(m.image_url)} alt={tx('Chat photo', 'چیٹ کی تصویر')} className="max-h-52 max-w-full rounded-xl object-cover" />
                    </button>
                  )}
                  {m.body && <p className="whitespace-pre-wrap">{m.body}</p>}
                  {m.audio_url && <audio controls preload="none" src={fileUrl(m.audio_url)} className="mt-1 h-9 max-w-full" aria-label={tx(`Voice message ${m.audio_sec ?? ''} seconds`, `آواز کا پیغام ${m.audio_sec ?? ''} سیکنڈ`)} />}
                  <div className={`mt-0.5 text-[11px] ${m.sender === 'store' ? 'text-white/60' : 'text-black/45'}`}>
                    {m.sender === 'store' ? tx('You', 'آپ') : tx('Customer', 'کسٹمر')} · {new Date(m.created_at).toLocaleTimeString('en-PK', { hour: 'numeric', minute: '2-digit' })}
                  </div>
                </div>
              </div>
            ))}
          </div>
          {err && <p className="mt-2 rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
          <form className="mt-3 flex gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) send({ body: text.trim() }); }}>
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} placeholder={tx('Write a message…', 'پیغام لکھیں…')} aria-label={tx('Message for the customer', 'کسٹمر کے لیے پیغام')}
              className="h-11 min-w-0 flex-1 rounded-xl border border-line px-3" disabled={!!rec} />
            <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => sendPhotos(e.target.files)} />
            <button type="button" onClick={() => file.current?.click()} disabled={busy || !!rec} aria-label={tx('Send photo', 'تصویر بھیجیں')}
              className="h-11 shrink-0 rounded-xl border border-line bg-white px-3 font-semibold">📷</button>
            <button type="button" onClick={mic} disabled={busy} aria-label={rec ? tx('Send voice', 'آواز بھیجیں') : tx('Record voice', 'آواز ریکارڈ کریں')}
              className={`h-11 shrink-0 rounded-xl px-3 font-semibold ${rec ? 'bg-brand text-white' : 'border border-line bg-white'}`}>
              {rec ? tx(`■ Send ${secs}s`, `■ بھیجیں ${secs}s`) : tx('🎤 Voice', '🎤 آواز')}
            </button>
            <button disabled={busy || !text.trim()} className="h-11 shrink-0 rounded-xl bg-plum px-4 font-semibold text-white disabled:opacity-40">{tx('Send', 'بھیجیں')}</button>
          </form>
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
