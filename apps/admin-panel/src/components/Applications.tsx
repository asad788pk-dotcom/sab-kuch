'use client';
import { useCallback, useEffect, useState } from 'react';
import { DEMO, getSession } from '@/lib/api';
import { adminApi, type Applications as Apps, type RiderApplication, type StoreApplication } from '@/lib/admin';
import { getSocket } from '@/lib/socket';
import { Panel, Pill } from './ui';
import { BankBox, SignupBadge } from './BankBox';
import { tx } from '@/lib/lang';

const API = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/v1').replace(/\/v1\/?$/, '');
const fileUrl = (u: string) => (u.startsWith('/') ? API + u : u);
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-PK', { dateStyle: 'medium', timeStyle: 'short' }) : '—');

/**
 * New riders and pharmacies who signed up from the apps: check their documents, approve or reject (with a reason
 * the applicant sees). Admin can also add a rider or a pharmacy directly.
 */
export function Applications({ onCount }: { onCount?: (n: number) => void }) {
  const [status, setStatus] = useState<'pending' | 'approved' | 'rejected'>('pending');
  const [apps, setApps] = useState<Apps | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [adding, setAdding] = useState<'rider' | 'store' | null>(null);

  const load = useCallback(async () => {
    try {
      const a = await adminApi.applications(status);
      setApps(a);
      if (status === 'pending') onCount?.(a.riders.length + a.stores.length);
      setErr(null);
    } catch (e) { setErr((e as Error).message); }
  }, [status, onCount]);

  useEffect(() => {
    load();
    const t = setInterval(load, 20000);
    const s = getSession();
    const sock = !DEMO && s ? getSocket(s.accessToken) : null;
    sock?.on('admin.application', load);
    return () => { clearInterval(t); sock?.off('admin.application', load); };
  }, [load]);

  async function decide(kind: 'rider' | 'store', id: string, name: string, approve: boolean) {
    let note: string | undefined;
    if (!approve) {
      note = window.prompt(tx(`${name}: write the reason for rejecting (the applicant will see it)`, `${name}: انکار کی وجہ لکھیں (درخواست دینے والے کو نظر آئے گی)`)) ?? undefined;
      if (!note?.trim()) return;
    }
    try {
      await adminApi.decide(kind, id, approve, note);
      setMsg(tx(`${name}: ${approve ? 'approved' : 'rejected'}.`, `${name}: ${approve ? 'منظور' : 'انکار'} ہو گیا۔`));
      await load();
    } catch (e) { setErr((e as Error).message); }
  }

  const n = apps ? apps.riders.length + apps.stores.length : 0;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-3xl font-extrabold tracking-tight">{tx('New applications', 'نئی درخواستیں')}{status === 'pending' && apps ? `: ${n}` : ''}</h1>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setAdding(adding === 'rider' ? null : 'rider')} className="h-10 rounded-xl bg-plum px-3 text-sm font-semibold text-white">{tx('+ Add a rider yourself', '+ رائیڈر خود شامل کریں')}</button>
          <button onClick={() => setAdding(adding === 'store' ? null : 'store')} className="h-10 rounded-xl bg-plum px-3 text-sm font-semibold text-white">{tx('+ Add a pharmacy yourself', '+ فارمیسی خود شامل کریں')}</button>
        </div>
      </div>
      <p className="max-w-[75ch] text-black/60">{tx('Riders and pharmacies fill in the form from their app/panel. Check the documents, then approve. Without approval, riders get no orders and pharmacies get no prescriptions.', 'رائیڈرز اور فارمیسیاں اپنی ایپ/پینل سے فارم بھرتے ہیں۔ دستاویزات دیکھ کر منظور کریں۔ منظوری کے بغیر رائیڈر کو آرڈر اور فارمیسی کو نسخے نہیں ملتے۔')}</p>
      <div className="flex gap-2">
        {(['pending', 'approved', 'rejected'] as const).map((s) => (
          <button key={s} onClick={() => setStatus(s)} className={`h-10 rounded-xl px-4 text-sm font-semibold ${status === s ? 'bg-brand text-white' : 'border border-line bg-white'}`}>
            {s === 'pending' ? tx('Pending', 'انتظار میں') : s === 'approved' ? tx('Approved', 'منظور') : tx('Rejected', 'انکار')}
          </button>
        ))}
      </div>
      {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      {msg && <p className="rounded-xl bg-okbg p-3 text-ok">{msg}</p>}
      {adding && <AddForm kind={adding} done={(m) => { setAdding(null); setMsg(m); load(); }} />}
      {!apps ? <p className="text-black/50">{tx('Loading…', 'لوڈ ہو رہا ہے…')}</p> : (
        <div className="grid gap-4 xl:grid-cols-2">
          <Panel title={tx(`Pharmacies (${apps.stores.length})`, `فارمیسیاں (${apps.stores.length})`)}>
            {!apps.stores.length && <p className="text-black/50">{tx('None.', 'کوئی نہیں۔')}</p>}
            <div className="space-y-3">{apps.stores.map((s) => <StoreCard key={s.id} s={s} decide={decide} />)}</div>
          </Panel>
          <Panel title={tx(`Riders (${apps.riders.length})`, `رائیڈرز (${apps.riders.length})`)}>
            {!apps.riders.length && <p className="text-black/50">{tx('None.', 'کوئی نہیں۔')}</p>}
            <div className="space-y-3">{apps.riders.map((r) => <RiderCard key={r.id} r={r} decide={decide} />)}</div>
          </Panel>
        </div>
      )}
    </div>
  );
}

