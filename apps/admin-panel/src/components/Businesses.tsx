'use client';
import { useEffect, useState } from 'react';
import { rupees } from '@/lib/admin';
import { platformApi, publicLink, type BusinessInput, type BusinessRow, type Connection, type NewKey, type TypeRow } from '@/lib/platform';
import { btn, btnMain, Field, inputCls, Modal, Panel, Pill, Table, td } from './ui';

const MULTAN = { lat: 30.1979, lng: 71.4725 };

/** Every registered business of every type: add one in a form, set its own commission, connect its website. */
export function Businesses({ city }: { city: number }) {
  const [types, setTypes] = useState<TypeRow[]>([]);
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<BusinessRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [rateFor, setRateFor] = useState<BusinessRow | null>(null);
  const [connFor, setConnFor] = useState<BusinessRow | null>(null);
  const [catsFor, setCatsFor] = useState<BusinessRow | null>(null);

  const load = () => platformApi.businesses(city, type || undefined, q.trim() || undefined).then(setRows).catch((e) => setErr((e as Error).message));
  useEffect(() => { platformApi.types(city).then(setTypes).catch(() => {}); }, [city]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [city, type, q]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight">Karobar</h1>
          <p className="mt-1 max-w-[75ch] text-black/60">Har qisam ke register shuda karobar. Office yahan se seedha karobar daal sakta hai: malik ko mobile number aur password mil jata hai.</p>
        </div>
        <button className={btnMain} onClick={() => setAdding(true)}>+ Naya karobar</button>
      </div>
      <div className="flex flex-wrap gap-2">
        <select className={`${inputCls} max-w-xs`} value={type} onChange={(e) => setType(e.target.value)} aria-label="Qisam">
          <option value="">Sab qismein</option>
          {types.map((t) => <option key={t.id} value={t.slug}>{t.name}</option>)}
        </select>
        <input className={`${inputCls} max-w-sm`} placeholder="Naam, malik ya mobile se dhoondein" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      <Panel>
        <Table head={['Karobar', 'Qisam', 'Malik', 'Commission', 'Website', '']}>
          {(rows ?? []).map((b) => (
            <tr key={b.id}>
              <td className={td}>
                <div className="font-semibold">{b.store_name}</div>
                <div className="text-sm text-black/55">{(b.category_names ?? []).join(', ') || b.address}</div>
              </td>
              <td className={td}>
                <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: b.color ?? '#999' }} />{b.type_name}</span>
                <div className="mt-1">{b.kyc_status === 'approved' ? <Pill tone="ok">Manzoor</Pill> : <Pill tone="warn">{b.kyc_status}</Pill>}</div>
              </td>
              <td className={td}>{b.owner_name ?? '—'}<div className="text-sm text-black/55">{b.owner_phone}</div></td>
              <td className={td}>{b.commission_rate != null ? `${Number(b.commission_rate)}% (khaas)` : <span className="text-black/55">qisam wala</span>}</td>
              <td className={td}>{b.website_keys > 0 ? <Pill tone="brand">Juda hua · {b.website_orders} orders</Pill> : <span className="text-black/45">—</span>}</td>
              <td className={td}>
                <div className="flex flex-wrap gap-1.5">
                  {b.kind !== 'rx' && <button className="rounded-lg border border-line px-2 py-1 text-sm font-semibold" onClick={() => setCatsFor(b)}>Qismein</button>}
                  <button className="rounded-lg border border-line px-2 py-1 text-sm font-semibold" onClick={() => setRateFor(b)}>Commission</button>
                  {b.kind !== 'rx' && <button className="rounded-lg border border-line px-2 py-1 text-sm font-semibold" onClick={() => setConnFor(b)}>Website jorein</button>}
                </div>
              </td>
            </tr>
          ))}
        </Table>
        {rows?.length === 0 && <p className="p-3 text-black/50">Koi karobar nahi mila.</p>}
      </Panel>
      {adding && <AddBusiness types={types.filter((t) => t.kind !== 'rx')} onClose={() => setAdding(false)} onSaved={load} />}
      {rateFor && <Commission b={rateFor} onClose={() => setRateFor(null)} onSaved={() => { setRateFor(null); void load(); }} />}
      {catsFor && <BusinessCats b={catsFor} type={types.find((t) => t.id === catsFor.type_id)} onClose={() => setCatsFor(null)} onSaved={() => { setCatsFor(null); void load(); }} />}
      {connFor && <WebsiteConnection b={connFor} onClose={() => { setConnFor(null); void load(); }} />}
    </div>
  );
}

