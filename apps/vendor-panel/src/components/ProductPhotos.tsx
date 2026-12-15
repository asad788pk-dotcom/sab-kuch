'use client';
import { useRef, useState } from 'react';
import { fileUrl } from '@/lib/api';
import { catalogApi } from '@/lib/biz';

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
        if (!PHOTO_TYPES.includes(f.type)) { setErr('Sirf tasveer (JPG, PNG ya WEBP) lag sakti hai.'); continue; }
        if (f.size > 8 * 1024 * 1024) { setErr('Tasveer 8 MB se bari hai.'); continue; }
        next.push((await catalogApi.uploadPhoto(storeId, f)).url);
      }
      await onChange(next);
    } catch (e) { setErr((e as Error).message); } finally {
      setBusy(false);
      if (file.current) file.current.value = '';
    }
  };

  const fromWeb = () => {
    const x = window.prompt('Tasveer ka internet address paste karein (https://...)\nTip: tasveer par right-click > "Copy image address".');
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
            <img src={fileUrl(u)} alt={`Saman ki tasveer ${i + 1}`} className={`${size} rounded-lg border border-line object-cover`} />
            <button type="button" disabled={busy} aria-label="Tasveer hatayein" onClick={() => save(urls.filter((_, j) => j !== i))}
              className="absolute -right-1.5 -top-1.5 grid h-6 w-6 place-items-center rounded-full bg-black/70 text-xs text-white">✕</button>
          </span>
        ))}
        {urls.length < 6 && (
          <>
            <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" multiple hidden onChange={(e) => add(e.target.files)} />
            <button type="button" disabled={busy} onClick={() => file.current?.click()} className="h-9 rounded-lg border border-line bg-white px-2 text-sm font-semibold">
              {busy ? '…' : '📷 Tasveer'}
            </button>
            <button type="button" disabled={busy} onClick={fromWeb} className="h-9 rounded-lg border border-line bg-white px-2 text-sm">🔗 Net se</button>
          </>
        )}
      </div>
      {err && <p className="mt-1 text-sm text-red-700">{err}</p>}
    </div>
  );
}
