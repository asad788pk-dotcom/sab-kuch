'use client';
import { useEffect, useState } from 'react';
import { ICONS, KIND_LABEL, platformApi, type CategoryInput, type CategoryRow, type TypeInput, type TypeRow } from '@/lib/platform';
import { btn, btnMain, Field, inputCls, Modal, Panel, Pill, Toggle } from './ui';
import { isUrdu, tx } from '@/lib/lang';

const num = (v: string | number | null | undefined) => Number(v ?? 0);
const commissionText = (t: TypeRow) =>
  t.commission_type === 'fixed' ? tx(`Rs ${num(t.commission_fixed)} per job/order`, `ہر کام/آرڈر پر Rs ${num(t.commission_fixed)}`) : `${num(t.city_commission_rate ?? t.default_commission_rate)}%`;

const EMPTY: TypeInput = {
  name: '', nameUr: '', kind: 'service', tagline: '', taglineUr: '', description: '', icon: 'store', color: '#6B4E9B', keywords: '', providerLabel: '',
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
  const [testServer, setTestServer] = useState(false);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => { platformApi.isTestServer().then(setTestServer); }, []);
  const load = () => platformApi.types(city).then(setRows).catch((e) => setErr((e as Error).message));
  useEffect(() => { load(); }, [city]); // eslint-disable-line react-hooks/exhaustive-deps

  async function run(id: number, f: () => Promise<unknown>) {
    setErr(null); setBusy(id);
    try { await f(); await load(); } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  }

  const openEdit = (t: TypeRow) => setForm({
    edit: t,
    v: {
      ...EMPTY, name: t.name, nameUr: t.name_ur ?? '', kind: t.kind === 'service' ? 'service' : 'shop', tagline: t.tagline ?? '', taglineUr: t.tagline_ur ?? '', description: t.description ?? '',
      icon: t.icon, color: t.color ?? '#6B4E9B', keywords: t.keywords ?? '', providerLabel: t.provider_label ?? '', commissionType: t.commission_type,
      commissionRate: num(t.city_commission_rate ?? t.default_commission_rate), commissionFixed: num(t.commission_fixed), visitFee: num(t.visit_fee),
      minOrderAmount: num(t.min_order_amount), searchRadiusM: t.search_radius_m ?? 10000, cityId: city, activeInCity: !!t.city_active,
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold tracking-tight">{tx('Business types and commission', 'کاروبار کی قسمیں اور کمیشن')}</h1>
          <p className="mt-1 max-w-[75ch] text-black/60">
            {tx('Every type (shop or service) is created here. Once on, Multan customers see it in the app and businesses can register under it. Every change is written to the audit log.', 'ہر قسم (دکان یا سروس) یہاں سے بنتی ہے۔ آن کرتے ہی ملتان کے کسٹمرز کو ایپ میں نظر آتی ہے اور لوگ اس میں رجسٹر ہو سکتے ہیں۔ ہر تبدیلی آڈٹ لاگ میں لکھی جاتی ہے۔')}
          </p>
        </div>
        <button className={btnMain} onClick={() => { setErr(null); setForm({ edit: null, v: { ...EMPTY, cityId: city } }); }}>{tx('+ New type', '+ نئی قسم بنائیں')}</button>
      </div>
      {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      {note && <p className="rounded-xl bg-green-50 p-3 text-green-800">{note} · {tx('Password / code as for other test numbers. The partner panel page /test/ opens them.', 'پاس ورڈ / کوڈ باقی ٹیسٹ نمبروں والا۔ پارٹنر پینل کا صفحہ /test/ انہیں کھولتا ہے۔')}</p>}
      {!rows && !err && <p className="text-black/50">{tx('Loading…', 'لوڈ ہو رہا ہے…')}</p>}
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
                  {t.city_active ? <Pill tone="ok">{tx('Open', 'کھلا ہے')}</Pill> : <Pill>{tx('Closed', 'بند')}</Pill>}
                  <Pill tone="brand">{KIND_LABEL[t.kind]}</Pill>
                </div>
              </div>
              <Toggle on={!!t.city_active} disabled={busy === t.id} label={tx(`${t.name} on/off`, `${t.name} آن/آف`)} onChange={() => setConfirm(t)} />
            </div>
            {t.tagline && <p className="mt-3 text-[15px] text-black/70">{isUrdu() && t.tagline_ur ? t.tagline_ur : t.tagline}</p>}
            <dl className="mt-3 space-y-1 text-[15px]">
              <div className="flex justify-between"><dt className="text-black/55">{tx('Commission', 'کمیشن')}</dt><dd className="font-semibold">{commissionText(t)}</dd></div>
              {t.kind === 'service' && <div className="flex justify-between"><dt className="text-black/55">{tx('Visit fee', 'وزٹ فیس')}</dt><dd>{tx('Rs', 'روپے')} {num(t.visit_fee)}</dd></div>}
              <div className="flex justify-between"><dt className="text-black/55">{tx('Search radius', 'تلاش کا دائرہ')}</dt><dd>{((t.search_radius_m ?? 3000) / 1000).toFixed(1)} {tx('km', 'کلومیٹر')}</dd></div>
              <div className="flex justify-between"><dt className="text-black/55">{tx('Business', 'کاروبار')}</dt><dd>{t.businesses}{t.pending > 0 && <span className="text-warn"> · {t.pending} {tx('new', 'نئے')}</span>}</dd></div>
            </dl>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {t.categories.filter((c) => c.is_active).map((c) => <span key={c.id} className="rounded-full bg-black/5 px-2.5 py-0.5 text-[13px]">{c.name}{c.children?.length ? ` (${c.children.length})` : ''}</span>)}
              {t.categories.length === 0 && t.kind !== 'rx' && <span className="text-sm text-black/45">{tx('No sub-types yet', 'ابھی کوئی خاص قسم نہیں')}</span>}
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              <button className={btn} disabled={busy === t.id} onClick={() => openEdit(t)}>{tx('Edit', 'بدلیں')}</button>
              {t.kind !== 'rx' && <button className={btn} disabled={busy === t.id} onClick={() => setCatFor(t)}>{tx('Categories (', 'قسمیں (')}{t.categories.length})</button>}
              {testServer && (
                <button className={btn} disabled={busy === t.id} title={tx('Test server only', 'صرف ٹیسٹ سرور پر')}
                  onClick={() => { setNote(null); void run(t.id, async () => setNote((await platformApi.testAccounts(t.id)).message)); }}>
                  {tx('5 test accounts', '5 ٹیسٹ اکاؤنٹ')}
                </button>
              )}
            </div>
          </Panel>
        ))}
      </div>

      {confirm && (
        <Modal title={tx(`${confirm.city_active ? 'Turn off' : 'Turn on'} ${confirm.name}?`, `${confirm.name} ${confirm.city_active ? 'بند' : 'شروع'} کریں؟`)}>
          <p className="text-black/65">
            {confirm.city_active
              ? tx(`Multan customers will stop seeing ${confirm.name}. Running orders and bookings will be completed.`, `ملتان کے کسٹمرز کو ${confirm.name} نظر آنا بند ہو جائے گا۔ چل رہے آرڈرز اور بکنگز پوری ہوں گی۔`)
              : tx(`All Multan customers will see ${confirm.name} right away. First make sure businesses are registered and ready.`, `ملتان کے سب کسٹمرز کو ${confirm.name} فوراً نظر آنے لگے گا۔ پہلے یقین کر لیں کہ کاروبار رجسٹر اور تیار ہیں۔`)}
          </p>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button onClick={() => setConfirm(null)} className={btn}>{tx('Back', 'واپس')}</button>
            <button onClick={() => { const t = confirm; setConfirm(null); void run(t.id, () => platformApi.cityType(city, t.id, { isActive: !t.city_active })); }}
              className={`h-11 rounded-xl px-4 font-bold text-white ${confirm.city_active ? 'bg-red-600' : 'bg-ok'}`}>
              {confirm.city_active ? tx('Yes, turn off', 'ہاں، بند کریں') : tx('Yes, turn on', 'ہاں، شروع کریں')}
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
    if (v.name.trim().length < 2) { setErr(tx('Enter the business type name', 'کاروبار کی قسم کا نام لکھیں')); return; }
    if (v.commissionType === 'percent' && !(v.commissionRate >= 0 && v.commissionRate <= 50)) { setErr(tx('Commission must be 0 to 50 percent', 'کمیشن 0 سے 50 فیصد تک')); return; }
    setSaving(true);
    try {
      if (!edit) {
        const categories: CategoryInput[] = cats.split(/[,\n]/).map((x) => x.trim()).filter((x) => x.length >= 2).map((name) => ({ name }));
        await platformApi.createType({ ...v, cityId: city, categories });
      } else {
        await platformApi.editType(edit.id, {
          name: v.name, nameUr: v.nameUr, tagline: v.tagline, taglineUr: v.taglineUr, description: v.description, icon: v.icon, color: v.color, keywords: v.keywords,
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
    <Modal title={edit ? tx(`Edit ${edit.name}`, `${edit.name} بدلیں`) : tx('New business type', 'نئی کاروبار کی قسم')} wide>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={tx('Name (English)', 'نام (انگریزی)')} hint={tx('e.g. Plumber, Tailor, Bakery', 'جیسے پلمبر، درزی، بیکری')}><input className={inputCls} value={v.name} onChange={(e) => set('name', e.target.value)} /></Field>
        <Field label={tx('Name (Urdu)', 'نام (اردو)')} hint={tx('Shown alongside in the app', 'ایپ میں ساتھ لکھا آتا ہے')}><input dir="rtl" className={inputCls} value={v.nameUr} onChange={(e) => set('nameUr', e.target.value)} /></Field>
        {!edit && (
          <Field label={tx('What kind of business?', 'کس طرح کا کاروبار؟')} hint={tx('Shop = the customer orders goods. Service = someone comes home to do a job (booking with time and address).', 'دکان = کسٹمر سامان منگواتا ہے۔ سروس = کوئی گھر آ کر کام کرتا ہے (وقت اور پتے کے ساتھ بکنگ)۔')}>
            <select className={inputCls} value={v.kind} onChange={(e) => set('kind', e.target.value as 'shop' | 'service')}>
              <option value="service">{tx('Service (plumber, electrician, painter …)', 'سروس (پلمبر، الیکٹریشن، پینٹر …)')}</option>
              <option value="shop">{tx('Shop / wholesale (delivery of goods)', 'دکان / ہول سیل (سامان کی ڈیلیوری)')}</option>
            </select>
          </Field>
        )}
        <Field label={tx('What the provider is called', 'فراہم کنندہ کو کیا کہتے ہیں')} hint={tx('e.g. Technician, Shop, Tailor', 'جیسے مستری، دکان، درزی')}><input className={inputCls} value={v.providerLabel} onChange={(e) => set('providerLabel', e.target.value)} /></Field>
        <Field label={tx('Short line (in the app)', 'چھوٹی لائن (ایپ میں)')} className="sm:col-span-2"><input className={inputCls} value={v.tagline} onChange={(e) => set('tagline', e.target.value)} placeholder={tx('e.g. Experienced technicians at your home within hours', 'جیسے: تجربہ کار مستری، گھنٹوں میں گھر پر')} /></Field>
        <Field label={tx('Short line in Urdu', 'چھوٹی لائن اردو میں')} hint={tx('Shown when the app is in Urdu', 'جب ایپ اردو میں ہو تو یہ دکھے گی')} className="sm:col-span-2"><input className={inputCls} dir="rtl" value={v.taglineUr} onChange={(e) => set('taglineUr', e.target.value)} /></Field>
        <Field label={tx('Search words', 'تلاش کے الفاظ')} hint={tx('What customers type to search, e.g. tap water leak tank', 'کسٹمر جو لکھ کر ڈھونڈتے ہیں، جیسے: نلکا پانی لیک ٹینکی')} className="sm:col-span-2">
          <input className={inputCls} value={v.keywords} onChange={(e) => set('keywords', e.target.value)} />
        </Field>
        <Field label={tx('Icon', 'نشان (آئیکن)')}>
          <select className={inputCls} value={v.icon} onChange={(e) => set('icon', e.target.value)}>{ICONS.map((i) => <option key={i} value={i}>{i}</option>)}</select>
        </Field>
        <Field label={tx('Colour', 'رنگ')}>
          <span className="flex gap-2"><input type="color" className="h-11 w-14 rounded-xl border border-line" value={v.color} onChange={(e) => set('color', e.target.value)} />
            <input className={inputCls} value={v.color} onChange={(e) => set('color', e.target.value)} /></span>
        </Field>
      </div>

      <h3 className="mt-5 text-lg font-bold">{tx('Our commission', 'ہمارا کمیشن')}</h3>
      <div className="mt-2 grid gap-3 sm:grid-cols-3">
        {!rx && (
          <Field label={tx('How', 'کس طرح')}>
            <select className={inputCls} value={v.commissionType} onChange={(e) => set('commissionType', e.target.value as 'percent' | 'fixed')}>
              <option value="percent">{tx('Percent (%)', 'فیصد (%)')}</option><option value="fixed">{tx('Fixed amount per job', 'ہر کام پر مقررہ رقم')}</option>
            </select>
          </Field>
        )}
        {v.commissionType === 'percent'
          ? <Field label={tx('Commission %', 'کمیشن %')} hint={tx('Of each order/job amount', 'ہر آرڈر/کام کی رقم کا')}><input inputMode="decimal" className={inputCls} value={v.commissionRate} onChange={(e) => set('commissionRate', Number(e.target.value))} /></Field>
          : <Field label={tx('Fixed amount (Rs)', 'مقررہ رقم (روپے)')}><input inputMode="numeric" className={inputCls} value={v.commissionFixed} onChange={(e) => set('commissionFixed', Number(e.target.value))} /></Field>}
        {(v.kind === 'service' && !rx) && <Field label={tx('Visit fee (Rs)', 'وزٹ فیس (روپے)')} hint={tx('Shown to the customer in advance', 'کسٹمر کو پہلے سے دکھتی ہے')}><input inputMode="numeric" className={inputCls} value={v.visitFee} onChange={(e) => set('visitFee', Number(e.target.value))} /></Field>}
        {v.kind === 'shop' && <Field label={tx('Minimum order (Rs)', 'کم از کم آرڈر (روپے)')}><input inputMode="numeric" className={inputCls} value={v.minOrderAmount} onChange={(e) => set('minOrderAmount', Number(e.target.value))} /></Field>}
        <Field label={tx('Search radius (metres)', 'تلاش کا دائرہ (میٹر)')} hint={tx('15000 = up to 15 km', '15000 = 15 کلومیٹر تک')}><input inputMode="numeric" className={inputCls} value={v.searchRadiusM} onChange={(e) => set('searchRadiusM', Number(e.target.value))} /></Field>
      </div>
      <p className="mt-2 text-sm text-black/50">{tx('A new commission applies only to new orders and bookings. Set one business\'s own commission from the "Businesses" tab.', 'نیا کمیشن صرف نئے آرڈرز اور بکنگز پر لگتا ہے۔ کسی ایک کاروبار کا الگ کمیشن "کاروبار" ٹیب سے۔')}</p>

      {!edit && (
        <>
          <Field label={tx('Its categories (comma separated)', 'اس کی قسمیں (کوما سے الگ)')} hint={tx('e.g. Gents suit, Ladies suit, Alteration. You can add more later.', 'جیسے: جینٹس سوٹ، لیڈیز سوٹ، الٹریشن۔ بعد میں اور بھی ڈال سکتے ہیں۔')} className="mt-4">
            <textarea className="min-h-20 w-full rounded-xl border border-line p-3" value={cats} onChange={(e) => setCats(e.target.value)} />
          </Field>
          <label className="mt-3 flex items-center gap-2 font-semibold">
            <input type="checkbox" checked={v.activeInCity} onChange={(e) => set('activeInCity', e.target.checked)} className="h-5 w-5" />
            {tx('Show it to Multan customers now', 'ملتان میں ابھی کسٹمرز کو دکھا دیں')}
          </label>
        </>
      )}
      {err && <p className="mt-3 rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button className={btn} onClick={onClose}>{tx('Back', 'واپس')}</button>
        <button className={btnMain} disabled={saving} onClick={save}>{saving ? tx('Saving…', 'محفوظ ہو رہا ہے…') : tx('Save', 'محفوظ کریں')}</button>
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
        {c.visit_fee != null && <span className="ml-2 text-sm text-black/50">{tx('visit Rs', 'وزٹ روپے')} {num(c.visit_fee)}</span>}
      </div>
      <div className="flex items-center gap-2">
        {c.is_active ? <Pill tone="ok">{tx('Visible', 'نظر آتی ہے')}</Pill> : <Pill>{tx('Hidden', 'چھپی ہوئی')}</Pill>}
        <Toggle on={c.is_active} disabled={busy} label={tx(`${c.name} on/off`, `${c.name} آن/آف`)} onChange={(on) => act(() => platformApi.editCategory(c.id, { isActive: on }))} />
      </div>
    </div>
  );

  return (
    <Modal title={tx(`${type.name}: categories`, `${type.name}: قسمیں`)} wide>
      <p className="mb-3 text-sm text-black/60">
        {tx('Each category shows in the app as a box. You can put smaller categories inside one, like "Lipstick" and "Foundation" inside "Makeup": the customer taps the big box first, then the ones inside.', 'ہر قسم ایپ میں ایک ڈبہ بن کر نظر آتی ہے۔ کسی قسم کے اندر چھوٹی قسمیں بھی ڈال سکتے ہیں، جیسے "میک اپ" کے اندر "لپ اسٹک" اور "فاؤنڈیشن": کسٹمر پہلے بڑا ڈبہ دباتا ہے، پھر اندر والے۔')}
      </p>
      <ul className="divide-y divide-line rounded-xl border border-line">
        {type.categories.map((c: CategoryRow) => (
          <li key={c.id} className="px-3 py-1">
            {row(c, false)}
            {(c.children ?? []).map((k) => <div key={k.id}>{row(k, true)}</div>)}
          </li>
        ))}
        {type.categories.length === 0 && <li className="p-3 text-black/50">{tx('No categories yet.', 'ابھی کوئی قسم نہیں۔')}</li>}
      </ul>
      <h3 className="mt-4 font-bold">{tx('New category', 'نئی قسم')}</h3>
      <div className="mt-2 grid gap-2 sm:grid-cols-3">
        <input className={inputCls} placeholder={tx('Name, e.g. Geyser repair', 'نام، جیسے گیزر مرمت')} value={name} onChange={(e) => setName(e.target.value)} />
        <input className={inputCls} dir="rtl" placeholder="اردو نام" value={nameUr} onChange={(e) => setNameUr(e.target.value)} />
        <select className={inputCls} value={parent} onChange={(e) => setParent(e.target.value)} aria-label={tx('Inside', 'کس کے اندر')}>
          <option value="">{tx(`Big box (directly inside ${type.name})`, `بڑا ڈبہ (سیدھا ${type.name} کے اندر)`)}</option>
          {type.categories.map((c) => <option key={c.id} value={c.id}>{tx(`Inside ${c.name}`, `${c.name} کے اندر`)}</option>)}
        </select>
        <select className={inputCls} value={icon} onChange={(e) => setIcon(e.target.value)} aria-label={tx('Icon', 'نشان (آئیکن)')}>
          <option value="">{tx('Icon: same as the business type', 'نشان (آئیکن): وہی جو کاروبار کا')}</option>
          {ICONS.map((i) => <option key={i} value={i}>{i}</option>)}
        </select>
        {type.kind === 'service' && <input className={inputCls} inputMode="numeric" placeholder={tx('Own visit fee (empty = same)', 'الگ وزٹ فیس (خالی = وہی)')} value={fee} onChange={(e) => setFee(e.target.value)} />}
      </div>
      {err && <p className="mt-3 rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <button className={btn} onClick={onClose}>{tx('Close', 'بند کریں')}</button>
        <button className={btnMain} disabled={busy || name.trim().length < 2} onClick={add}>{tx('+ Add category', '+ قسم ڈالیں')}</button>
      </div>
    </Modal>
  );
}