type Decide = (kind: 'rider' | 'store', id: string, name: string, approve: boolean) => void;

export function Docs({ urls }: { urls: string[] }) {
  if (!urls.length) return <span className="text-sm text-black/45">{tx('No documents uploaded', 'کوئی دستاویز نہیں لگائی')}</span>;
  return <span className="flex flex-wrap gap-2">{urls.map((u, i) => <a key={i} href={fileUrl(u)} target="_blank" rel="noreferrer" className="rounded-lg border border-line px-2 py-1 text-sm underline">{tx('Document', 'دستاویز')} {i + 1}</a>)}</span>;
}

function Actions({ kind, id, name, status, decide }: { kind: 'rider' | 'store'; id: string; name: string; status: string; decide: Decide }) {
  return (
    <div className="mt-3 flex gap-2">
      {status !== 'approved' && <button onClick={() => decide(kind, id, name, true)} className="h-10 rounded-xl bg-ok px-4 text-sm font-semibold text-white">{tx('Approve', 'منظور کریں')}</button>}
      {status !== 'rejected' && <button onClick={() => decide(kind, id, name, false)} className="h-10 rounded-xl border border-line px-4 text-sm font-semibold">{tx('Rejected', 'انکار')}</button>}
    </div>
  );
}

function StoreCard({ s, decide }: { s: StoreApplication; decide: Decide }) {
  return (
    <div className="rounded-xl border border-line p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-lg font-bold">{s.store_name}</div>
        <Pill tone={s.kyc_status === 'approved' ? 'ok' : s.kyc_status === 'rejected' ? 'bad' : 'warn'}>{s.kyc_status}</Pill>
      </div>
      <div className="text-black/60">{s.address} · <a className="underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${s.lat},${s.lng}`}>{tx('map', 'نقشہ')}</a></div>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[15px]">
        <dt className="text-black/50">{tx('Owner', 'مالک')}</dt><dd>{s.owner_name}{s.owner_father_name ? tx(`(father: ${s.owner_father_name})`, `(والد: ${s.owner_father_name})`) : ''} · {s.owner_phone} {tx('· CNIC', '· شناختی کارڈ')} {s.owner_cnic ?? '—'}{s.owner_cnic_expiry ? tx(`(expiry ${s.owner_cnic_expiry.slice(0, 10)})`, `(میعاد ${s.owner_cnic_expiry.slice(0, 10)})`) : ''}</dd>
        <dt className="text-black/50">{tx('Numbers', 'نمبرز')}</dt><dd>{[s.owner_alt_phone && tx(`Other ${s.owner_alt_phone}`, `دوسرا ${s.owner_alt_phone}`), s.whatsapp_phone && tx(`WhatsApp ${s.whatsapp_phone}`, `واٹس ایپ ${s.whatsapp_phone}`), s.store_phone && tx(`Shop ${s.store_phone}`, `دکان ${s.store_phone}`)].filter(Boolean).join(' · ') || '—'}</dd>
        {(s.ntn_no || s.timings_text) && <><dt className="text-black/50">{tx('NTN / timings', 'NTN / اوقات')}</dt><dd>{s.ntn_no ?? '—'} · {s.timings_text ?? '—'}</dd></>}
        <dt className="text-black/50">{tx('Bank', 'بینک')}</dt><dd><BankBox kind="store" id={s.id} bank={s.bank} /></dd>
        <dt className="text-black/50">{tx('Signed up via', 'کیسے آیا')}</dt><dd><SignupBadge source={s.signup_source} verified={s.owner_phone_verified} /></dd>
        <dt className="text-black/50">{tx('License', 'لائسنس')}</dt><dd>{s.license_or_reg_no ?? '—'} {s.license_expiry ? tx(`(expiry ${s.license_expiry.slice(0, 10)})`, `(میعاد ${s.license_expiry.slice(0, 10)})`) : ''}</dd>
        <dt className="text-black/50">{tx('Pharmacist', 'فارماسسٹ')}</dt><dd>{(s.pharmacists ?? []).map((p) => `${p.name ?? ''} ${p.phone} · ${p.reg_no}`).join(', ') || '—'}</dd>
        <dt className="text-black/50">{tx('Details', 'تفصیل')}</dt><dd>{s.is_24_hours ? tx('24 hours', '24 گھنٹے') : tx('Daytime', 'دن کا وقت')} · {s.has_own_riders ? tx('own riders', 'اپنے رائیڈرز') : tx('SAB KUCH riders', 'SAB KUCH رائیڈرز')}</dd>
        <dt className="text-black/50">{tx('Applied', 'درخواست')}</dt><dd>{when(s.applied_at)}</dd>
        {s.kyc_note && <><dt className="text-black/50">{tx('Reason', 'وجہ')}</dt><dd>{s.kyc_note}</dd></>}
      </dl>
      <div className="mt-2"><Docs urls={s.doc_urls} /></div>
      <Actions kind="store" id={s.id} name={s.store_name} status={s.kyc_status} decide={decide} />
    </div>
  );
}

