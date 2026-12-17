'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { tx } from '@/lib/lang';

const MIN = 1;
const MAX = 8;

/**
 * The prescription photo on the whole screen, so every medicine name can be read: it opens fitted to the
 * screen, then zooms for real (buttons, mouse wheel, two-finger pinch, double tap) and moves by dragging.
 * Works the same on a computer and on a phone. Esc or "Band karein" closes it.
 */
export function PhotoViewer({ urls, start, rotate: startRotate, onClose }: {
  urls: string[]; start: number; rotate: number; onClose: (state: { index: number; rotate: number }) => void;
}) {
  const [index, setIndex] = useState(start);
  const [rotate, setRotate] = useState(startRotate);
  // Zoom and position together, so each change is worked out from the last one in one step.
  const [view, setView] = useState({ s: 1, x: 0, y: 0 });
  const scale = view.s;
  const pos = view;
  const [size, setSize] = useState({ w: 0, h: 0 });
  const box = useRef<HTMLDivElement>(null);
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; scale: number } | null>(null);
  const lastTap = useRef(0);

  const close = useCallback(() => onClose({ index, rotate }), [onClose, index, rotate]);
  const reset = () => setView({ s: 1, x: 0, y: 0 });

  /** Zoom to a new size around a point on the screen (the middle when none), keeping that point still. */
  const zoomTo = useCallback((next: (old: number) => number, at?: { x: number; y: number }) => {
    const r = box.current?.getBoundingClientRect();
    setView((o) => {
      const s = Math.min(MAX, Math.max(MIN, next(o.s)));
      if (s === MIN) return { s, x: 0, y: 0 };
      const cx = r && at ? at.x - (r.left + r.width / 2) : 0;
      const cy = r && at ? at.y - (r.top + r.height / 2) : 0;
      return { s, x: cx - ((cx - o.x) * s) / o.s, y: cy - ((cy - o.y) * s) / o.s };
    });
  }, []);

  // The screen area's size: a photo turned on its side is fitted to it the other way round.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      else if (e.key === '+' || e.key === '=') zoomTo((v) => v * 1.5);
      else if (e.key === '-') zoomTo((v) => v / 1.5);
      else if (e.key === '0') reset();
    };
    window.addEventListener('keydown', key);
    // The page behind stays still while the photo is open.
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', key); document.body.style.overflow = overflow; };
  }, [close, zoomTo]);

  // Mouse wheel zooms toward the pointer (added by hand so the page itself never scrolls).
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => { e.preventDefault(); zoomTo((v) => v * (e.deltaY < 0 ? 1.25 : 0.8), { x: e.clientX, y: e.clientY }); };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [zoomTo]);

  const down = (e: React.PointerEvent) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), scale };
    } else if (pointers.current.size === 1) {
      // Double tap / double click: zoom in on that spot, or back to the whole photo.
      const now = Date.now();
      if (now - lastTap.current < 300) { if (scale > 1) reset(); else zoomTo(() => 3, { x: e.clientX, y: e.clientY }); lastTap.current = 0; }
      else lastTap.current = now;
    }
  };
  const move = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const cur = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, cur);
    if (pointers.current.size >= 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      const p = pinch.current;
      zoomTo(() => (p.scale * d) / p.dist, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
    } else if (scale > 1) {
      setView((o) => ({ ...o, x: o.x + cur.x - prev.x, y: o.y + cur.y - prev.y }));
    }
  };
  const up = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  };

  const side = rotate % 180 !== 0;
  const go = (i: number) => { setIndex(i); reset(); };
  const btn = 'h-11 min-w-11 rounded-xl bg-white/15 px-3 text-lg font-bold text-white hover:bg-white/25 disabled:opacity-30';

  return (
    <div role="dialog" aria-modal="true" aria-label={tx('Prescription photo, full screen', 'نسخے کی تصویر، پوری اسکرین')}
      className="fixed inset-0 z-[100] flex flex-col bg-black/95 text-white">
      <div className="flex flex-wrap items-center gap-2 p-2">
        <button onClick={() => zoomTo((v) => v / 1.5)} disabled={scale <= MIN} className={btn} aria-label={tx('Zoom out', 'چھوٹا کریں')}>−</button>
        <span className="w-14 text-center tabular-nums">{Math.round(scale * 100)}%</span>
        <button onClick={() => zoomTo((v) => v * 1.5)} disabled={scale >= MAX} className={btn} aria-label={tx('Zoom in', 'بڑا کریں')}>+</button>
        <button onClick={reset} className={`${btn} text-base`}>{tx('Whole photo', 'پوری تصویر')}</button>
        <button onClick={() => setRotate((r) => (r + 90) % 360)} className={`${btn} text-base`}>{tx('Rotate', 'گھمائیں')}</button>
        {urls.length > 1 && urls.map((_, i) => (
          <button key={i} onClick={() => go(i)} className={`${btn} text-base ${i === index ? 'ring-2 ring-white' : ''}`}>{tx('Photo', 'تصویر')} {i + 1}</button>
        ))}
        <button onClick={close} className="ml-auto h-11 rounded-xl bg-white px-4 text-base font-bold text-black">{tx('Close', 'بند کریں')} ✕</button>
      </div>
      <div
        ref={box}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}
        className={`relative flex-1 touch-none select-none overflow-hidden ${scale > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'}`}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={urls[index]}
          alt={tx(`Prescription photo ${index + 1}`, `نسخے کی تصویر ${index + 1}`)}
          draggable={false}
          className="pointer-events-none absolute left-1/2 top-1/2 max-w-none"
          style={{
            // Fitted to the screen at 100% (the sides swap when the photo is turned on its side).
            maxWidth: side ? size.h || undefined : size.w || undefined,
            maxHeight: side ? size.w || undefined : size.h || undefined,
            transform: `translate(-50%, -50%) translate(${pos.x}px, ${pos.y}px) scale(${scale}) rotate(${rotate}deg)`,
            transformOrigin: 'center center',
          }}
        />
      </div>
      <p className="p-2 text-center text-sm text-white/70">
        {tx('Pinch with two fingers or use the mouse wheel to zoom; drag to move; double tap to zoom in or out.',
          'دو انگلیوں سے یا ماؤس کے پہیے سے زوم کریں؛ کھینچ کر ہلائیں؛ دو دفعہ چھونے سے بڑا یا چھوٹا۔')}
      </p>
    </div>
  );
}
