'use client';
import { useEffect, useState } from 'react';
import { tx } from '@/lib/lang';

/** Re-renders every second so countdowns tick. */
export function useNow(stepMs = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), stepMs); return () => clearInterval(t); }, [stepMs]);
  return now;
}

/** "2:47" left, or null once the time is up. */
export function left(dueIso: string | null | undefined, now: number): string | null {
  if (!dueIso) return null;
  const s = Math.floor((new Date(dueIso).getTime() - now) / 1000);
  if (s <= 0) return null;
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** Share of the time already used (0..1), for the progress bar. */
export function used(startIso: string | null | undefined, dueIso: string | null | undefined, now: number) {
  if (!startIso || !dueIso) return 0;
  const a = new Date(startIso).getTime(), b = new Date(dueIso).getTime();
  return Math.min(1, Math.max(0, (now - a) / Math.max(1, b - a)));
}

/** Short "ding-ding" so a busy pharmacist hears a new prescription or order (no sound file needed). */
export function ding() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    [0, 0.25].forEach((t) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.25, ctx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.2);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.22);
    });
    setTimeout(() => ctx.close(), 800);
  } catch { /* browser blocked sound until the first click: the popup still shows */ }
}

export function Countdown({ due, start, now, label, done = tx('Time up', 'وقت ختم') }: { due: string | null | undefined; start?: string | null; now: number; label: string; done?: string }) {
  const l = left(due, now);
  const u = used(start, due, now);
  const urgent = !l || u > 0.75;
  return (
    <div className={`rounded-xl border px-3 py-2 ${urgent ? 'border-brand/40 bg-brand/5' : 'border-line bg-white'}`}>
      <div className="flex items-center justify-between gap-3 text-sm">
        <span className="font-semibold">{label}</span>
        <span className={`tabular-nums text-lg font-extrabold ${urgent ? 'text-brand' : 'text-plum'}`}>{l ?? done}</span>
      </div>
      {start && <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-black/10"><div className={`h-full ${urgent ? 'bg-brand' : 'bg-ok'}`} style={{ width: `${Math.round(u * 100)}%` }} /></div>}
    </div>
  );
}
