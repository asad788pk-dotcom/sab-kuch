'use client';
import { useEffect, useState } from 'react';
import { DEMO } from '@/lib/api';
import { adminApi, rupees, type AuditRow } from '@/lib/admin';
import { entityName } from '@/lib/demo-data';
import { Panel, Table, td } from './ui';
import { tx } from '@/lib/lang';

const KINDS: { id: string; label: string }[] = [
  { id: '', label: tx('All', 'سب') }, { id: 'zone', label: tx('Zones', 'زونز') }, { id: 'store', label: tx('Stores', 'اسٹورز') }, { id: 'rider', label: tx('Riders', 'رائیڈرز') },
  { id: 'city_vertical', label: tx('Sections', 'خانے') }, { id: 'payout', label: tx('Payouts', 'ادائیگیاں') },
];

const ACTION: Record<string, string> = {
  'zone.create': tx('Created a new zone', 'نیا زون بنایا'), 'zone.update': tx('Changed a zone', 'زون بدلا'), 'zone.toggle': tx('Turned a zone on/off', 'زون آن/آف کیا'),
  'store.verify': tx('Store verified', 'اسٹور کی تصدیق'), 'rider.verify': tx('Rider verified', 'رائیڈر کی تصدیق'), 'city_vertical.update': tx('Section on/off / settings', 'خانہ آن/آف / سیٹنگز'),
  'payout.approve': tx('Approved a payout', 'ادائیگی منظور کی'), 'payout.paid': tx('Sent a payout', 'ادائیگی بھیج دی'),
};
const FIELD: Record<string, string> = {
  is_active: tx('Active', 'چل رہا'), is_verified: tx('Verified', 'تصدیق'), name: tx('Name', 'نام'), base_delivery_fee: tx('First 2 km', 'پہلے 2 کلومیٹر'), per_km_fee: tx('Fee/km', 'فیس/کلومیٹر'), area_km2: tx('Area km²', 'رقبہ km²'),
  status: tx('Status', 'حال'), net_amount: tx('Amount', 'رقم'), transfer_ref: tx('Transfer ref', 'ٹرانسفر حوالہ'), search_radius_m: tx('Radius (m)', 'دائرہ (میٹر)'), commission_rate: tx('Commission %', 'کمیشن %'), min_order_amount: tx('Minimum order', 'کم از کم آرڈر'),
};
const SKIP = new Set(['id', 'city_id', 'vertical_id', 'boundary', 'stores', 'orders_today', 'updated_at', 'updated_by', 'launched_at', 'created_at']);
const STATUS: Record<string, string> = { draft: tx('Draft', 'مسودہ'), approved: tx('Approved', 'منظور'), processing: tx('Processing', 'کارروائی میں'), paid: tx('Sent', 'بھیج دیا') };

function show(k: string, v: unknown): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'boolean') return v ? tx('Yes', 'ہاں') : tx('No', 'نہیں');
  if (k === 'status' && typeof v === 'string') return STATUS[v] ?? v;
  if (['base_delivery_fee', 'per_km_fee', 'net_amount', 'min_order_amount'].includes(k)) return rupees(v as number);
  return String(v);
}

/** Only the fields that actually changed (or everything that was set, for a create). */
function changes(r: AuditRow) {
  const keys = new Set([...Object.keys(r.before ?? {}), ...Object.keys(r.after ?? {})].filter((k) => !SKIP.has(k)));
  return [...keys]
    .map((k) => ({ k, from: r.before?.[k], to: r.after?.[k] }))
    .filter((c) => JSON.stringify(c.from) !== JSON.stringify(c.to));
}

const when = (iso: string) => {
  const d = new Date(iso);
  const min = Math.round((Date.now() - d.getTime()) / 60_000);
  const rel = min < 1 ? 'abhi' : min < 60 ? tx(`${min} min ago`, `${min} منٹ پہلے`) : min < 24 * 60 ? tx(`${Math.round(min / 60)} hours ago`, `${Math.round(min / 60)} گھنٹے پہلے`) : tx(`${Math.round(min / 1440)} days ago`, `${Math.round(min / 1440)} دن پہلے`);
  return { rel, abs: d.toLocaleString('en-PK', { timeZone: 'Asia/Karachi', dateStyle: 'medium', timeStyle: 'short' }) };
};