function RiderCard({ r, decide }: { r: RiderApplication; decide: Decide }) {
  return (
    <div className="rounded-xl border border-line p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-lg font-bold">{r.full_name ?? '—'}</div>
        <Pill tone={r.kyc_status === 'approved' ? 'ok' : r.kyc_status === 'rejected' ? 'bad' : 'warn'}>{r.kyc_status}</Pill>
      </div>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[15px]">
        <dt className="text-black/50">{tx('Mobile', 'موبائل')}</dt><dd>{r.phone}</dd>
        {r.father_name && <><dt className="text-black/50">{tx('Father', 'والد')}</dt><dd>{r.father_name}</dd></>}
        <dt className="text-black/50">{tx('CNIC', 'شناختی کارڈ')}</dt><dd>{r.cnic ?? '—'}{r.cnic_expiry ? tx(`(expiry ${r.cnic_expiry.slice(0, 10)})`, `(میعاد ${r.cnic_expiry.slice(0, 10)})`) : ''}</dd>
        {r.whatsapp_phone && <><dt className="text-black/50">{tx('WhatsApp', 'واٹس ایپ')}</dt><dd>{r.whatsapp_phone}</dd></>}
        <dt className="text-black/50">{tx('Bank', 'بینک')}</dt><dd><BankBox kind="rider" id={r.id} bank={r.bank} /></dd>
        <dt className="text-black/50">{tx('Signed up via', 'کیسے آیا')}</dt><dd><SignupBadge source={r.signup_source} verified={r.is_phone_verified} /></dd>
        <dt className="text-black/50">{tx('Vehicle', 'سواری')}</dt><dd>{r.vehicle_type} · {r.vehicle_reg_no ?? '—'} {tx('· license', '· لائسنس')} {r.driving_license_no ?? '—'}</dd>
        <dt className="text-black/50">{tx('Emergency', 'ایمرجنسی')}</dt><dd>{r.emergency_phone ?? '—'}</dd>
        <dt className="text-black/50">{tx('Applied', 'درخواست')}</dt><dd>{when(r.applied_at)}</dd>
        {r.kyc_note && <><dt className="text-black/50">{tx('Reason', 'وجہ')}</dt><dd>{r.kyc_note}</dd></>}
      </dl>
      <div className="mt-2"><Docs urls={r.doc_urls} /></div>
      <Actions kind="rider" id={r.id} name={r.full_name ?? r.phone} status={r.kyc_status} decide={decide} />
    </div>
  );
}