function AddBusiness({ types, onClose, onSaved }: { types: TypeRow[]; onClose: () => void; onSaved: () => void }) {
  const [v, setV] = useState<BusinessInput>({
    typeId: types[0]?.id ?? 0, businessName: '', ownerName: '', ownerPhone: '', ownerCnic: '', businessPhone: '', regNo: '', address: '',
    lat: MULTAN.lat, lng: MULTAN.lng, categoryIds: [], description: '', visitFee: '', websiteUrl: '', serviceRadiusM: 10000, hasOwnRiders: false, makePassword: true,
  });
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<{ password?: string | null } | null>(null);
  const set = <K extends keyof BusinessInput>(k: K, x: BusinessInput[K]) => setV((o) => ({ ...o, [k]: x }));
  const t = types.find((x) => x.id === v.typeId);

  /** Accepts "30.19, 71.47" or a Google Maps link with @lat,lng in it. */
  function pastePlace(s: string) {
    const m = s.match(/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/);
    if (m) setV((o) => ({ ...o, lat: Number(m[1]), lng: Number(m[2]) }));
  }

  async function save() {
    setErr(null); setSaving(true);
    try {
      const r = await platformApi.createBusiness({ ...v, visitFee: v.visitFee === '' ? undefined : v.visitFee } as BusinessInput);
      setDone({ password: r.password });
      onSaved();
    } catch (e) { setErr((e as Error).message); } finally { setSaving(false); }
  }

  if (done) return (
    <Modal title="Karobar ban gaya">
      <p className="text-black/70">{v.businessName} manzoor ho kar list mein aa gaya hai. Malik vendor panel mein is mobile number se login karega: <b>{v.ownerPhone}</b></p>
      {done.password ? (
        <div className="mt-3 rounded-xl bg-warnbg p-3">
          <div className="text-sm font-semibold text-warn">Password (sirf abhi dikhega, malik ko bata dein):</div>
          <div className="mt-1 select-all font-mono text-xl font-bold">{done.password}</div>
        </div>
      ) : <p className="mt-3 text-black/60">Is number ka pehle se password hai, wohi chalega.</p>}
      <div className="mt-4 flex justify-end"><button className={btnMain} onClick={onClose}>Theek hai</button></div>
    </Modal>
  );

  return (
    <Modal title="Naya karobar daalein" wide>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Qisam">
          <select className={inputCls} value={v.typeId} onChange={(e) => setV((o) => ({ ...o, typeId: Number(e.target.value), categoryIds: [] }))}>
            {types.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </Field>
        <Field label="Karobar ka naam"><input className={inputCls} value={v.businessName} onChange={(e) => set('businessName', e.target.value)} /></Field>
        <Field label="Malik ka naam"><input className={inputCls} value={v.ownerName} onChange={(e) => set('ownerName', e.target.value)} /></Field>
        <Field label="Malik ka mobile" hint="Isi number se login hoga"><input className={inputCls} inputMode="tel" placeholder="03xx xxxxxxx" value={v.ownerPhone} onChange={(e) => set('ownerPhone', e.target.value)} /></Field>
        <Field label="Malik ka CNIC"><input className={inputCls} placeholder="36302-1234567-1" value={v.ownerCnic} onChange={(e) => set('ownerCnic', e.target.value)} /></Field>
        <Field label="Dukaan ka number (agar alag ho)"><input className={inputCls} inputMode="tel" value={v.businessPhone} onChange={(e) => set('businessPhone', e.target.value)} /></Field>
        <Field label="Pata" className="sm:col-span-2"><input className={inputCls} value={v.address} onChange={(e) => set('address', e.target.value)} /></Field>
        <Field label="Jagah (lat, lng)" hint="Google Maps se jagah ka link ya '30.19, 71.47' paste karein" className="sm:col-span-2">
          <span className="flex gap-2">
            <input className={inputCls} placeholder="Link ya lat, lng" onChange={(e) => pastePlace(e.target.value)} />
            <span className="whitespace-nowrap self-center text-sm text-black/60">{v.lat.toFixed(5)}, {v.lng.toFixed(5)}</span>
          </span>
        </Field>
        {t && t.categories.length > 0 && (
          <Field label="Kya kya karta hai / bechta hai" className="sm:col-span-2">
            <span className="flex flex-wrap gap-2">
              {t.categories.filter((c) => c.is_active).map((c) => {
                const on = v.categoryIds.includes(c.id);
                return <button type="button" key={c.id} onClick={() => set('categoryIds', on ? v.categoryIds.filter((x) => x !== c.id) : [...v.categoryIds, c.id])}
                  className={`rounded-full border px-3 py-1 text-[15px] ${on ? 'border-plum bg-plum text-white' : 'border-line'}`}>{c.name}</button>;
              })}
            </span>
          </Field>
        )}
        {t?.kind === 'service' && <Field label="Apni visit fee (Rs)" hint={`Khali = qisam wali Rs ${Number(t.visit_fee)}`}><input className={inputCls} inputMode="numeric" value={v.visitFee} onChange={(e) => set('visitFee', e.target.value === '' ? '' : Number(e.target.value))} /></Field>}
        <Field label="Kitni door tak kaam (meter)"><input className={inputCls} inputMode="numeric" value={v.serviceRadiusM} onChange={(e) => set('serviceRadiusM', Number(e.target.value))} /></Field>
        <Field label="Apni website (agar ho)"><input className={inputCls} placeholder="https://" value={v.websiteUrl} onChange={(e) => set('websiteUrl', e.target.value)} /></Field>
        <Field label="Registration / NTN (agar ho)"><input className={inputCls} value={v.regNo} onChange={(e) => set('regNo', e.target.value)} /></Field>
        <Field label="Thori tafseel" className="sm:col-span-2"><textarea className="min-h-16 w-full rounded-xl border border-line p-3" value={v.description} onChange={(e) => set('description', e.target.value)} /></Field>
      </div>
      {t?.kind === 'shop' && (
        <label className="mt-3 flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={v.hasOwnRiders} onChange={(e) => set('hasOwnRiders', e.target.checked)} /> Apne delivery wale hain</label>
      )}
      {err && <p className="mt-3 rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button className={btn} onClick={onClose}>Wapas</button>
        <button className={btnMain} disabled={saving || !v.typeId} onClick={save}>{saving ? 'Ban raha hai…' : 'Karobar banayein'}</button>
      </div>
    </Modal>
  );
}

function Commission({ b, onClose, onSaved }: { b: BusinessRow; onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState(b.commission_rate != null ? String(Number(b.commission_rate)) : '');
  const [err, setErr] = useState<string | null>(null);
  async function save(useType: boolean) {
    const n = Number(text.trim());
    if (!useType && !(text.trim() !== '' && n >= 0 && n <= 50)) { setErr('0 se 50 ke darmiyan likhein'); return; }
    try { await platformApi.businessCommission(b.id, useType ? null : Math.round(n * 100) / 100); onSaved(); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Modal title={`${b.store_name}: khaas commission`}>
      <p className="text-black/65">Sirf is karobar ke naye orders/bookings par. Khali chhorein to {b.type_name} ka commission lagega.</p>
      <Field label="Commission %" className="mt-3"><input className={inputCls} inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} /></Field>
      {err && <p className="mt-3 rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button className={btn} onClick={onClose}>Wapas</button>
        <button className={btn} onClick={() => save(true)}>Qisam wala lagayein</button>
        <button className={btnMain} onClick={() => save(false)}>Mehfooz karein</button>
      </div>
    </Modal>
  );
}

function BusinessCats({ b, type, onClose, onSaved }: { b: BusinessRow; type?: TypeRow; onClose: () => void; onSaved: () => void }) {
  const [ids, setIds] = useState<number[]>(b.category_ids ?? []);
  const [err, setErr] = useState<string | null>(null);
  return (
    <Modal title={`${b.store_name}: kya kya karta hai`}>
      <div className="flex flex-wrap gap-2">
        {(type?.categories ?? []).filter((c) => c.is_active).map((c) => {
          const on = ids.includes(c.id);
          return <button key={c.id} onClick={() => setIds(on ? ids.filter((x) => x !== c.id) : [...ids, c.id])}
            className={`rounded-full border px-3 py-1 ${on ? 'border-plum bg-plum text-white' : 'border-line'}`}>{c.name}</button>;
        })}
      </div>
      <p className="mt-2 text-sm text-black/50">Service ki booking sirf unhi karobar ko jati hai jin ke paas woh qisam ho.</p>
      {err && <p className="mt-3 rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <button className={btn} onClick={onClose}>Wapas</button>
        <button className={btnMain} onClick={async () => { try { await platformApi.editBusiness(b.id, { categoryIds: ids }); onSaved(); } catch (e) { setErr((e as Error).message); } }}>Mehfooz karein</button>
      </div>
    </Modal>
  );
}

/** Connect a business's own website: a ready order page link, or an API key for their developer (orders then arrive here). */
export function WebsiteConnection({ b, onClose, load = platformApi.connection, create = platformApi.newKey, edit = platformApi.editKey, revoke = platformApi.revokeKey }: {
  b: { id: string; store_name: string }; onClose: () => void;
  load?: (id: string) => Promise<Connection>; create?: (id: string, x: { label?: string; webhookUrl?: string }) => Promise<NewKey>;
  edit?: (id: string, keyId: string, url: string | null) => Promise<unknown>; revoke?: (id: string, keyId: string) => Promise<unknown>;
}) {
  const [c, setC] = useState<Connection | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [label, setLabel] = useState('');
  const [hook, setHook] = useState('');
  const [fresh, setFresh] = useState<NewKey | null>(null);
  const [copied, setCopied] = useState('');
  const reload = () => load(b.id).then(setC).catch((e) => setErr((e as Error).message));
  useEffect(() => { void reload(); }, [b.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const copy = (s: string, what: string) => { void navigator.clipboard?.writeText(s); setCopied(what); setTimeout(() => setCopied(''), 1500); };
  const pageLink = c ? publicLink(c.orderPagePath) : '';
  const apiBase = publicLink('/v1/external');
  const embed = `<iframe src="${pageLink}" style="width:100%;max-width:520px;height:720px;border:0" title="SAB KUCH order"></iframe>`;

  async function act(f: () => Promise<unknown>) { setErr(null); try { await f(); await reload(); } catch (e) { setErr((e as Error).message); } }

  return (
    <Modal title={`${b.store_name}: website se jorein`} wide>
      {!c && !err && <p className="text-black/50">Load ho raha hai…</p>}
      {c && (
        <div className="space-y-5">
          <section>
            <h3 className="font-bold">1. Aasaan tareeqa: order ka page</h3>
            <p className="text-[15px] text-black/60">Yeh link karobar apni website, Facebook ya WhatsApp par laga de. Customer wahan se order/booking kare to seedha yahan aata hai.</p>
            <div className="mt-2 flex gap-2"><input readOnly className={inputCls} value={pageLink} /><button className={btn} onClick={() => copy(pageLink, 'link')}>{copied === 'link' ? 'Copy ho gaya' : 'Copy'}</button></div>
            <p className="mt-2 text-sm text-black/55">Website ke andar dikhana ho to yeh code:</p>
            <div className="mt-1 flex gap-2"><input readOnly className={`${inputCls} font-mono text-sm`} value={embed} /><button className={btn} onClick={() => copy(embed, 'embed')}>{copied === 'embed' ? 'Copy ho gaya' : 'Copy'}</button></div>
          </section>

          <section>
            <h3 className="font-bold">2. Developer wala tareeqa: API key</h3>
            <p className="text-[15px] text-black/60">
              Website ka developer apne checkout se order <span className="font-mono">{apiBase}/orders</span> par bhej de (header <span className="font-mono">x-api-key</span>).
              Order ka status badlay to hum unke webhook link par signed khabar bhejte hain. Poori tafseel guide mein hai.
            </p>
            <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
              {c.keys.map((k) => (
                <li key={k.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <div className="min-w-0">
                    <span className="font-semibold">{k.label}</span> <span className="font-mono text-sm text-black/55">{k.key_prefix}…</span>
                    <div className="truncate text-sm text-black/55">{k.webhook_url ? `Webhook: ${k.webhook_url}` : 'Webhook nahi'} · {k.last_used_at ? `aakhri istemal ${new Date(k.last_used_at).toLocaleString('en-PK')}` : 'abhi istemal nahi hui'}</div>
                  </div>
                  {k.revoked_at ? <Pill>Band</Pill> : (
                    <span className="flex gap-1.5">
                      <button className="rounded-lg border border-line px-2 py-1 text-sm font-semibold" onClick={() => { const u = window.prompt('Webhook link (https://…), khali = hata dein', k.webhook_url ?? ''); if (u !== null) void act(() => edit(b.id, k.id, u.trim() || null)); }}>Webhook</button>
                      <button className="rounded-lg border border-red-200 px-2 py-1 text-sm font-semibold text-red-700" onClick={() => { if (window.confirm('Yeh key band karein? Website ke orders is key se ruk jayenge.')) void act(() => revoke(b.id, k.id)); }}>Band karein</button>
                    </span>
                  )}
                </li>
              ))}
              {c.keys.length === 0 && <li className="p-3 text-black/50">Abhi koi key nahi.</li>}
            </ul>
            {fresh ? (
              <div className="mt-3 rounded-xl bg-warnbg p-3">
                <div className="text-sm font-semibold text-warn">Nayi key aur webhook secret sirf abhi dikhenge. Developer ko mehfooz tareeqe se dein, chat ya group mein na daalein.</div>
                <div className="mt-2 text-sm">API key</div><div className="select-all break-all font-mono font-bold">{fresh.apiKey}</div>
                <div className="mt-2 text-sm">Webhook secret</div><div className="select-all break-all font-mono">{fresh.webhookSecret}</div>
                <button className={`${btn} mt-3`} onClick={() => setFresh(null)}>Maine save kar li</button>
              </div>
            ) : (
              <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
                <input className={inputCls} placeholder="Naam, jaise website" value={label} onChange={(e) => setLabel(e.target.value)} />
                <input className={inputCls} placeholder="Webhook link (optional) https://…" value={hook} onChange={(e) => setHook(e.target.value)} />
                <button className={btnMain} onClick={() => act(async () => { setFresh(await create(b.id, { label: label || undefined, webhookUrl: hook || undefined })); setLabel(''); setHook(''); })}>Nayi key</button>
              </div>
            )}
          </section>

          {c.recentOrders.length > 0 && (
            <section>
              <h3 className="font-bold">Website se aaye orders</h3>
              <ul className="mt-2 text-[15px]">
                {c.recentOrders.map((o) => (
                  <li key={o.id} className="flex flex-wrap justify-between gap-2 border-b border-line py-1.5">
                    <span>{o.order_number} {o.external_ref && <span className="text-black/50">({o.external_ref})</span>}</span>
                    <span>{rupees(o.total_amount)} · {o.status}{o.webhook_status && <span className="text-black/50"> · webhook {o.webhook_status}</span>}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
      {err && <p className="mt-3 rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      <div className="mt-5 flex justify-end"><button className={btn} onClick={onClose}>Band karein</button></div>
    </Modal>
  );
}