/** Who changed what, newest first. Read-only: nothing here can be edited or deleted. */
export function Audit() {
  const [kind, setKind] = useState('');
  const [actor, setActor] = useState('');
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [more, setMore] = useState(false);

  useEffect(() => {
    let live = true;
    const t = setTimeout(() => {
      setRows(null);
      adminApi.audit({ entityType: kind || undefined, actor: actor.trim() || undefined })
        .then((p) => { if (live) { setRows(p.rows); setNext(p.nextBeforeId); setErr(null); } })
        .catch((e) => live && setErr((e as Error).message));
    }, actor ? 300 : 0);
    return () => { live = false; clearTimeout(t); };
  }, [kind, actor]);

  async function loadMore() {
    if (!next) return;
    setMore(true);
    try {
      const p = await adminApi.audit({ entityType: kind || undefined, actor: actor.trim() || undefined, beforeId: next });
      setRows((r) => [...(r ?? []), ...p.rows]); setNext(p.nextBeforeId);
    } catch (e) { setErr((e as Error).message); } finally { setMore(false); }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-extrabold tracking-tight">{tx('Audit log: who changed what', 'آڈٹ لاگ: کس نے کیا بدلا')}</h1>
      <p className="max-w-[72ch] text-black/60">
        {tx('Every change in the admin panel is recorded here automatically: zones, fees, store or rider verification, sections on/off, payouts. No one can change or delete this record.', 'ایڈمن پینل کی ہر تبدیلی یہاں خود لکھی جاتی ہے: زون، فیس، اسٹور یا رائیڈر کی تصدیق، خانے آن/آف، ادائیگیاں۔ یہ ریکارڈ کوئی بدل یا مٹا نہیں سکتا۔')}
      </p>
      {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      <Panel>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {KINDS.map((k) => (
            <button key={k.id} onClick={() => setKind(k.id)}
              className={`h-9 rounded-full px-3.5 text-[15px] ${kind === k.id ? 'bg-plum font-semibold text-white' : 'border border-line bg-white'}`}>
              {k.label}
            </button>
          ))}
          <input value={actor} onChange={(e) => setActor(e.target.value)} placeholder={tx('By whom? name or phone', 'کس نے؟ نام یا فون')}
            className="ml-auto h-9 w-full rounded-xl border border-line px-3 sm:w-60" />
        </div>
        {!rows ? <p className="text-black/50">{tx('Loading…', 'لوڈ ہو رہا ہے…')}</p> : rows.length === 0 ? <p className="py-6 text-center text-black/50">{tx('No records for this filter.', 'اس فلٹر میں کوئی ریکارڈ نہیں۔')}</p> : (
          <Table head={[tx('When', 'کب'), tx('By whom', 'کس نے'), tx('Action', 'کیا کیا'), tx('On what', 'کس پر'), tx('Change', 'تبدیلی')]}>
            {rows.map((r) => {
              const w = when(r.created_at);
              const name = DEMO ? entityName(r.entity_type, r.entity_id) : (r.after?.name as string | undefined) ?? (r.before?.name as string | undefined);
              return (
                <tr key={r.id}>
                  <td className={`${td} whitespace-nowrap`} title={w.abs}>{w.rel}<div className="text-sm text-black/45">{w.abs}</div></td>
                  <td className={td}>{r.actor_name ?? tx('System', 'سسٹم')}<div className="text-sm text-black/45">{r.actor_phone ?? ''}</div></td>
                  <td className={`${td} font-semibold`}>{ACTION[r.action] ?? r.action}</td>
                  <td className={td}>{name ?? `${r.entity_type} ${r.entity_id.slice(0, 8)}`}</td>
                  <td className={td}>
                    <ul className="space-y-0.5 text-[14px]">
                      {changes(r).slice(0, 5).map((c) => (
                        <li key={c.k}>
                          <span className="text-black/55">{FIELD[c.k] ?? c.k}:</span>{' '}
                          {r.before && c.from !== undefined && <><span className="text-red-700 line-through decoration-1">{show(c.k, c.from)}</span>{' → '}</>}
                          <span className="font-semibold text-ok">{show(c.k, c.to)}</span>
                        </li>
                      ))}
                    </ul>
                  </td>
                </tr>
              );
            })}
          </Table>
        )}
        {next && (
          <button onClick={loadMore} disabled={more} className="mt-3 h-10 w-full rounded-xl border border-line font-semibold disabled:opacity-50">
            {more ? tx('Loading…', 'لوڈ ہو رہا ہے…') : tx('Older records', 'مزید پرانے ریکارڈ')}
          </button>
        )}
      </Panel>
    </div>
  );
}
