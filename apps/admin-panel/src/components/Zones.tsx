'use client';
import { useEffect, useState } from 'react';
import { DEMO } from '@/lib/api';
import { adminApi, rupees, type LngLat, type StoreRow, type ZoneRow } from '@/lib/admin';
import { PALETTE, ringOf, ZoneMap } from './ZoneMap';
import { Panel, Pill, Toggle } from './ui';
import { tx } from '@/lib/lang';

/** Fee for an order of `km` in a zone: base covers the first 2 km, then per km (same rule as the API). */
const fee = (base: number, perKm: number, km: number) => Math.round(base + Math.max(0, km - 2) * perKm);

type Form = { id: number | null; name: string; base: string; perKm: string };

/**
 * Delivery zones: draw a shape on the map, set its delivery fee. The customer's drop-off point decides the zone,
 * so the fee follows where the customer is. Every change goes to the audit log.
 */
export function Zones({ city }: { city: number }) {
  const [zones, setZones] = useState<ZoneRow[] | null>(null);
  const [stores, setStores] = useState<StoreRow[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [draft, setDraft] = useState<LngLat[] | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = () => adminApi.zones(city).then(setZones).catch((e) => setErr((e as Error).message));
  useEffect(() => {
    load();
    adminApi.stores(city).then(setStores).catch(() => {});
  }, [city]); // eslint-disable-line react-hooks/exhaustive-deps

  const sel = zones?.find((z) => z.id === selected) ?? null;

  const startNew = () => { setSelected(null); setDraft([]); setForm({ id: null, name: '', base: '100', perKm: '20' }); setErr(null); setNote(null); };
  const startEdit = (z: ZoneRow) => {
    setSelected(z.id); setDraft(ringOf(z)); setForm({ id: z.id, name: z.name, base: String(z.base_delivery_fee), perKm: String(z.per_km_fee) }); setErr(null); setNote(null);
  };
  const cancel = () => { setDraft(null); setForm(null); };

  async function save() {
    if (!form || !draft) return;
    if (form.name.trim().length < 2) return setErr(tx('Enter the zone name', 'زون کا نام لکھیں'));
    if (draft.length < 3) return setErr(tx('Add at least 3 corners on the map', 'نقشے پر کم از کم 3 کونے لگائیں'));
    const base = Number(form.base), perKm = Number(form.perKm);
    if (!(base >= 0) || !(perKm >= 0)) return setErr(tx('Enter a valid fee', 'فیس درست لکھیں'));
    setBusy(true); setErr(null);
    try {
      const body = { name: form.name.trim(), polygon: draft, baseDeliveryFee: base, perKmFee: perKm };
      const z = form.id ? await adminApi.updateZone(form.id, body) : await adminApi.createZone(city, body);
      await load();
      setSelected(z.id); cancel();
      setNote(tx(`"${z.name}" saved. New orders in this area will now use this fee.`, `"${z.name}" محفوظ ہو گیا۔ اب اس علاقے کے نئے آرڈرز پر یہی فیس لگے گی۔`));
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function toggle(z: ZoneRow) {
    setBusy(true); setErr(null);
    try { await adminApi.updateZone(z.id, { isActive: !z.is_active }); await load(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  const active = (zones ?? []).filter((z) => z.is_active);

  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-extrabold tracking-tight">{tx('Zones:', 'زونز:')} {active.length} {tx('areas active', 'علاقے چل رہے ہیں')}</h1>
      <p className="max-w-[72ch] text-black/60">
        {tx('Each zone has its own delivery fee: a fee for the first 2 km, then an amount per extra km. The zone of the customer\'s address sets the fee. Turning a zone off doesn\'t affect old orders; only new orders go to the standard fee (Rs 100 + Rs 20/km).', 'ہر زون کی اپنی ڈیلیوری فیس ہے: پہلے 2 کلومیٹر کی فیس، پھر ہر کلومیٹر کا اضافہ۔ کسٹمر کا پتہ جس زون میں ہو، وہی فیس لگتی ہے۔ زون بند کرنے سے پرانے آرڈرز پر اثر نہیں ہوتا، صرف نئے آرڈرز معیاری فیس (Rs 100 + Rs 20/km) پر چلیں گے۔')}
      </p>
      {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      {note && <p className="rounded-xl bg-okbg p-3 text-ok">{note}</p>}

      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <Panel title={tx('Map', 'نقشہ')} right={!form && <button onClick={startNew} className="h-10 rounded-xl bg-brand px-4 font-semibold text-white">{tx('+ New zone', '+ نیا زون')}</button>}>
          {!zones ? <p className="text-black/50">{tx('Loading…', 'لوڈ ہو رہا ہے…')}</p> : (
            <ZoneMap zones={zones} stores={stores} selected={selected} onSelect={(id) => { setSelected(id); setNote(null); }}
              draft={draft} onDraft={setDraft} tiles={!DEMO} />
          )}
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-black/55">
            <span><span className="mr-1 inline-block h-3 w-3 rounded-full bg-plum align-middle" />{tx('Verified store', 'تصدیق شدہ اسٹور')}</span>
            <span><span className="mr-1 inline-block h-3 w-3 rounded-full bg-[#9b95a8] align-middle" />{tx('Verification pending', 'تصدیق باقی')}</span>
            <span>{tx('Dashed line = zone off', 'ڈیش لکیر = بند زون')}</span>
          </div>
        </Panel>

        <div className="space-y-4">
          {form ? (
            <Panel title={form.id ? tx(`Edit "${sel?.name}"`, `"${sel?.name}" بدلیں`) : tx('New zone', 'نیا زون')}>
              <div className="space-y-3">
                <label className="block">
                  <span className="text-sm font-semibold text-black/60">{tx('Name', 'نام')}</span>
                  <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder={tx('e.g. Model Town', 'مثلاً: ماڈل ٹاؤن')}
                    className="mt-1 h-11 w-full rounded-xl border border-line px-3" />
                </label>
                <div className="grid grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-sm font-semibold text-black/60">{tx('First 2 km (Rs)', 'پہلے 2 کلومیٹر (روپے)')}</span>
                    <input inputMode="numeric" value={form.base} onChange={(e) => setForm({ ...form, base: e.target.value.replace(/[^\d.]/g, '') })}
                      className="mt-1 h-11 w-full rounded-xl border border-line px-3 tabular-nums" />
                  </label>
                  <label className="block">
                    <span className="text-sm font-semibold text-black/60">{tx('Each extra km (Rs)', 'ہر اگلا کلومیٹر (روپے)')}</span>
                    <input inputMode="numeric" value={form.perKm} onChange={(e) => setForm({ ...form, perKm: e.target.value.replace(/[^\d.]/g, '') })}
                      className="mt-1 h-11 w-full rounded-xl border border-line px-3 tabular-nums" />
                  </label>
                </div>
                <div className="rounded-xl bg-screen p-3 text-[15px]">
                  <div className="mb-1 text-sm font-semibold text-black/55">{tx('Fee the customer pays', 'کسٹمر کتنی فیس دے گا')}</div>
                  {[1.5, 3, 5].map((km) => (
                    <div key={km} className="flex justify-between"><span>{km} {tx('km away', 'کلومیٹر دور')}</span><span className="font-semibold tabular-nums">{rupees(fee(Number(form.base) || 0, Number(form.perKm) || 0, km))}</span></div>
                  ))}
                  <div className="mt-1 text-sm text-black/50">{tx('The rider gets 80% of it.', 'رائیڈر کو اس کا 80% ملتا ہے۔')}</div>
                </div>
                <div className="text-sm text-black/55">{tx('Corners:', 'کونے:')} {draft?.length ?? 0}{draft && draft.length > 0 && (
                  <button className="ml-3 underline" onClick={() => setDraft(draft.slice(0, -1))}>{tx('Remove last corner', 'آخری کونا ہٹائیں')}</button>)}
                </div>
                <div className="flex gap-2">
                  <button disabled={busy} onClick={save} className="h-11 flex-1 rounded-xl bg-ok font-semibold text-white disabled:opacity-50">{busy ? tx('Saving…', 'محفوظ ہو رہا ہے…') : tx('Save', 'محفوظ کریں')}</button>
                  <button disabled={busy} onClick={cancel} className="h-11 rounded-xl border border-line px-4 font-semibold">{tx('Back', 'واپس')}</button>
                </div>
              </div>
            </Panel>
          ) : sel ? (
            <Panel title={sel.name} right={<Toggle on={sel.is_active} disabled={busy} label={tx(`${sel.name} on/off`, `${sel.name} آن/آف`)} onChange={() => toggle(sel)} />}>
              <dl className="space-y-1.5 text-[15px]">
                <div className="flex justify-between"><dt className="text-black/55">{tx('Status', 'حال')}</dt><dd>{sel.is_active ? <Pill tone="ok">{tx('Active', 'چل رہا ہے')}</Pill> : <Pill>{tx('Closed', 'بند')}</Pill>}</dd></div>
                <div className="flex justify-between"><dt className="text-black/55">{tx('First 2 km', 'پہلے 2 کلومیٹر')}</dt><dd className="tabular-nums">{rupees(sel.base_delivery_fee)}</dd></div>
                <div className="flex justify-between"><dt className="text-black/55">{tx('Each extra km', 'ہر اگلا کلومیٹر')}</dt><dd className="tabular-nums">{rupees(sel.per_km_fee)}</dd></div>
                <div className="flex justify-between"><dt className="text-black/55">{tx('Area', 'رقبہ')}</dt><dd className="tabular-nums">{sel.area_km2} {tx('km²', 'مربع کلومیٹر')}</dd></div>
                <div className="flex justify-between"><dt className="text-black/55">{tx('Stores inside', 'اندر اسٹورز')}</dt><dd className="tabular-nums">{sel.stores}</dd></div>
                <div className="flex justify-between"><dt className="text-black/55">{tx('Today\'s orders', 'آج کے آرڈرز')}</dt><dd className="tabular-nums">{sel.orders_today}</dd></div>
              </dl>
              <button onClick={() => startEdit(sel)} className="mt-4 h-11 w-full rounded-xl border border-line font-semibold">{tx('Change shape or fee', 'شکل یا فیس بدلیں')}</button>
            </Panel>
          ) : null}

          <Panel title={tx('All zones', 'سب زونز')}>
            <ul className="divide-y divide-line">
              {(zones ?? []).map((z, i) => (
                <li key={z.id}>
                  <button onClick={() => { if (!form) setSelected(z.id); }} className={`flex w-full items-center gap-3 py-2.5 text-left ${z.id === selected ? 'font-semibold' : ''}`}>
                    <span className="h-3.5 w-3.5 shrink-0 rounded-full" style={{ background: PALETTE[i % PALETTE.length], opacity: z.is_active ? 1 : 0.35 }} />
                    <span className="min-w-0 flex-1 truncate">{z.name}</span>
                    <span className="text-sm tabular-nums text-black/55">{rupees(z.base_delivery_fee)} + {z.per_km_fee}{tx('/km', '/کلومیٹر')}</span>
                    {!z.is_active && <Pill>{tx('Closed', 'بند')}</Pill>}
                  </button>
                </li>
              ))}
              {zones && zones.length === 0 && <li className="py-3 text-black/50">{tx('No zones yet. Create one with "+ New zone".', 'ابھی کوئی زون نہیں۔ "+ نیا زون" سے بنائیں۔')}</li>}
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  );
}
