'use client';
import { useCallback, useEffect, useState } from 'react';
import { DEMO, getSession } from '@/lib/api';
import { adminApi, type Applications as Apps, type RiderApplication, type StoreApplication } from '@/lib/admin';
import { getSocket } from '@/lib/socket';
import { Panel, Pill } from './ui';
import { BankBox, SignupBadge } from './BankBox';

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
      note = window.prompt(`${name}: inkaar ki wajah likhein (applicant ko nazar aayegi)`) ?? undefined;
      if (!note?.trim()) return;
    }
    try {
      await adminApi.decide(kind, id, approve, note);
      setMsg(`${name}: ${approve ? 'manzoor' : 'inkaar'} ho gaya.`);
      await load();
    } catch (e) { setErr((e as Error).message); }
  }

  const n = apps ? apps.riders.length + apps.stores.length : 0;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-3xl font-extrabold tracking-tight">Nayi darkhwastein{status === 'pending' && apps ? `: ${n}` : ''}</h1>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setAdding(adding === 'rider' ? null : 'rider')} className="h-10 rounded-xl bg-plum px-3 text-sm font-semibold text-white">+ Rider khud add karein</button>
          <button onClick={() => setAdding(adding === 'store' ? null : 'store')} className="h-10 rounded-xl bg-plum px-3 text-sm font-semibold text-white">+ Pharmacy khud add karein</button>
        </div>
      </div>
      <p className="max-w-[75ch] text-black/60">Riders aur pharmacies apni app/panel se form bharte hain. Documents dekh kar manzoor karein. Manzoori ke baghair rider ko order aur pharmacy ko nuskhay nahi milte.</p>
      <div className="flex gap-2">
        {(['pending', 'approved', 'rejected'] as const).map((s) => (
          <button key={s} onClick={() => setStatus(s)} className={`h-10 rounded-xl px-4 text-sm font-semibold ${status === s ? 'bg-brand text-white' : 'border border-line bg-white'}`}>
            {s === 'pending' ? 'Intezar mein' : s === 'approved' ? 'Manzoor' : 'Inkaar'}
          </button>
        ))}
      </div>
      {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      {msg && <p className="rounded-xl bg-okbg p-3 text-ok">{msg}</p>}
      {adding && <AddForm kind={adding} done={(m) => { setAdding(null); setMsg(m); load(); }} />}
      {!apps ? <p className="text-black/50">Load ho raha hai…</p> : (
        <div className="grid gap-4 xl:grid-cols-2">
          <Panel title={`Pharmacies (${apps.stores.length})`}>
            {!apps.stores.length && <p className="text-black/50">Koi nahi.</p>}
            <div className="space-y-3">{apps.stores.map((s) => <StoreCard key={s.id} s={s} decide={decide} />)}</div>
          </Panel>
          <Panel title={`Riders (${apps.riders.length})`}>
            {!apps.riders.length && <p className="text-black/50">Koi nahi.</p>}
            <div className="space-y-3">{apps.riders.map((r) => <RiderCard key={r.id} r={r} decide={decide} />)}</div>
          </Panel>
        </div>
      )}
    </div>
  );
}

type Decide = (kind: 'rider' | 'store', id: string, name: string, approve: boolean) => void;

export function Docs({ urls }: { urls: string[] }) {
  if (!urls.length) return <span className="text-sm text-black/45">Koi document nahi lagaya</span>;
  return <span className="flex flex-wrap gap-2">{urls.map((u, i) => <a key={i} href={fileUrl(u)} target="_blank" rel="noreferrer" className="rounded-lg border border-line px-2 py-1 text-sm underline">Document {i + 1}</a>)}</span>;
}