export const AREAS: [string, number, number][] = [
  ['Gulgasht Colony', 30.2170, 71.4830], ['Bosan Road', 30.2280, 71.4890], ['Shah Rukn-e-Alam Colony', 30.2050, 71.4950],
  ['Nishtar Road', 30.2040, 71.4470], ['Ghanta Ghar', 30.1975, 71.4690], ['Cantt', 30.1830, 71.4400], ['Mumtazabad', 30.1680, 71.4930],
  ['New Multan', 30.2140, 71.4560], ['Model Town', 30.2240, 71.4700], ['BZU / Zakariya Town', 30.2600, 71.5110],
];

type Kind = 'customer' | 'rider' | 'store';
type Fields = Record<string, string | boolean>;
const START: Record<Kind, Fields> = {
  customer: { phone: '', fullName: '', email: '', gender: '', altPhone: '', addressLine: '', landmark: '', lat: '', lng: '' },
  rider: { phone: '', fullName: '', cnic: '', vehicleType: 'motorbike', vehicleRegNo: '', drivingLicenseNo: '', emergencyPhone: '' },
  store: { ownerPhone: '', ownerName: '', ownerCnic: '', storeName: '', licenseNo: '', address: '', lat: '', lng: '', pharmacistRegNo: '',
    ownerIsPharmacist: true, pharmacistName: '', pharmacistPhone: '', is24Hours: false },
};

