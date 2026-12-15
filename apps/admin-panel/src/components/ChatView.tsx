'use client';
import { useEffect, useState } from 'react';
import { api, fileUrl } from '@/lib/api';
import { tx } from '@/lib/lang';

interface Msg { id: string; sender: 'customer' | 'store' | 'office'; body: string | null; image_url: string | null; link_url: string | null; created_at: string }

/** Office view of the photos and messages between a customer and a business (for complaints). Read only. */
export function ChatView({ topic, id }: { topic: 'order' | 'booking'; id: string }) {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!open) return;
    api<{ messages: Msg[] }>(`/admin/chat/${topic}/${id}`).then((r) => setMsgs(r.messages)).catch((e) => setErr((e as Error).message));
  }, [open, topic, id]);
  return (
    <div className="mt-3">
      <button className="h-10 rounded-xl border border-line px-4 font-semibold" onClick={() => setOpen((o) => !o)}>
        {open ? tx('Close photos / messages', 'تصویریں / بات بند کریں') : tx('Customer and shop photos / messages', 'کسٹمر اور دکان کی تصویریں / بات')}
      </button>
      {open && (
        <div className="mt-2 max-h-96 space-y-2 overflow-y-auto rounded-xl border border-line p-2">
          {err && <p className="text-sm text-red-700">{err}</p>}
          {msgs?.length === 0 && <p className="text-sm text-black/50">{tx('No messages.', 'کوئی پیغام نہیں۔')}</p>}
          {msgs?.map((m) => (
            <div key={m.id} className={`rounded-xl p-2 text-sm ${m.sender === 'customer' ? 'bg-black/5' : 'bg-plum/10'}`}>
              <div className="font-semibold">{m.sender === 'customer' ? tx('Customer', 'کسٹمر') : m.sender === 'store' ? tx('Shop / provider', 'دکان / فراہم کنندہ') : tx('Office', 'دفتر')} · {new Date(m.created_at).toLocaleString('en-PK')}</div>
              {m.image_url && (
                <a href={fileUrl(m.image_url)} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={fileUrl(m.image_url)} alt={tx('Chat photo', 'چیٹ کی تصویر')} className="mt-1 max-h-48 rounded-lg" />
                </a>
              )}
              {m.link_url && <div className="mt-1 break-all">{tx('Link:', 'لنک:')} {m.link_url}</div>}
              {m.body && <div className="mt-1 whitespace-pre-wrap">{m.body}</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** Opens the printable bill (office copy) in a new tab. */
export function BillLink({ kind, id }: { kind: 'order' | 'booking'; id: string }) {
  return (
    <button className="h-10 rounded-xl border border-line px-4 font-semibold" onClick={async () => {
      const w = window.open('', '_blank');
      try { const r = await api<{ url: string }>(`/bills/${kind}/${id}/link`); if (w) w.location.href = fileUrl(r.url); }
      catch (e) { w?.close(); alert((e as Error).message); }
    }}>{tx('Bill print / PDF', 'بل پرنٹ / PDF')}</button>
  );
}
