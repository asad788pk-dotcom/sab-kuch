'use client';
import { useEffect, useState } from 'react';
import { DEMO } from '@/lib/api';
import { adminApi, rupees, type AuditRow } from '@/lib/admin';
import { entityName } from '@/lib/demo-data';
import { Panel, Table, td } from './ui';

const KINDS: { id: string; label: string }[] = [
  { id: '', label: 'Sab' }, { id: 'zone', label: 'Zones' }, { id: 'store', label: 'Stores' }, { id: 'rider', label: 'Riders' },
  { id: 'city_vertical', label: 'Khaanay' }, { id: 'payout', label: 'Payouts' },
];

const ACTION: Record<string, string> = {
  'zone.create': 'Naya zone banaya', 'zone.update': 'Zone badla', 'zone.toggle': 'Zone on/off kiya',
  'store.verify': 'Store tasdeeq', 'rider.verify': 'Rider tasdeeq', 'city_vertical.update': 'Khaana on/off / settings',
  'payout.approve': 'Payout manzoor kiya', 'payout.paid': 'Payout bhej diya',
};
const FIELD: Record<string, string> = {
  is_active: 'Chal raha', is_verified: 'Tasdeeq', name: 'Naam', base_delivery_fee: 'Pehle 2 km', per_km_fee: 'Fee/km', area_km2: 'Raqba km²',
  status: 'Haal', net_amount: 'Raqam', transfer_ref: 'Transfer ref', search_radius_m: 'Daira (m)', commission_rate: 'Commission %', min_order_amount: 'Kam az kam order',
};
const SKIP = new Set(['id', 'city_id', 'vertical_id', 'boundary', 'stores', 'orders_today', 'updated_at', 'updated_by', 'launched_at', 'created_at']);
const STATUS: Record<string, string> = { draft: 'Draft', approved: 'Manzoor', processing: 'Process mein', paid: 'Bhej diya' };

function show(k: string, v: unknown): string {
  if (v === null || v === undefined) return '—';
  if (typeof v === 'boolean') return v ? 'Haan' : 'Nahi';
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
  const rel = min < 1 ? 'abhi' : min < 60 ? `${min} min pehle` : min < 24 * 60 ? `${Math.round(min / 60)} ghantay pehle` : `${Math.round(min / 1440)} din pehle`;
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
      <h1 className="text-3xl font-extrabold tracking-tight">Audit log: kis ne kya badla</h1>
      <p className="max-w-[72ch] text-black/60">
        Admin panel ki har tabdeeli yahan khud likhi jati hai: zone, fee, store ya rider ki tasdeeq, khaanay on/off, payouts.
        Yeh record koi badal ya mita nahi sakta.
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
          <input value={actor} onChange={(e) => setActor(e.target.value)} placeholder="Kis ne? naam ya phone"
            className="ml-auto h-9 w-full rounded-xl border border-line px-3 sm:w-60" />
        </div>
        {!rows ? <p className="text-black/50">Load ho raha hai…</p> : rows.length === 0 ? <p className="py-6 text-center text-black/50">Is filter mein koi record nahi.</p> : (
          <Table head={['Kab', 'Kis ne', 'Kya kiya', 'Kis par', 'Tabdeeli']}>
            {rows.map((r) => {
              const w = when(r.created_at);
              const name = DEMO ? entityName(r.entity_type, r.entity_id) : (r.after?.name as string | undefined) ?? (r.before?.name as string | undefined);
              return (
                <tr key={r.id}>
                  <td className={`${td} whitespace-nowrap`} title={w.abs}>{w.rel}<div className="text-sm text-black/45">{w.abs}</div></td>
                  <td className={td}>{r.actor_name ?? 'System'}<div className="text-sm text-black/45">{r.actor_phone ?? ''}</div></td>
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
            {more ? 'Load ho raha…' : 'Aur purane records'}
          </button>
        )}
      </Panel>
    </div>
  );
}
