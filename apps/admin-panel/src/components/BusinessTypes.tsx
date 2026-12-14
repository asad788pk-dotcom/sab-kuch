'use client';
import { useEffect, useState } from 'react';
import { ICONS, KIND_LABEL, platformApi, type CategoryInput, type CategoryRow, type TypeInput, type TypeRow } from '@/lib/platform';
import { btn, btnMain, Field, inputCls, Modal, Panel, Pill, Toggle } from './ui';

const num = (v: string | number | null | undefined) => Number(v ?? 0);
const commissionText = (t: TypeRow) =>
  t.commission_type === 'fixed' ? `Rs ${num(t.commission_fixed)} har kaam/order` : `${num(t.city_commission_rate ?? t.default_commission_rate)}%`;

const EMPTY: TypeInput = {
  name: '', nameUr: '', kind: 'service', tagline: '', description: '', icon: 'store', color: '#6B4E9B', keywords: '', providerLabel: '',
  commissionType: 'percent', commissionRate: 10, commissionFixed: 0, visitFee: 0, minOrderAmount: 0, searchRadiusM: 10000, cityId: 1,
  activeInCity: false, categories: [],
};

/**
 * Every kind of business in the app: Pharmacy, Grocery, Plumber, Wholesale ... One form adds a new one, with its
 * categories and commission; it shows in the customer app (when switched on) and providers can register for it. No new code needed.
 */
