'use client';
import { useMemo, useRef, useState } from 'react';
import type { LngLat, StoreRow, ZoneRow } from '@/lib/admin';
import { tx } from '@/lib/lang';

/** Web-mercator pixels at zoom Z, so OSM tiles line up with the drawing. */
const Z = 13;
const WORLD = 256 * 2 ** Z;
const px = ([lng, lat]: LngLat): [number, number] => {
  const s = Math.sin((lat * Math.PI) / 180);
  return [((lng + 180) / 360) * WORLD, (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * WORLD];
};
const unpx = (x: number, y: number): LngLat => {
  const lng = (x / WORLD) * 360 - 180;
  const n = Math.PI - (2 * Math.PI * y) / WORLD;
  return [round6(lng), round6((180 / Math.PI) * Math.atan(Math.sinh(n)))];
};
const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** Multan, with some margin. */
const DEFAULT_BOX: [LngLat, LngLat] = [[71.40, 30.15], [71.53, 30.27]];
export const PALETTE = ['#e8461e', '#3b6fd8', '#0f8a5f', '#9a4fd1', '#b07a00', '#0f8fa1', '#c23b74'];

export const ringOf = (z: ZoneRow): LngLat[] => z.boundary.coordinates[0][0].slice(0, -1);

/**
 * Zone map. Shows every zone and store; in draw/edit mode clicks add corners and corners can be dragged.
 * Tiles come from OpenStreetMap when `tiles` is on (real panel); the demo paints a plain grid instead.
 */
export function ZoneMap({
  zones, stores, selected, onSelect, draft, onDraft, tiles,
}: {
  zones: ZoneRow[]; stores: StoreRow[]; selected: number | null; onSelect: (id: number | null) => void;
  draft: LngLat[] | null; onDraft: (r: LngLat[]) => void; tiles: boolean;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<number | null>(null);

  const [x0, y0, w, h] = useMemo(() => {
    const [a, b] = DEFAULT_BOX.map(px);
    return [a[0], b[1], b[0] - a[0], a[1] - b[1]];
  }, []);

  const toLngLat = (e: React.PointerEvent | React.MouseEvent): LngLat => {
    const r = svg.current!.getBoundingClientRect();
    return unpx(x0 + ((e.clientX - r.left) / r.width) * w, y0 + ((e.clientY - r.top) / r.height) * h);
  };
  const pts = (ring: LngLat[]) => ring.map((p) => { const [x, y] = px(p); return `${x - x0},${y - y0}`; }).join(' ');

  const tileImgs = useMemo(() => {
    if (!tiles) return [];
    const out: { x: number; y: number; url: string }[] = [];
    for (let tileX = Math.floor(x0 / 256); tileX <= Math.floor((x0 + w) / 256); tileX++)
      for (let ty = Math.floor(y0 / 256); ty <= Math.floor((y0 + h) / 256); ty++)
        out.push({ x: tileX * 256 - x0, y: ty * 256 - y0, url: `https://tile.openstreetmap.org/${Z}/${tileX}/${ty}.png` });
    return out;
  }, [tiles, x0, y0, w, h]);

  const drawing = draft !== null;

  return (
    <div className="relative overflow-hidden rounded-xl border border-line bg-[#eef1ea]">
      <svg
        ref={svg} viewBox={`0 0 ${w} ${h}`} className={`block h-auto w-full touch-none select-none ${drawing ? 'cursor-crosshair' : ''}`}
        role="img" aria-label={tx('Map of Multan zones', 'ملتان زونز کا نقشہ')}
        onClick={(e) => { if (drawing && drag === null) onDraft([...draft, toLngLat(e)]); }}
        onPointerMove={(e) => { if (drawing && drag !== null) onDraft(draft.map((p, i) => (i === drag ? toLngLat(e) : p))); }}
        onPointerUp={() => setTimeout(() => setDrag(null), 0)}
        onPointerLeave={() => setDrag(null)}
      >
        {tiles ? tileImgs.map((t) => <image key={t.url} href={t.url} x={t.x} y={t.y} width={256} height={256} opacity={0.75} />) : (
          <g>
            {/* Painted backdrop for the demo: grid + the Chenab side and the canal, roughly placed. */}
            {Array.from({ length: 14 }, (_, i) => <line key={`v${i}`} x1={(i * w) / 13} x2={(i * w) / 13} y1={0} y2={h} stroke="#dfe4d8" />)}
            {Array.from({ length: 14 }, (_, i) => <line key={`h${i}`} y1={(i * h) / 13} y2={(i * h) / 13} x1={0} x2={w} stroke="#dfe4d8" />)}
            <path d={`M0 ${h * 0.15} C ${w * 0.08} ${h * 0.4}, ${w * 0.02} ${h * 0.7}, ${w * 0.06} ${h}`} stroke="#b9d3e6" strokeWidth={26} fill="none" />
            <path d={`M0 ${h * 0.62} C ${w * 0.35} ${h * 0.55}, ${w * 0.6} ${h * 0.7}, ${w} ${h * 0.6}`} stroke="#cfe0ec" strokeWidth={6} fill="none" />
          </g>
        )}

        {zones.map((z, i) => {
          const c = PALETTE[i % PALETTE.length];
          const sel = z.id === selected;
          if (sel && drawing) return null; // the draft replaces it while editing
          const ring = ringOf(z);
          const [cx, cy] = ring.map(px).reduce((a, p) => [a[0] + p[0] / ring.length, a[1] + p[1] / ring.length], [0, 0]);
          return (
            <g key={z.id} onClick={(e) => { if (!drawing) { e.stopPropagation(); onSelect(sel ? null : z.id); } }} className={drawing ? '' : 'cursor-pointer'}>
              <polygon points={pts(ring)} fill={c} fillOpacity={z.is_active ? (sel ? 0.35 : 0.18) : 0.06}
                stroke={c} strokeWidth={sel ? 4 : 2} strokeDasharray={z.is_active ? undefined : '8 6'} />
              <text x={cx - x0} y={cy - y0} textAnchor="middle" fontSize={22} fontWeight={700} fill="#1b1430" stroke="#fff" strokeWidth={4} paintOrder="stroke">
                {z.name}
              </text>
            </g>
          );
        })}

        {stores.filter((s) => s.lat != null && s.lng != null).map((s) => {
          const [x, y] = px([s.lng!, s.lat!]);
          return (
            <g key={s.id}>
              <circle cx={x - x0} cy={y - y0} r={9} fill={s.is_verified ? '#241a3a' : '#9b95a8'} stroke="#fff" strokeWidth={3} />
              <title>{s.store_name}</title>
            </g>
          );
        })}

        {drawing && draft.length > 0 && (
          <g>
            <polygon points={pts(draft)} fill="#e8461e" fillOpacity={0.25} stroke="#e8461e" strokeWidth={3} strokeDasharray={draft.length < 3 ? '6 6' : undefined} />
            {draft.map((p, i) => {
              const [x, y] = px(p);
              return (
                <circle key={i} cx={x - x0} cy={y - y0} r={12} fill="#fff" stroke="#e8461e" strokeWidth={4} className="cursor-grab"
                  onPointerDown={(e) => { e.stopPropagation(); (e.target as Element).setPointerCapture?.(e.pointerId); setDrag(i); }}
                  onClick={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => { e.stopPropagation(); if (draft.length > 3) onDraft(draft.filter((_, j) => j !== i)); }} />
              );
            })}
          </g>
        )}
      </svg>
      {tiles && <div className="absolute bottom-1 right-2 rounded bg-white/80 px-1.5 text-[11px] text-black/60">© OpenStreetMap contributors</div>}
      {drawing && (
        <div className="pointer-events-none absolute left-2 top-2 max-w-[80%] rounded-lg bg-white/90 px-2.5 py-1.5 text-sm shadow">
          {draft.length < 3 ? tx(`Click the map to add corners (${draft.length}/3 minimum)`, `نقشے پر کلک کر کے کونے لگائیں (${draft.length}/3 کم از کم)`) : tx('Drag a corner to adjust it. Double-click to remove a corner.', 'کونے کو کھینچ کر درست کریں۔ ڈبل کلک سے کونا ہٹائیں۔')}
        </div>
      )}
    </div>
  );
}
