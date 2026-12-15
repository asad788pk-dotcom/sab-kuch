'use client';
import { useRef, useState } from 'react';
import { fileUrl } from '@/lib/api';
import { catalogApi } from '@/lib/biz';
import { tx } from '@/lib/lang';

const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];

/**
 * Up to 6 photos of one item, shown to customers in the app. Add from the phone's camera or gallery, the
 * computer's files (a picture saved from the internet too), or paste a picture's internet address.
 */
export function ProductPhotos({ storeId, urls, onChange, compact = false }: { storeId: string; urls: string[]; onChange: (urls: string[]) => Promise<void> | void; compact?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);

  const save = async (next: string[]) => {
    setBusy(true); setErr(null);
    try { await onChange(next); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };

  const add = async (fs: FileList | null) => {
    if (!fs?.length) return;
    setBusy(true); setErr(null);
    const next = [...urls];
    try {
      for (const f of Array.from(fs)) {
        if (next.length >= 6) break;
        if (!PHOTO_TYPES.includes(f.type)) { setErr(tx('Only a photo (JPG, PNG or WEBP) can be added.', 'صرف تصویر (JPG, PNG یا WEBP) لگ سکتی ہے۔')); continue; }
        if (f.size > 8 * 1024 * 1024) { setErr(tx('The photo is larger than 8 MB.', 'تصویر 8 MB سے بڑی ہے۔')); continue; }
        next.push((await catalogApi.uploadPhoto(storeId, f)).url);
      }
      await onChange(next);
    } catch (e) { setErr((e as Error).message); } finally {
      setBusy(false);
      if (file.current) file.current.value = '';
    }
  };

  const fromWeb = () => {
    const x = window.prompt(tx('Paste the photo\'s web address (https://...) Tip: right-click the photo > "Copy image address".', 'تصویر کا انٹرنیٹ ایڈریس پیسٹ کریں (https://...) ٹپ: تصویر پر رائٹ کلک > "Copy image address"۔'));
    if (!x?.trim()) return;
    const u = /^https?:\/\//i.test(x.trim()) ? x.trim() : `https://${x.trim()}`;
    void save([...urls, u].slice(0, 6));
  };

  const size = compact ? 'h-14 w-14' : 'h-20 w-20';
  return (
    <div>
      <div className="flex flex-wrap items-center gap-2">
        {urls.map((u, i) => (
          <span key={u + i} className="relative">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={fileUrl(u)} alt={tx(`Item photo ${i + 1}`, `سامان کی تصویر ${i + 1}`)} className={`${size} rounded-lg border border-line object-cover`} />
            <button type="button" disabled={busy} aria-label={tx('Remove photo', 'تصویر ہٹائیں')} onClick={() => save(urls.filter((_, j) => j !== i))}
              className="absolute -right-1.5 -top-1.5 grid h-6 w-6 place-items-center rounded-full bg-black/70 text-xs text-white">✕</button>
          </span>
        ))}
        {urls.length < 6 && (
          <>
            <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => add(e.target.files)} />
            <button type="button" disabled={busy} onClick={() => file.current?.click()} className="h-9 rounded-lg border border-line bg-white px-2 text-sm font-semibold">
              {busy ? '…' : tx('📷 Photo', '📷 تصویر')}
            </button>
            <button type="button" disabled={busy} onClick={fromWeb} className="h-9 rounded-lg border border-line bg-white px-2 text-sm">{tx('🔗 From web', '🔗 نیٹ سے')}</button>
          </>
        )}
      </div>
      {err && <p className="mt-1 text-sm text-red-700">{err}</p>}
    </div>
  );
}