export function BusinessTypes({ city }: { city: number }) {
  const [rows, setRows] = useState<TypeRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [confirm, setConfirm] = useState<TypeRow | null>(null);
  const [form, setForm] = useState<{ edit: TypeRow | null; v: TypeInput } | null>(null);
  const [catFor, setCatFor] = useState<TypeRow | null>(null);

  const load = () => platformApi.types(city).then(setRows).catch((e) => setErr((e as Error).message));
  useEffect(() => { load(); }, [city]); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(id: number, f: () => Promise<unknown>) {
    setErr(null); setBusy(id);
    try { await f(); await load(); } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  }

  const openEdit = (t: TypeRow) => setForm({
    edit: t,
    v: {
      ...EMPTY, name: t.name, nameUr: t.name_ur ?? '', kind: t.kind === 'service' ? 'service' : 'shop', tagline: t.tagline ?? '', description: t.description ?? '',
      icon: t.icon, color: t.color ?? '#6B4E9B', keywords: t.keywords ?? '', providerLabel: t.provider_label ?? '', commissionType: t.commission_type,
      commissionRate: num(t.city_commission_rate ?? t.default_commission_rate), commissionFixed: num(t.commission_fixed), visitFee: num(t.visit_fee),
      minOrderAmount: num(t.min_order_amount), searchRadiusM: t.search_radius_m ?? 10000, cityId: city, activeInCity: !!t.city_active,
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight">Karobar ki qismein aur commission</h1>
          <p className="mt-1 max-w-[75ch] text-black/60">
            Har qisam (dukaan ya service) yahan se banti hai. On karte hi Multan ke customers ko app mein nazar aati hai aur log us mein register ho sakte hain.
            Har tabdeeli audit log mein likhi jati hai.
          </p>
        </div>
        <button className={btnMain} onClick={() => { setErr(null); setForm({ edit: null, v: { ...EMPTY, cityId: city } }); }}>+ Nayi qisam banayein</button>
      </div>
      {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      {!rows && !err && <p className="text-black/50">Load ho raha hai…</p>}
      <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(290px,1fr))]">
        {(rows ?? []).map((t) => (
          <Panel key={t.id} className="relative overflow-hidden">
            <div className="absolute inset-x-0 top-0 h-1.5" style={{ background: t.color ?? '#6B4E9B' }} />
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl text-sm font-bold text-white" style={{ background: t.color ?? '#6B4E9B' }}>
                    {t.name.slice(0, 2).toUpperCase()}
                  </span>
                  <div className="min-w-0">
                    <div className="truncate text-xl font-bold">{t.name}</div>
                    {t.name_ur && <div dir="rtl" className="text-right text-[15px] text-black/55">{t.name_ur}</div>}
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {t.city_active ? <Pill tone="ok">Khula hai</Pill> : <Pill>Band</Pill>}
                  <Pill tone="brand">{KIND_LABEL[t.kind]}</Pill>
                </div>
              </div>
              <Toggle on={!!t.city_active} disabled={busy === t.id} label={`${t.name} on/off`} onChange={() => setConfirm(t)} />
            </div>
            {t.tagline && <p className="mt-3 text-[15px] text-black/70">{t.tagline}</p>}
            <dl className="mt-3 space-y-1 text-[15px]">
              <div className="flex justify-between"><dt className="text-black/55">Commission</dt><dd className="font-semibold">{commissionText(t)}</dd></div>
              {t.kind === 'service' && <div className="flex justify-between"><dt className="text-black/55">Visit fee</dt><dd>Rs {num(t.visit_fee)}</dd></div>}
              <div className="flex justify-between"><dt className="text-black/55">Talaash ka daira</dt><dd>{((t.search_radius_m ?? 3000) / 1000).toFixed(1)} km</dd></div>
              <div className="flex justify-between"><dt className="text-black/55">Karobar</dt><dd>{t.businesses}{t.pending > 0 && <span className="text-warn"> · {t.pending} naye</span>}</dd></div>
            </dl>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {t.categories.filter((c) => c.is_active).map((c) => <span key={c.id} className="rounded-full bg-black/5 px-2.5 py-0.5 text-[13px]">{c.name}{c.children?.length ? ` (${c.children.length})` : ''}</span>)}
              {t.categories.length === 0 && t.kind !== 'rx' && <span className="text-sm text-black/45">Abhi koi khaas qisam nahi</span>}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button className={btn} disabled={busy === t.id} onClick={() => openEdit(t)}>Badlein</button>
              {t.kind !== 'rx' && <button className={btn} disabled={busy === t.id} onClick={() => setCatFor(t)}>Qismein ({t.categories.length})</button>}
            </div>
          </Panel>
        ))}
      </div>

      {confirm && (
        <Modal title={`${confirm.name} ${confirm.city_active ? 'band' : 'shuru'} karein?`}>
          <p className="text-black/65">
            {confirm.city_active
              ? `Multan ke customers ko ${confirm.name} nazar aana band ho jayega. Chal rahe orders aur bookings poore honge.`
              : `Multan ke sab customers ko ${confirm.name} foran nazar aane lagega. Pehle yaqeen kar lein ke karobar register aur tayyar hain.`}
          </p>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button onClick={() => setConfirm(null)} className={btn}>Wapas</button>
            <button onClick={() => { const t = confirm; setConfirm(null); void run(t.id, () => platformApi.cityType(city, t.id, { isActive: !t.city_active })); }}
              className={`h-11 rounded-xl px-4 font-bold text-white ${confirm.city_active ? 'bg-red-600' : 'bg-ok'}`}>
              Haan, {confirm.city_active ? 'band' : 'shuru'} karein
            </button>
          </div>
        </Modal>
      )}
      {form && <TypeForm city={city} edit={form.edit} initial={form.v} onClose={() => setForm(null)} onSaved={() => { setForm(null); void load(); }} />}
      {catFor && <Categories type={rows?.find((r) => r.id === catFor.id) ?? catFor} onClose={() => setCatFor(null)} onChanged={load} />}
    </div>
  );
}

function TypeForm({ city, edit, initial, onClose, onSaved }: { city: number; edit: TypeRow | null; initial: TypeInput; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState<TypeInput>(initial);
  const [cats, setCats] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const set = <K extends keyof TypeInput>(k: K, x: TypeInput[K]) => setV((o) => ({ ...o, [k]: x }));
  const rx = edit?.kind === 'rx';

  async function save() {
    setErr(null);
    if (v.name.trim().length < 2) { setErr('Karobar ki qisam ka naam likhein'); return; }
    if (v.commissionType === 'percent' && !(v.commissionRate >= 0 && v.commissionRate <= 50)) { setErr('Commission 0 se 50 feesad tak'); return; }
    setSaving(true);
    try {
      if (!edit) {
        const categories: CategoryInput[] = cats.split(/[,\n]/).map((x) => x.trim()).filter((x) => x.length >= 2).map((name) => ({ name }));
        await platformApi.createType({ ...v, cityId: city, categories });
      } else {
        await platformApi.editType(edit.id, {
          name: v.name, nameUr: v.nameUr, tagline: v.tagline, description: v.description, icon: v.icon, color: v.color, keywords: v.keywords,
          providerLabel: v.providerLabel || null, visitFee: v.visitFee, ...(rx ? {} : { commissionType: v.commissionType, commissionFixed: v.commissionFixed }),
          // The percent is the line's default; the city figure below overrides it for Multan.
          ...(v.commissionType === 'percent' ? { commissionRate: v.commissionRate } : {}),
        });
        await platformApi.cityType(city, edit.id, {
          isActive: !!edit.city_active, searchRadiusM: Math.min(15000, v.searchRadiusM), minOrderAmount: v.minOrderAmount,
          commissionRate: v.commissionType === 'percent' ? v.commissionRate : null,
        });
      }
      onSaved();
    } catch (e) { setErr((e as Error).message); } finally { setSaving(false); }
  }

  return (
    <Modal title={edit ? `${edit.name} badlein` : 'Nayi karobar ki qisam'} wide>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Naam (English)" hint="Jaise Plumber, Tailor, Bakery"><input className={inputCls} value={v.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label="Naam (Urdu)" hint="App mein saath likha aata hai"><input dir="rtl" className={inputCls} value={v.nameUr} onChange={(e) => set('nameUr', e.target.value)} /></Field>
        {!edit && (
          <Field label="Kis tarah ka karobar?" hint="Dukaan = customer saman mangwata hai. Service = koi ghar aa kar kaam karta hai (time aur pata ke saath booking).">
            <select className={inputCls} value={v.kind} onChange={(e) => set('kind', e.target.value as 'shop' | 'service')}>
              <option value="service">Service (plumber, electrician, painter …)</option>
              <option value="shop">Dukaan / wholesale (saman ki delivery)</option>
            </select>
          </Field>
        )}
        <Field label="Provider ko kya kehte hain" hint="Jaise Mistri, Dukaan, Darzi"><input className={inputCls} value={v.providerLabel} onChange={(e) => set('providerLabel', e.target.value)} /></Field>
        <Field label="Chhoti line (app mein)" className="sm:col-span-2"><input className={inputCls} value={v.tagline} onChange={(e) => set('tagline', e.target.value)} placeholder="Jaise: Tajurba kaar mistri, ghanton mein ghar par" /></Field>
        <Field label="Talaash ke alfaaz" hint="Customer jo likh kar dhoondte hain, jaise: nalka pani leak tanki" className="sm:col-span-2">
          <input className={inputCls} value={v.keywords} onChange={(e) => set('keywords', e.target.value)} />
        </Field>
        <Field label="Nishan (icon)">
          <select className={inputCls} value={v.icon} onChange={(e) => set('icon', e.target.value)}>{ICONS.map((i) => <option key={i} value={i}>{i}</option>)}</select>
        </Field>
        <Field label="Rang">
          <span className="flex gap-2"><input type="color" className="h-11 w-14 rounded-xl border border-line" value={v.color} onChange={(e) => set('color', e.target.value)} />
            <input className={inputCls} value={v.color} onChange={(e) => set('color', e.target.value)} /></span>
        </Field>
      </div>

      <h3 className="mt-5 text-lg font-bold">Hamara commission</h3>
      <div className="mt-2 grid gap-3 sm:grid-cols-3">
        {!rx && (
          <Field label="Kis tarah">
            <select className={inputCls} value={v.commissionType} onChange={(e) => set('commissionType', e.target.value as 'percent' | 'fixed')}>
              <option value="percent">Feesad (%)</option><option value="fixed">Har kaam par fixed raqam</option>
            </select>
          </Field>
        )}
        {v.commissionType === 'percent'
          ? <Field label="Commission %" hint="Har order/kaam ki raqam ka"><input inputMode="decimal" className={inputCls} value={v.commissionRate} onChange={(e) => set('commissionRate', Number(e.target.value))} /></Field>
          : <Field label="Fixed raqam (Rs)"><input inputMode="numeric" className={inputCls} value={v.commissionFixed} onChange={(e) => set('commissionFixed', Number(e.target.value))} /></Field>}
        {(v.kind === 'service' && !rx) && <Field label="Visit fee (Rs)" hint="Customer ko pehle se dikhti hai"><input inputMode="numeric" className={inputCls} value={v.visitFee} onChange={(e) => set('visitFee', Number(e.target.value))} /></Field>}
        {v.kind === 'shop' && <Field label="Kam se kam order (Rs)"><input inputMode="numeric" className={inputCls} value={v.minOrderAmount} onChange={(e) => set('minOrderAmount', Number(e.target.value))} /></Field>}
        <Field label="Talaash ka daira (meter)" hint="15000 = 15 km tak"><input inputMode="numeric" className={inputCls} value={v.searchRadiusM} onChange={(e) => set('searchRadiusM', Number(e.target.value))} /></Field>
      </div>
      <p className="mt-2 text-sm text-black/50">Naya commission sirf naye orders aur bookings par lagta hai. Kisi aik karobar ka alag commission &quot;Karobar&quot; tab se.</p>

      {!edit && (
        <>
          <Field label="Is ki qismein (comma se alag)" hint="Jaise: Gents suit, Ladies suit, Alteration. Baad mein aur bhi daal sakte hain." className="mt-4">
            <textarea className="min-h-20 w-full rounded-xl border border-line p-3" value={cats} onChange={(e) => setCats(e.target.value)} />
          </Field>
          <label className="mt-3 flex items-center gap-2 font-semibold">
            <input type="checkbox" checked={v.activeInCity} onChange={(e) => set('activeInCity', e.target.checked)} className="h-5 w-5" />
            Multan mein abhi customers ko dikha dein
          </label>
        </>
      )}
      {err && <p className="mt-3 rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button className={btn} onClick={onClose}>Wapas</button>
        <button className={btnMain} disabled={saving} onClick={save}>{saving ? 'Mehfooz ho raha…' : 'Mehfooz karein'}</button>
      </div>
    </Modal>
  );
}

function Categories({ type, onClose, onChanged }: { type: TypeRow; onClose: () => void; onChanged: () => Promise<unknown> | void }) {
  const [name, setName] = useState('');
  const [nameUr, setNameUr] = useState('');
  const [fee, setFee] = useState('');
  const [icon, setIcon] = useState('');
  const [parent, setParent] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function act(f: () => Promise<unknown>) {
    setErr(null); setBusy(true);
    try { await f(); await onChanged(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  const add = () => act(async () => {
    await platformApi.addCategory(type.id, {
      name, nameUr, ...(icon ? { icon } : {}), ...(fee ? { visitFee: Number(fee) } : {}), ...(parent ? { parentId: Number(parent) } : {}),
    });
    setName(''); setNameUr(''); setFee('');
  });

  const row = (c: CategoryRow, inner: boolean) => (
    <div className={`flex flex-wrap items-center justify-between gap-2 py-2 ${inner ? 'pl-6' : ''}`}>
      <div>
        {inner && <span className="mr-1 text-black/35">└</span>}
        <span className={inner ? '' : 'font-semibold'}>{c.name}</span>
        {c.name_ur && <span dir="rtl" className="ml-2 text-black/55">{c.name_ur}</span>}
        {c.visit_fee != null && <span className="ml-2 text-sm text-black/50">visit Rs {num(c.visit_fee)}</span>}
      </div>
      <div className="flex items-center gap-2">
        {c.is_active ? <Pill tone="ok">Nazar aati hai</Pill> : <Pill>Chhupi hui</Pill>}
        <Toggle on={c.is_active} disabled={busy} label={`${c.name} on/off`} onChange={(on) => act(() => platformApi.editCategory(c.id, { isActive: on }))} />
      </div>
    </div>
  );

  return (
    <Modal title={`${type.name}: qismein`} wide>
      <p className="mb-3 text-sm text-black/60">
        Har qisam app mein aik dabba (box) ban kar nazar aati hai. Kisi qisam ke andar choti qismein bhi daal sakte hain, jaise
        &quot;Makeup&quot; ke andar &quot;Lipstick&quot; aur &quot;Foundation&quot;: customer pehle bara dabba dabata hai, phir andar wale.
      </p>
      <ul className="divide-y divide-line rounded-xl border border-line">
        {type.categories.map((c: CategoryRow) => (
          <li key={c.id} className="px-3 py-1">
            {row(c, false)}
            {(c.children ?? []).map((k) => <div key={k.id}>{row(k, true)}</div>)}
          </li>
        ))}
        {type.categories.length === 0 && <li className="p-3 text-black/50">Abhi koi qisam nahi.</li>}
      </ul>
      <h3 className="mt-4 font-bold">Nayi qisam</h3>
      <div className="mt-2 grid gap-2 sm:grid-cols-3">
        <input className={inputCls} placeholder="Naam, jaise Geyser repair" value={name} onChange={(e) => setName(e.target.value)} />
        <input className={inputCls} dir="rtl" placeholder="اردو نام" value={nameUr} onChange={(e) => setNameUr(e.target.value)} />
        <select className={inputCls} value={parent} onChange={(e) => setParent(e.target.value)} aria-label="Kis ke andar">
          <option value="">Bara dabba (seedha {type.name} ke andar)</option>
          {type.categories.map((c) => <option key={c.id} value={c.id}>{c.name} ke andar</option>)}
        </select>
        <select className={inputCls} value={icon} onChange={(e) => setIcon(e.target.value)} aria-label="Nishan (icon)">
          <option value="">Nishan (icon): wohi jo karobar ka</option>
          {ICONS.map((i) => <option key={i} value={i}>{i}</option>)}
        </select>
        {type.kind === 'service' && <input className={inputCls} inputMode="numeric" placeholder="Alag visit fee (khali = wohi)" value={fee} onChange={(e) => setFee(e.target.value)} />}
      </div>
      {err && <p className="mt-3 rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button className={btn} onClick={onClose}>Band karein</button>
        <button className={btnMain} disabled={busy || name.trim().length < 2} onClick={add}>+ Qisam daalein</button>
      </div>
    </Modal>
  );
}