/** Map location: pick a Multan area, type lat/lng, or use this device's GPS (when the admin is at the shop / house). */
export function LocationPicker({ lat, lng, set }: { lat: string; lng: string; set: (lat: string, lng: string) => void }) {
  const [gpsMsg, setGpsMsg] = useState<string | null>(null);
  function gps() {
    if (!navigator.geolocation) { setGpsMsg(tx('This computer has no GPS.', 'اس کمپیوٹر پر GPS نہیں۔')); return; }
    setGpsMsg(tx('Finding location…', 'جگہ ڈھونڈ رہے ہیں…'));
    navigator.geolocation.getCurrentPosition(
      (p) => { set(p.coords.latitude.toFixed(6), p.coords.longitude.toFixed(6)); setGpsMsg(tx('Location set from GPS.', 'GPS سے جگہ لگ گئی۔')); },
      () => setGpsMsg(tx('GPS permission not given. Choose an area or type lat/lng.', 'GPS کی اجازت نہیں ملی۔ علاقہ چنیں یا lat/lng لکھیں۔')), { enableHighAccuracy: true, timeout: 15000 });
  }
  return (
    <div className="rounded-xl border border-line p-3 md:col-span-2">
      <div className="text-sm font-semibold">{tx('Location on map *', 'نقشے پر جگہ *')}</div>
      <div className="mt-2 grid gap-2 md:grid-cols-[1fr_140px_140px_auto]">
        <select aria-label={tx('Area', 'علاقہ')} value="" onChange={(e) => { const a = AREAS[Number(e.target.value)]; if (a) set(String(a[1]), String(a[2])); }}
          className="h-10 rounded-xl border border-line px-2">
          <option value="">{tx('Choose area…', 'علاقہ چنیں…')}</option>
          {AREAS.map((a, i) => <option key={a[0]} value={i}>{a[0]}</option>)}
        </select>
        <input aria-label={tx('Latitude', 'عرض بلد')} value={lat} onChange={(e) => set(e.target.value, lng)} placeholder="30.2170" className="h-10 rounded-xl border border-line px-3" />
        <input aria-label={tx('Longitude', 'طول بلد')} value={lng} onChange={(e) => set(lat, e.target.value)} placeholder="71.4830" className="h-10 rounded-xl border border-line px-3" />
        <button type="button" onClick={gps} className="h-10 rounded-xl border border-line px-3 text-sm font-semibold">📍 GPS</button>
      </div>
      {lat && lng && <a className="mt-2 inline-block text-sm underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${lat},${lng}`}>{tx('View on map', 'نقشے پر دیکھیں')}</a>}
      {gpsMsg && <span className="ml-3 text-sm text-black/60">{gpsMsg}</span>}
    </div>
  );
}

/**
 * Admin registers a customer, a rider or a pharmacy directly (approved at once), optionally with documents.
 * `done` gets a message and the new person's user id so the caller can open their record.
 */
export function AddForm({ kind, done }: { kind: Kind; done: (msg: string, userId?: string) => void }) {
  const [f, setF] = useState<Fields>(START[kind]);
  const [files, setFiles] = useState<File[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setF(START[kind]); setFiles([]); setErr(null); }, [kind]);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value }));
  const input = (k: string, label: string, ph = '') => (
    <label className="block text-sm font-semibold">{label}
      <input aria-label={label} value={String(f[k] ?? '')} onChange={set(k)} placeholder={ph} className="mt-1 h-10 w-full rounded-xl border border-line px-3 font-normal" />
    </label>
  );
  const loc = <LocationPicker lat={String(f.lat)} lng={String(f.lng)} set={(lat, lng) => setF((x) => ({ ...x, lat, lng }))} />;
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setErr(null);
    try {
      const body: Record<string, unknown> = Object.fromEntries(Object.entries(f).filter(([, v]) => v !== ''));
      let userId: string | undefined; let msg: string;
      if (kind === 'customer') {
        const { addressLine, landmark, lat, lng, ...rest } = body;
        if (addressLine && !(lat && lng)) throw new Error(tx('Also choose the location on the map with the address.', 'پتے کے ساتھ نقشے پر جگہ بھی چنیں۔'));
        const r = await adminApi.addCustomer({ ...rest, ...(addressLine ? { address: { addressLine, landmark, lat: Number(lat), lng: Number(lng) } } : {}) });
        userId = r.userId;
        msg = tx(`Customer ${f.fullName} registered. They can log in to the customer app with their number.`, `کسٹمر ${f.fullName} رجسٹر ہو گیا۔ وہ اپنے نمبر سے کسٹمر ایپ میں لاگ ان کر سکتا ہے۔`);
      } else if (kind === 'rider') {
        const r = await adminApi.addRider(body);
        userId = r.userId;
        if (files.length) await adminApi.uploadDocs('riders', r.riderId, files);
        msg = tx(`Rider ${f.fullName} added and approved` + (files.length ? `, ${files.length} documents uploaded` : '') + '. They can log in to the rider app with their number.', `رائیڈر ${f.fullName} شامل اور منظور ہو گیا` + (files.length ? `، ${files.length} دستاویزات لگ گئیں` : '') + '۔ وہ اپنے نمبر سے رائیڈر ایپ میں لاگ ان کر سکتا ہے۔');
      } else {
        if (!f.lat || !f.lng) throw new Error(tx('Choose the pharmacy\'s location on the map.', 'نقشے پر فارمیسی کی جگہ چنیں۔'));
        const r = await adminApi.addStore({ ...body, lat: Number(f.lat), lng: Number(f.lng) });
        userId = r.ownerUserId;
        if (files.length) await adminApi.uploadDocs('stores', r.storeId, files);
        msg = tx(`${f.storeName} added and approved` + (files.length ? `, ${files.length} documents uploaded` : '') + '. The owner can log in to the pharmacy panel with their number.', `${f.storeName} شامل اور منظور ہو گئی` + (files.length ? `، ${files.length} دستاویزات لگ گئیں` : '') + '۔ مالک اپنے نمبر سے فارمیسی پینل میں لاگ ان کر سکتا ہے۔');
      }
      done(msg, userId);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  const title = kind === 'customer' ? tx('New customer', 'نیا کسٹمر') : kind === 'rider' ? tx('New rider (approved at once)', 'نیا رائیڈر (فوراً منظور)') : tx('New pharmacy (approved at once)', 'نئی فارمیسی (فوراً منظور)');
  return (
    <Panel title={title}>
      <form onSubmit={save} className="grid gap-3 md:grid-cols-2">
        {kind === 'customer' ? <>
          {input('phone', tx('Mobile *', 'موبائل *'), '03xx xxxxxxx')}{input('fullName', tx('Full name *', 'پورا نام *'))}
          {input('email', tx('Email', 'ای میل'))}
          <label className="block text-sm font-semibold">{tx('Gender', 'جنس')}
            <select aria-label={tx('Gender', 'جنس')} value={String(f.gender)} onChange={set('gender')} className="mt-1 h-10 w-full rounded-xl border border-line px-2 font-normal">
              <option value="">—</option><option value="male">{tx('Male', 'مرد')}</option><option value="female">{tx('Female', 'عورت')}</option><option value="other">{tx('Other', 'دیگر')}</option>
            </select>
          </label>
          {input('altPhone', tx('Second number', 'دوسرا نمبر'))}
          {input('addressLine', tx('House no., street, area', 'گھر نمبر، گلی، محلہ'), tx('House 12, Street 4, Gulgasht', 'مکان 12، گلی 4، گلگشت'))}{input('landmark', tx('Landmark', 'نشانی'), tx('Next to the mosque', 'مسجد کے ساتھ'))}
          {loc}
        </> : kind === 'rider' ? <>
          {input('phone', tx('Mobile *', 'موبائل *'), '03xx xxxxxxx')}{input('fullName', tx('Full name *', 'پورا نام *'))}{input('cnic', tx('CNIC *', 'شناختی کارڈ *'), '36302-1234567-1')}
          <label className="block text-sm font-semibold">{tx('Vehicle', 'سواری')}
            <select aria-label={tx('Vehicle', 'سواری')} value={String(f.vehicleType)} onChange={set('vehicleType')} className="mt-1 h-10 w-full rounded-xl border border-line px-2 font-normal">
              <option value="motorbike">{tx('Motorbike', 'موٹر سائیکل')}</option><option value="bicycle">{tx('Bicycle', 'سائیکل')}</option><option value="car">{tx('Car', 'گاڑی')}</option>
            </select>
          </label>
          {input('vehicleRegNo', tx('Bike number', 'بائیک نمبر'))}{input('drivingLicenseNo', tx('License number', 'لائسنس نمبر'))}{input('emergencyPhone', tx('Emergency number', 'ایمرجنسی نمبر'))}
        </> : <>
          {input('storeName', tx('Pharmacy name *', 'فارمیسی کا نام *'))}{input('licenseNo', tx('Drug Sale License *', 'ڈرگ سیل لائسنس *'))}
          {input('ownerPhone', tx('Owner\'s mobile *', 'مالک کا موبائل *'), '03xx xxxxxxx')}{input('ownerName', tx('Owner\'s name *', 'مالک کا نام *'))}{input('ownerCnic', tx('Owner\'s CNIC *', 'مالک کا شناختی کارڈ *'))}
          {input('address', tx('Shop address *', 'دکان کا پتہ *'))}
          {loc}
          {input('pharmacistRegNo', tx('Pharmacist registration *', 'فارماسسٹ رجسٹریشن *'), 'PPC-12345')}
          <div className="flex flex-col justify-end gap-2">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!f.ownerIsPharmacist} onChange={set('ownerIsPharmacist')} /> {tx('The owner is the pharmacist', 'مالک خود فارماسسٹ ہے')}</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!f.is24Hours} onChange={set('is24Hours')} /> {tx('24 hours', '24 گھنٹے')}</label>
          </div>
          {!f.ownerIsPharmacist && <>{input('pharmacistName', tx('Pharmacist\'s name', 'فارماسسٹ کا نام'))}{input('pharmacistPhone', tx('Pharmacist\'s mobile *', 'فارماسسٹ کا موبائل *'))}</>}
        </>}
        {kind !== 'customer' && (
          <label className="block text-sm font-semibold md:col-span-2">{tx('Documents (CNIC, license, photo — up to 4)', 'دستاویزات (شناختی کارڈ، لائسنس، تصویر — 4 تک)')}
            <input aria-label={tx('Documents', 'دستاویزات')} type="file" multiple accept="image/*,application/pdf" onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 4))}
              className="mt-1 block w-full text-sm font-normal" />
          </label>
        )}
        {err && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700 md:col-span-2">{err}</p>}
        <button disabled={busy} className="h-11 rounded-xl bg-brand font-bold text-white disabled:opacity-50 md:col-span-2">{busy ? tx('Saving…', 'محفوظ ہو رہا ہے…') : tx('Save', 'محفوظ کریں')}</button>
      </form>
    </Panel>
  );
}