function Actions({ kind, id, name, status, decide }: { kind: 'rider' | 'store'; id: string; name: string; status: string; decide: Decide }) {
  return (
    <div className="mt-3 flex gap-2">
      {status !== 'approved' && <button onClick={() => decide(kind, id, name, true)} className="h-10 rounded-xl bg-ok px-4 text-sm font-semibold text-white">Manzoor karein</button>}
      {status !== 'rejected' && <button onClick={() => decide(kind, id, name, false)} className="h-10 rounded-xl border border-line px-4 text-sm font-semibold">Inkaar</button>}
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
      <div className="text-black/60">{s.address} · <a className="underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${s.lat},${s.lng}`}>naqsha</a></div>
      <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-[15px]">
        <dt className="text-black/50">Malik</dt><dd>{s.owner_name}{s.owner_father_name ? ` (walid: ${s.owner_father_name})` : ''} · {s.owner_phone} · CNIC {s.owner_cnic ?? '—'}{s.owner_cnic_expiry ? ` (expiry ${s.owner_cnic_expiry.slice(0, 10)})` : ''}</dd>
        <dt className="text-black/50">Numbers</dt><dd>{[s.owner_alt_phone && `Doosra ${s.owner_alt_phone}`, s.whatsapp_phone && `WhatsApp ${s.whatsapp_phone}`, s.store_phone && `Dukaan ${s.store_phone}`].filter(Boolean).join(' · ') || '—'}</dd>
        {(s.ntn_no || s.timings_text) && <><dt className="text-black/50">NTN / auqaat</dt><dd>{s.ntn_no ?? '—'} · {s.timings_text ?? '—'}</dd></>}
        <dt className="text-black/50">Bank</dt><dd><BankBox kind="store" id={s.id} bank={s.bank} /></dd>
        <dt className="text-black/50">Kaise aaya</dt><dd><SignupBadge source={s.signup_source} verified={s.owner_phone_verified} /></dd>
        <dt className="text-black/50">License</dt><dd>{s.license_or_reg_no ?? '—'} {s.license_expiry ? `(expiry ${s.license_expiry.slice(0, 10)})` : ''}</dd>
        <dt className="text-black/50">Pharmacist</dt><dd>{(s.pharmacists ?? []).map((p) => `${p.name ?? ''} ${p.phone} · ${p.reg_no}`).join(', ') || '—'}</dd>
        <dt className="text-black/50">Detail</dt><dd>{s.is_24_hours ? '24 ghante' : 'Din ka waqt'} · {s.has_own_riders ? 'apne riders' : 'SAB KUCH riders'}</dd>
        <dt className="text-black/50">Darkhwast</dt><dd>{when(s.applied_at)}</dd>
        {s.kyc_note && <><dt className="text-black/50">Wajah</dt><dd>{s.kyc_note}</dd></>}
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
        <dt className="text-black/50">Mobile</dt><dd>{r.phone}</dd>
        {r.father_name && <><dt className="text-black/50">Walid</dt><dd>{r.father_name}</dd></>}
        <dt className="text-black/50">CNIC</dt><dd>{r.cnic ?? '—'}{r.cnic_expiry ? ` (expiry ${r.cnic_expiry.slice(0, 10)})` : ''}</dd>
        {r.whatsapp_phone && <><dt className="text-black/50">WhatsApp</dt><dd>{r.whatsapp_phone}</dd></>}
        <dt className="text-black/50">Bank</dt><dd><BankBox kind="rider" id={r.id} bank={r.bank} /></dd>
        <dt className="text-black/50">Kaise aaya</dt><dd><SignupBadge source={r.signup_source} verified={r.is_phone_verified} /></dd>
        <dt className="text-black/50">Sawari</dt><dd>{r.vehicle_type} · {r.vehicle_reg_no ?? '—'} · license {r.driving_license_no ?? '—'}</dd>
        <dt className="text-black/50">Emergency</dt><dd>{r.emergency_phone ?? '—'}</dd>
        <dt className="text-black/50">Darkhwast</dt><dd>{when(r.applied_at)}</dd>
        {r.kyc_note && <><dt className="text-black/50">Wajah</dt><dd>{r.kyc_note}</dd></>}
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
    if (!navigator.geolocation) { setGpsMsg('Is computer par GPS nahi.'); return; }
    setGpsMsg('Jagah dhoondh rahe hain…');
    navigator.geolocation.getCurrentPosition(
      (p) => { set(p.coords.latitude.toFixed(6), p.coords.longitude.toFixed(6)); setGpsMsg('GPS se jagah lag gayi.'); },
      () => setGpsMsg('GPS ki ijazat nahi mili. Ilaqa chunein ya lat/lng likhein.'), { enableHighAccuracy: true, timeout: 15000 });
  }
  return (
    <div className="rounded-xl border border-line p-3 md:col-span-2">
      <div className="text-sm font-semibold">Naqshay par jagah *</div>
      <div className="mt-2 grid gap-2 md:grid-cols-[1fr_140px_140px_auto]">
        <select aria-label="Ilaqa" value="" onChange={(e) => { const a = AREAS[Number(e.target.value)]; if (a) set(String(a[1]), String(a[2])); }}
          className="h-10 rounded-xl border border-line px-2">
          <option value="">Ilaqa chunein…</option>
          {AREAS.map((a, i) => <option key={a[0]} value={i}>{a[0]}</option>)}
        </select>
        <input aria-label="Latitude" value={lat} onChange={(e) => set(e.target.value, lng)} placeholder="30.2170" className="h-10 rounded-xl border border-line px-3" />
        <input aria-label="Longitude" value={lng} onChange={(e) => set(lat, e.target.value)} placeholder="71.4830" className="h-10 rounded-xl border border-line px-3" />
        <button type="button" onClick={gps} className="h-10 rounded-xl border border-line px-3 text-sm font-semibold">📍 GPS</button>
      </div>
      {lat && lng && <a className="mt-2 inline-block text-sm underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${lat},${lng}`}>Naqshay par dekhein</a>}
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
        if (addressLine && !(lat && lng)) throw new Error('Pate ke saath naqshay par jagah bhi chunein.');
        const r = await adminApi.addCustomer({ ...rest, ...(addressLine ? { address: { addressLine, landmark, lat: Number(lat), lng: Number(lng) } } : {}) });
        userId = r.userId;
        msg = `Customer ${f.fullName} register ho gaya. Woh apne number se customer app mein login kar sakta hai.`;
      } else if (kind === 'rider') {
        const r = await adminApi.addRider(body);
        userId = r.userId;
        if (files.length) await adminApi.uploadDocs('riders', r.riderId, files);
        msg = `Rider ${f.fullName} add aur manzoor ho gaya${files.length ? `, ${files.length} document lag gaye` : ''}. Woh apne number se rider app mein login kar sakta hai.`;
      } else {
        if (!f.lat || !f.lng) throw new Error('Naqshay par pharmacy ki jagah chunein.');
        const r = await adminApi.addStore({ ...body, lat: Number(f.lat), lng: Number(f.lng) });
        userId = r.ownerUserId;
        if (files.length) await adminApi.uploadDocs('stores', r.storeId, files);
        msg = `${f.storeName} add aur manzoor ho gayi${files.length ? `, ${files.length} document lag gaye` : ''}. Malik apne number se pharmacy panel mein login kar sakta hai.`;
      }
      done(msg, userId);
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }
  const title = kind === 'customer' ? 'Naya customer' : kind === 'rider' ? 'Naya rider (foran manzoor)' : 'Nayi pharmacy (foran manzoor)';
  return (
    <Panel title={title}>
      <form onSubmit={save} className="grid gap-3 md:grid-cols-2">
        {kind === 'customer' ? <>
          {input('phone', 'Mobile *', '03xx xxxxxxx')}{input('fullName', 'Poora naam *')}
          {input('email', 'Email')}
          <label className="block text-sm font-semibold">Jins
            <select aria-label="Jins" value={String(f.gender)} onChange={set('gender')} className="mt-1 h-10 w-full rounded-xl border border-line px-2 font-normal">
              <option value="">—</option><option value="male">Mard</option><option value="female">Aurat</option><option value="other">Other</option>
            </select>
          </label>
          {input('altPhone', 'Doosra number')}
          {input('addressLine', 'Ghar no., gali, mohalla', 'H# 12, Gali 4, Gulgasht')}{input('landmark', 'Nishani', 'Masjid ke saath')}
          {loc}
        </> : kind === 'rider' ? <>
          {input('phone', 'Mobile *', '03xx xxxxxxx')}{input('fullName', 'Poora naam *')}{input('cnic', 'CNIC *', '36302-1234567-1')}
          <label className="block text-sm font-semibold">Sawari
            <select aria-label="Sawari" value={String(f.vehicleType)} onChange={set('vehicleType')} className="mt-1 h-10 w-full rounded-xl border border-line px-2 font-normal">
              <option value="motorbike">Motorbike</option><option value="bicycle">Cycle</option><option value="car">Gaari</option>
            </select>
          </label>
          {input('vehicleRegNo', 'Bike number')}{input('drivingLicenseNo', 'License number')}{input('emergencyPhone', 'Emergency number')}
        </> : <>
          {input('storeName', 'Pharmacy ka naam *')}{input('licenseNo', 'Drug Sale License *')}
          {input('ownerPhone', 'Malik ka mobile *', '03xx xxxxxxx')}{input('ownerName', 'Malik ka naam *')}{input('ownerCnic', 'Malik ka CNIC *')}
          {input('address', 'Dukaan ka pata *')}
          {loc}
          {input('pharmacistRegNo', 'Pharmacist registration *', 'PPC-12345')}
          <div className="flex flex-col justify-end gap-2">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!f.ownerIsPharmacist} onChange={set('ownerIsPharmacist')} /> Malik khud pharmacist hai</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={!!f.is24Hours} onChange={set('is24Hours')} /> 24 ghante</label>
          </div>
          {!f.ownerIsPharmacist && <>{input('pharmacistName', 'Pharmacist ka naam')}{input('pharmacistPhone', 'Pharmacist ka mobile *')}</>}
        </>}
        {kind !== 'customer' && (
          <label className="block text-sm font-semibold md:col-span-2">Documents (CNIC, license, tasveer — 4 tak)
            <input aria-label="Documents" type="file" multiple accept="image/*,application/pdf" onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 4))}
              className="mt-1 block w-full text-sm font-normal" />
          </label>
        )}
        {err && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700 md:col-span-2">{err}</p>}
        <button disabled={busy} className="h-11 rounded-xl bg-brand font-bold text-white disabled:opacity-50 md:col-span-2">{busy ? 'Save ho raha…' : 'Save karein'}</button>
      </form>
    </Panel>
  );
}
