'use client';
import { useEffect, useState } from 'react';
import { rupees } from '@/lib/admin';
import { platformApi, publicLink, type BusinessInput, type BusinessRow, type Connection, type NewKey, type TypeRow } from '@/lib/platform';
import { btn, btnMain, Field, inputCls, Modal, Panel, Pill, Table, td } from './ui';
import { tx } from '@/lib/lang';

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
  const [discFor, setDiscFor] = useState<BusinessRow | null>(null);

  const load = () => platformApi.businesses(city, type || undefined, q.trim() || undefined).then(setRows).catch((e) => setErr((e as Error).message));
  useEffect(() => { platformApi.types(city).then(setTypes).catch(() => {}); }, [city]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [city, type, q]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight">{tx('Business', 'کاروبار')}</h1>
          <p className="mt-1 max-w-[75ch] text-black/60">{tx('Registered businesses of every type. The office can add a business directly here: the owner gets a mobile number and password login.', 'ہر قسم کے رجسٹر شدہ کاروبار۔ دفتر یہاں سے سیدھا کاروبار ڈال سکتا ہے: مالک کو موبائل نمبر اور پاس ورڈ مل جاتا ہے۔')}</p>
        </div>
        <button className={btnMain} onClick={() => setAdding(true)}>{tx('+ New business', '+ نیا کاروبار')}</button>
      </div>
      <div className="flex flex-wrap gap-2">
        <select className={`${inputCls} max-w-xs`} value={type} onChange={(e) => setType(e.target.value)} aria-label={tx('Type', 'قسم')}>
          <option value="">{tx('All types', 'سب قسمیں')}</option>
          {types.map((t) => <option key={t.id} value={t.slug}>{t.name}</option>)}
        </select>
        <input className={`${inputCls} max-w-sm`} placeholder={tx('Search by name, owner or mobile', 'نام، مالک یا موبائل سے ڈھونڈیں')} value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      <Panel>
        <Table head={[tx('Business', 'کاروبار'), tx('Type', 'قسم'), tx('Owner', 'مالک'), tx('Commission', 'کمیشن'), tx('Website', 'ویب سائٹ'), '']}>
          {(rows ?? []).map((b) => (
            <tr key={b.id}>
              <td className={td}>
                <div className="font-semibold">{b.store_name}</div>
                <div className="text-sm text-black/55">{(b.category_names ?? []).join(', ') || b.address}</div>
              </td>
              <td className={td}>
                <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-full" style={{ background: b.color ?? '#999' }} />{b.type_name}</span>
                <div className="mt-1">{b.kyc_status === 'approved' ? <Pill tone="ok">{tx('Approved', 'منظور')}</Pill> : <Pill tone="warn">{b.kyc_status}</Pill>}</div>
                <div className="mt-1 text-sm text-black/55">{b.terms_version ? tx(`Terms v${b.terms_version} accepted`, `شرائط v${b.terms_version} منظور`) : tx('Terms not accepted yet', 'شرائط ابھی منظور نہیں')}</div>
              </td>
              <td className={td}>{b.owner_name ?? '—'}<div className="text-sm text-black/55">{b.owner_phone}</div></td>
              <td className={td}>
                {b.commission_rate != null ? tx(`${Number(b.commission_rate)}% (own)`, `${Number(b.commission_rate)}% (خاص)`) : <span className="text-black/55">{tx('type default', 'قسم والا')}</span>}
                {b.kind === 'rx' && Number(b.rx_discount_pct ?? 0) > 0 && <div className="text-sm text-black/55">{tx(`Discount ${Number(b.rx_discount_pct)}%`, `ڈسکاؤنٹ ${Number(b.rx_discount_pct)}%`)}</div>}
              </td>
              <td className={td}>{b.website_keys > 0 ? <Pill tone="brand">{tx('Connected ·', 'جڑا ہوا ·')} {b.website_orders} {tx('orders', 'آرڈرز')}</Pill> : <span className="text-black/45">—</span>}</td>
              <td className={td}>
                <div className="flex flex-wrap gap-1.5">
                  {b.kind !== 'rx' && <button className="rounded-lg border border-line px-2 py-1 text-sm font-semibold" onClick={() => setCatsFor(b)}>{tx('Categories', 'قسمیں')}</button>}
                  <button className="rounded-lg border border-line px-2 py-1 text-sm font-semibold" onClick={() => setRateFor(b)}>{tx('Commission', 'کمیشن')}</button>
                  {b.kind === 'rx' && <button className="rounded-lg border border-line px-2 py-1 text-sm font-semibold" onClick={() => setDiscFor(b)}>{tx('Discount', 'ڈسکاؤنٹ')}</button>}
                  {b.kind !== 'rx' && <button className="rounded-lg border border-line px-2 py-1 text-sm font-semibold" onClick={() => setConnFor(b)}>{tx('Connect website', 'ویب سائٹ جوڑیں')}</button>}
                </div>
              </td>
            </tr>
          ))}
        </Table>
        {rows?.length === 0 && <p className="p-3 text-black/50">{tx('No businesses found.', 'کوئی کاروبار نہیں ملا۔')}</p>}
      </Panel>
      {adding && <AddBusiness types={types.filter((t) => t.kind !== 'rx')} onClose={() => setAdding(false)} onSaved={load} />}
      {rateFor && <Commission b={rateFor} onClose={() => setRateFor(null)} onSaved={() => { setRateFor(null); void load(); }} />}
      {discFor && <RxDiscount b={discFor} onClose={() => setDiscFor(null)} onSaved={() => { setDiscFor(null); void load(); }} />}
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
    <Modal title={tx('Business created', 'کاروبار بن گیا')}>
      <p className="text-black/70">{v.businessName} {tx('is approved and in the list. The owner logs in to the partner panel with this mobile number:', 'منظور ہو کر لسٹ میں آ گیا ہے۔ مالک پارٹنر پینل میں اس موبائل نمبر سے لاگ ان کرے گا:')} <b>{v.ownerPhone}</b></p>
      {done.password ? (
        <div className="mt-3 rounded-xl bg-warnbg p-3">
          <div className="text-sm font-semibold text-warn">{tx('Password (shown only now, tell the owner):', 'پاس ورڈ (صرف ابھی دکھے گا، مالک کو بتا دیں):')}</div>
          <div className="mt-1 select-all font-mono text-xl font-bold">{done.password}</div>
        </div>
      ) : <p className="mt-3 text-black/60">{tx('This number already has a password; that one stays.', 'اس نمبر کا پہلے سے پاس ورڈ ہے، وہی چلے گا۔')}</p>}
      <div className="mt-4 flex justify-end"><button className={btnMain} onClick={onClose}>{tx('OK', 'ٹھیک ہے')}</button></div>
    </Modal>
  );

  return (
    <Modal title={tx('Add a new business', 'نیا کاروبار ڈالیں')} wide>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={tx('Type', 'قسم')}>
          <select className={inputCls} value={v.typeId} onChange={(e) => setV((o) => ({ ...o, typeId: Number(e.target.value), categoryIds: [] }))}>
            {types.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </Field>
        <Field label={tx('Business name', 'کاروبار کا نام')}><input className={inputCls} value={v.businessName} onChange={(e) => set('businessName', e.target.value)} /></Field>
        <Field label={tx('Owner\'s name', 'مالک کا نام')}><input className={inputCls} value={v.ownerName} onChange={(e) => set('ownerName', e.target.value)} /></Field>
        <Field label={tx('Owner\'s mobile', 'مالک کا موبائل')} hint={tx('Login uses this number', 'اسی نمبر سے لاگ ان ہو گا')}><input className={inputCls} inputMode="tel" placeholder="03xx xxxxxxx" value={v.ownerPhone} onChange={(e) => set('ownerPhone', e.target.value)} /></Field>
        <Field label={tx('Owner\'s CNIC', 'مالک کا شناختی کارڈ')}><input className={inputCls} placeholder="36302-1234567-1" value={v.ownerCnic} onChange={(e) => set('ownerCnic', e.target.value)} /></Field>
        <Field label={tx('Shop number (if different)', 'دکان کا نمبر (اگر الگ ہو)')}><input className={inputCls} inputMode="tel" value={v.businessPhone} onChange={(e) => set('businessPhone', e.target.value)} /></Field>
        <Field label={tx('Address', 'پتہ')} className="sm:col-span-2"><input className={inputCls} value={v.address} onChange={(e) => set('address', e.target.value)} /></Field>
        <Field label={tx('Location (lat, lng)', 'جگہ (lat, lng)')} hint={tx('Paste a Google Maps link or \'30.19, 71.47\'', 'گوگل میپس سے جگہ کا لنک یا \'30.19, 71.47\' پیسٹ کریں')} className="sm:col-span-2">
          <span className="flex gap-2">
            <input className={inputCls} placeholder={tx('Link or lat, lng', 'لنک یا lat, lng')} onChange={(e) => pastePlace(e.target.value)} />
            <span className="whitespace-nowrap self-center text-sm text-black/60">{v.lat.toFixed(5)}, {v.lng.toFixed(5)}</span>
          </span>
        </Field>
        {t && t.categories.length > 0 && (
          <Field label={tx('What it does / sells', 'کیا کیا کرتا ہے / بیچتا ہے')} className="sm:col-span-2">
            <span className="flex flex-wrap gap-2">
              {t.categories.filter((c) => c.is_active).map((c) => {
                const on = v.categoryIds.includes(c.id);
                return <button type="button" key={c.id} onClick={() => set('categoryIds', on ? v.categoryIds.filter((x) => x !== c.id) : [...v.categoryIds, c.id])}
                  className={`rounded-full border px-3 py-1 text-[15px] ${on ? 'border-plum bg-plum text-white' : 'border-line'}`}>{c.name}</button>;
              })}
            </span>
          </Field>
        )}
        {t?.kind === 'service' && <Field label={tx('Own visit fee (Rs)', 'اپنی وزٹ فیس (روپے)')} hint={tx(`Empty = type default Rs ${Number(t.visit_fee)}`, `خالی = قسم والی Rs ${Number(t.visit_fee)}`)}><input className={inputCls} inputMode="numeric" value={v.visitFee} onChange={(e) => set('visitFee', e.target.value === '' ? '' : Number(e.target.value))} /></Field>}
        <Field label={tx('Works up to (metres)', 'کتنی دور تک کام (میٹر)')}><input className={inputCls} inputMode="numeric" value={v.serviceRadiusM} onChange={(e) => set('serviceRadiusM', Number(e.target.value))} /></Field>
        <Field label={tx('Own website (if any)', 'اپنی ویب سائٹ (اگر ہو)')}><input className={inputCls} placeholder="https://" value={v.websiteUrl} onChange={(e) => set('websiteUrl', e.target.value)} /></Field>
        <Field label={tx('Registration / NTN (if any)', 'رجسٹریشن / NTN (اگر ہو)')}><input className={inputCls} value={v.regNo} onChange={(e) => set('regNo', e.target.value)} /></Field>
        <Field label={tx('Short description', 'تھوڑی تفصیل')} className="sm:col-span-2"><textarea className="min-h-16 w-full rounded-xl border border-line p-3" value={v.description} onChange={(e) => set('description', e.target.value)} /></Field>
      </div>
      {t?.kind === 'shop' && (
        <label className="mt-3 flex items-center gap-2"><input type="checkbox" className="h-5 w-5" checked={v.hasOwnRiders} onChange={(e) => set('hasOwnRiders', e.target.checked)} /> {tx('Has own delivery staff', 'اپنے ڈیلیوری والے ہیں')}</label>
      )}
      {err && <p className="mt-3 rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button className={btn} onClick={onClose}>{tx('Back', 'واپس')}</button>
        <button className={btnMain} disabled={saving || !v.typeId} onClick={save}>{saving ? tx('Creating…', 'بن رہا ہے…') : tx('Create business', 'کاروبار بنائیں')}</button>
      </div>
    </Modal>
  );
}

function Commission({ b, onClose, onSaved }: { b: BusinessRow; onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState(b.commission_rate != null ? String(Number(b.commission_rate)) : '');
  const [err, setErr] = useState<string | null>(null);
  async function save(useType: boolean) {
    const n = Number(text.trim());
    if (!useType && !(text.trim() !== '' && n >= 0 && n <= 50)) { setErr(tx('Enter between 0 and 50', '0 سے 50 کے درمیان لکھیں')); return; }
    try { await platformApi.businessCommission(b.id, useType ? null : Math.round(n * 100) / 100); onSaved(); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Modal title={tx(`${b.store_name}: own commission`, `${b.store_name}: خاص کمیشن`)}>
      <p className="text-black/65">{tx('Only for this business\'s new orders/bookings. Leave empty to use the', 'صرف اس کاروبار کے نئے آرڈرز/بکنگز پر۔ خالی چھوڑیں تو')} {b.type_name} {tx('commission.', 'کا کمیشن لگے گا۔')}</p>
      <Field label={tx('Commission %', 'کمیشن %')} className="mt-3"><input className={inputCls} inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} /></Field>
      {err && <p className="mt-3 rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button className={btn} onClick={onClose}>{tx('Back', 'واپس')}</button>
        <button className={btn} onClick={() => save(true)}>{tx('Use type default', 'قسم والا لگائیں')}</button>
        <button className={btnMain} onClick={() => save(false)}>{tx('Save', 'محفوظ کریں')}</button>
      </div>
    </Modal>
  );
}

/** The discount a pharmacy agreed to give on every medicine bill; its bill form starts here and can't go lower. */
function RxDiscount({ b, onClose, onSaved }: { b: BusinessRow; onClose: () => void; onSaved: () => void }) {
  const [text, setText] = useState(String(Number(b.rx_discount_pct ?? 0)));
  const [err, setErr] = useState<string | null>(null);
  async function save() {
    const n = Number(text.trim());
    if (!(text.trim() !== '' && n >= 0 && n <= 50)) { setErr(tx('Enter between 0 and 50', '0 سے 50 کے درمیان لکھیں')); return; }
    try { await platformApi.rxDiscount(b.id, Math.round(n * 100) / 100); onSaved(); } catch (e) { setErr((e as Error).message); }
  }
  return (
    <Modal title={tx(`${b.store_name}: discount on medicines`, `${b.store_name}: دوائی پر ڈسکاؤنٹ`)}>
      <p className="text-black/65">{tx(
        'The percent this pharmacy agreed to take off the full medicine rate on every bill. The customer sees it as its own line: medicines, discount, delivery, total. The pharmacy can give more on a bill, never less. Aim for a discount about equal to the delivery fee, so delivery feels free to the customer. 0 = no agreed discount.',
        'یہ فارمیسی ہر بل پر دوائی کے پورے ریٹ سے کتنے فیصد کم کرے گی۔ کسٹمر کو بل میں الگ لائن نظر آتی ہے: دوائی، ڈسکاؤنٹ، ڈیلیوری، کل۔ فارمیسی کسی بل پر زیادہ دے سکتی ہے، کم نہیں۔ کوشش کریں کہ ڈسکاؤنٹ تقریباً ڈیلیوری جتنا ہو، تاکہ کسٹمر کو ڈیلیوری مفت لگے۔ 0 = کوئی طے شدہ ڈسکاؤنٹ نہیں۔')}</p>
      <Field label={tx('Discount %', 'ڈسکاؤنٹ %')} className="mt-3"><input className={inputCls} inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} /></Field>
      {err && <p className="mt-3 rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button className={btn} onClick={onClose}>{tx('Back', 'واپس')}</button>
        <button className={btnMain} onClick={save}>{tx('Save', 'محفوظ کریں')}</button>
      </div>
    </Modal>
  );
}

function BusinessCats({ b, type, onClose, onSaved }: { b: BusinessRow; type?: TypeRow; onClose: () => void; onSaved: () => void }) {
  const [ids, setIds] = useState<number[]>(b.category_ids ?? []);
  const [err, setErr] = useState<string | null>(null);
  return (
    <Modal title={tx(`${b.store_name}: what it does`, `${b.store_name}: کیا کیا کرتا ہے`)}>
      <div className="flex flex-wrap gap-2">
        {(type?.categories ?? []).filter((c) => c.is_active).map((c) => {
          const on = ids.includes(c.id);
          return <button key={c.id} onClick={() => setIds(on ? ids.filter((x) => x !== c.id) : [...ids, c.id])}
            className={`rounded-full border px-3 py-1 ${on ? 'border-plum bg-plum text-white' : 'border-line'}`}>{c.name}</button>;
        })}
      </div>
      <p className="mt-2 text-sm text-black/50">{tx('A service booking goes only to businesses that have that category.', 'سروس کی بکنگ صرف انہی کاروبار کو جاتی ہے جن کے پاس وہ قسم ہو۔')}</p>
      {err && <p className="mt-3 rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <button className={btn} onClick={onClose}>{tx('Back', 'واپس')}</button>
        <button className={btnMain} onClick={async () => { try { await platformApi.editBusiness(b.id, { categoryIds: ids }); onSaved(); } catch (e) { setErr((e as Error).message); } }}>{tx('Save', 'محفوظ کریں')}</button>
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
    <Modal title={tx(`${b.store_name}: connect a website`, `${b.store_name}: ویب سائٹ سے جوڑیں`)} wide>
      {!c && !err && <p className="text-black/50">{tx('Loading…', 'لوڈ ہو رہا ہے…')}</p>}
      {c && (
        <div className="space-y-5">
          <section>
            <h3 className="font-bold">{tx('1. Easy way: an order page', '1۔ آسان طریقہ: آرڈر کا صفحہ')}</h3>
            <p className="text-[15px] text-black/60">{tx('The business puts this link on its website, Facebook or WhatsApp. Orders/bookings made there come straight here.', 'یہ لنک کاروبار اپنی ویب سائٹ، فیس بک یا واٹس ایپ پر لگا دے۔ کسٹمر وہاں سے آرڈر/بکنگ کرے تو سیدھا یہاں آتا ہے۔')}</p>
            <div className="mt-2 flex gap-2"><input readOnly className={inputCls} value={pageLink} /><button className={btn} onClick={() => copy(pageLink, 'link')}>{copied === 'link' ? tx('Copied', 'کاپی ہو گیا') : tx('Copy', 'کاپی')}</button></div>
            <p className="mt-2 text-sm text-black/55">{tx('To show it inside a website, use this code:', 'ویب سائٹ کے اندر دکھانا ہو تو یہ کوڈ:')}</p>
            <div className="mt-1 flex gap-2"><input readOnly className={`${inputCls} font-mono text-sm`} value={embed} /><button className={btn} onClick={() => copy(embed, 'embed')}>{copied === 'embed' ? tx('Copied', 'کاپی ہو گیا') : tx('Copy', 'کاپی')}</button></div>
          </section>

          <section>
            <h3 className="font-bold">{tx('2. Developer way: API key', '2۔ ڈیویلپر والا طریقہ: API کی')}</h3>
            <p className="text-[15px] text-black/60">
              {tx('The website developer sends orders from their checkout to', 'ویب سائٹ کا ڈیویلپر اپنے چیک آؤٹ سے آرڈر')} <span className="font-mono">{apiBase}/orders</span> {tx('(header', 'پر بھیج دے (ہیڈر')} <span className="font-mono">x-api-key</span>{tx('). When an order\'s status changes we send a signed message to their webhook link. Full details are in the guide.', ')۔ آرڈر کا اسٹیٹس بدلے تو ہم ان کے ویب ہک لنک پر دستخط شدہ خبر بھیجتے ہیں۔ پوری تفصیل گائیڈ میں ہے۔')}
            </p>
            <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
              {c.keys.map((k) => (
                <li key={k.id} className="flex flex-wrap items-center justify-between gap-2 p-3">
                  <div className="min-w-0">
                    <span className="font-semibold">{k.label}</span> <span className="font-mono text-sm text-black/55">{k.key_prefix}…</span>
                    <div className="truncate text-sm text-black/55">{k.webhook_url ? tx(`Webhook: ${k.webhook_url}`, `ویب ہک: ${k.webhook_url}`) : tx('No webhook', 'ویب ہک نہیں')} · {k.last_used_at ? tx(`last used ${new Date(k.last_used_at).toLocaleString('en-PK')}`, `آخری استعمال ${new Date(k.last_used_at).toLocaleString('en-PK')}`) : tx('not used yet', 'ابھی استعمال نہیں ہوئی')}</div>
                  </div>
                  {k.revoked_at ? <Pill>{tx('Closed', 'بند')}</Pill> : (
                    <span className="flex gap-1.5">
                      <button className="rounded-lg border border-line px-2 py-1 text-sm font-semibold" onClick={() => { const u = window.prompt(tx('Webhook link (https://…), empty = remove', 'ویب ہک لنک (https://…)، خالی = ہٹا دیں'), k.webhook_url ?? ''); if (u !== null) void act(() => edit(b.id, k.id, u.trim() || null)); }}>{tx('Webhook', 'ویب ہک')}</button>
                      <button className="rounded-lg border border-red-200 px-2 py-1 text-sm font-semibold text-red-700" onClick={() => { if (window.confirm(tx('Turn off this key? Website orders using it will stop.', 'یہ کی بند کریں؟ ویب سائٹ کے آرڈرز اس کی سے رک جائیں گے۔'))) void act(() => revoke(b.id, k.id)); }}>{tx('Close', 'بند کریں')}</button>
                    </span>
                  )}
                </li>
              ))}
              {c.keys.length === 0 && <li className="p-3 text-black/50">{tx('No keys yet.', 'ابھی کوئی کی نہیں۔')}</li>}
            </ul>
            {fresh ? (
              <div className="mt-3 rounded-xl bg-warnbg p-3">
                <div className="text-sm font-semibold text-warn">{tx('The new key and webhook secret are shown only now. Give them to the developer safely; don\'t post them in a chat or group.', 'نئی کی اور ویب ہک سیکرٹ صرف ابھی دکھیں گے۔ ڈیویلپر کو محفوظ طریقے سے دیں، چیٹ یا گروپ میں نہ ڈالیں۔')}</div>
                <div className="mt-2 text-sm">{tx('API key', 'API کی')}</div><div className="select-all break-all font-mono font-bold">{fresh.apiKey}</div>
                <div className="mt-2 text-sm">{tx('Webhook secret', 'ویب ہک سیکرٹ')}</div><div className="select-all break-all font-mono">{fresh.webhookSecret}</div>
                <button className={`${btn} mt-3`} onClick={() => setFresh(null)}>{tx('I\'ve saved it', 'میں نے محفوظ کر لی')}</button>
              </div>
            ) : (
              <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
                <input className={inputCls} placeholder={tx('Name, e.g. website', 'نام، جیسے ویب سائٹ')} value={label} onChange={(e) => setLabel(e.target.value)} />
                <input className={inputCls} placeholder={tx('Webhook link (optional) https://…', 'ویب ہک لنک (اختیاری) https://…')} value={hook} onChange={(e) => setHook(e.target.value)} />
                <button className={btnMain} onClick={() => act(async () => { setFresh(await create(b.id, { label: label || undefined, webhookUrl: hook || undefined })); setLabel(''); setHook(''); })}>{tx('New key', 'نئی کی')}</button>
              </div>
            )}
          </section>

          {c.recentOrders.length > 0 && (
            <section>
              <h3 className="font-bold">{tx('Orders from the website', 'ویب سائٹ سے آئے آرڈرز')}</h3>
              <ul className="mt-2 text-[15px]">
                {c.recentOrders.map((o) => (
                  <li key={o.id} className="flex flex-wrap justify-between gap-2 border-b border-line py-1.5">
                    <span>{o.order_number} {o.external_ref && <span className="text-black/50">({o.external_ref})</span>}</span>
                    <span>{rupees(o.total_amount)} · {o.status}{o.webhook_status && <span className="text-black/50"> {tx('· webhook', '· ویب ہک')} {o.webhook_status}</span>}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
      {err && <p className="mt-3 rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      <div className="mt-5 flex justify-end"><button className={btn} onClick={onClose}>{tx('Close', 'بند کریں')}</button></div>
    </Modal>
  );
}
