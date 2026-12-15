'use client';
import { useCallback, useEffect, useState } from 'react';
import { adminApi, type Person, type PersonRow, type PersonStore } from '@/lib/admin';
import { AddForm, Docs, LocationPicker } from './Applications';
import { BankBox, SignupBadge } from './BankBox';
import { Panel, Pill, Table, Toggle } from './ui';

type Kind = 'customer' | 'rider' | 'store';
const ROLE_LABEL: Record<string, string> = { customer: 'Customer', rider: 'Rider', vendor: 'Pharmacy', admin: 'Admin', super_admin: 'Admin' };
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-PK', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const local = (p: string) => p.replace(/^\+92/, '0');

/** Where each person logs in. Same computer by default (local test ports); set NEXT_PUBLIC_*_URL when online. */
function appUrl(kind: 'customer' | 'rider' | 'pharmacy') {
  const env = { customer: process.env.NEXT_PUBLIC_CUSTOMER_APP_URL, rider: process.env.NEXT_PUBLIC_RIDER_APP_URL, pharmacy: process.env.NEXT_PUBLIC_PHARMACY_URL }[kind];
  if (env) return env;
  const host = typeof window === 'undefined' ? 'localhost' : window.location.hostname;
  return `http://${host}:${{ customer: 8081, rider: 8082, pharmacy: 3001 }[kind]}`;
}

/**
 * Registration desk: the admin registers customers, riders and pharmacies, finds anyone by name / number / CNIC,
 * edits their record, uploads documents, approves them, opens or closes their login, and opens their app.
 */
export function Registry() {
  const [adding, setAdding] = useState<Kind | null>(null);
  const [q, setQ] = useState('');
  const [role, setRole] = useState('');
  const [rows, setRows] = useState<PersonRow[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setRows(await adminApi.people(q, role)); setErr(null); } catch (e) { setErr((e as Error).message); }
  }, [q, role]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  if (open) return <PersonEditor id={open} back={() => { setOpen(null); load(); }} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <h1 className="text-3xl font-extrabold tracking-tight">Registration</h1>
        <div className="flex flex-wrap gap-2">
          {([['customer', '+ Naya customer'], ['store', '+ Nayi pharmacy'], ['rider', '+ Naya rider']] as const).map(([k, l]) => (
            <button key={k} onClick={() => { setAdding(adding === k ? null : k); setMsg(null); }}
              className={`h-10 rounded-xl px-3 text-sm font-semibold ${adding === k ? 'bg-brand text-white' : 'bg-plum text-white'}`}>{l}</button>
          ))}
        </div>
      </div>
      <p className="max-w-[75ch] text-black/60">
        Yahan se aap khud kisi ko bhi register kar sakte hain. Admin ka add kiya hua rider aur pharmacy foran manzoor hote hain.
        Woh mobile number aur password se login karte hain (password unka record khol kar "Login password" mein banayein). Kisi ka bhi naam dabayein to uska poora record khulta hai.
      </p>
      {msg && <p className="rounded-xl bg-okbg p-3 text-ok">{msg}</p>}
      {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      {adding && <AddForm kind={adding} done={(m, id) => { setAdding(null); setMsg(m); load(); if (id) setOpen(id); }} />}
      <Panel title={`Sab log${rows ? ` (${rows.length})` : ''}`}
        right={<div className="flex flex-wrap gap-2">
          <input aria-label="Talaash" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Naam, mobile, CNIC ya dukaan"
            className="h-10 w-56 rounded-xl border border-line px-3" />
          <select aria-label="Qisam" value={role} onChange={(e) => setRole(e.target.value)} className="h-10 rounded-xl border border-line px-2">
            <option value="">Sab</option><option value="customer">Customers</option><option value="vendor">Pharmacy</option>
            <option value="rider">Riders</option><option value="admin">Admin</option>
          </select>
        </div>}>
        {!rows ? <p className="text-black/50">Load ho raha hai…</p> : !rows.length ? <p className="text-black/50">Koi nahi mila.</p> : (
          <Table head={['Naam', 'Mobile', 'Qisam', 'Haalat', 'Detail', 'Register']}>
            {rows.map((r) => (
              <tr key={r.id} onClick={() => setOpen(r.id)} className="cursor-pointer hover:bg-black/[.03]">
                <td className="border-b border-line px-2 py-2 font-semibold underline">{r.full_name ?? '(naam nahi)'}</td>
                <td className="border-b border-line px-2 py-2">{local(r.phone)}</td>
                <td className="border-b border-line px-2 py-2">{ROLE_LABEL[r.role] ?? r.role}</td>
                <td className="border-b border-line px-2 py-2">
                  {!r.is_active ? <Pill tone="bad">Login band</Pill>
                    : r.rider_status && r.rider_status !== 'approved' ? <Pill tone="warn">{r.rider_status}</Pill> : <Pill tone="ok">Chalu</Pill>}
                </td>
                <td className="border-b border-line px-2 py-2 text-sm text-black/60">{r.stores ?? (r.cnic ? `CNIC ${r.cnic}` : '')}</td>
                <td className="border-b border-line px-2 py-2 text-sm text-black/60">{when(r.registered_at ?? r.created_at)}</td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
    </div>
  );
}

const field = 'mt-1 h-10 w-full rounded-xl border border-line px-3 font-normal';

function useForm<T extends Record<string, string | boolean>>(init: T) {
  const [f, setF] = useState<T>(init);
  const input = (k: keyof T & string, label: string, ph = '') => (
    <label className="block text-sm font-semibold">{label}
      <input aria-label={label} value={String(f[k] ?? '')} placeholder={ph} onChange={(e) => setF((x) => ({ ...x, [k]: e.target.value }))} className={field} />
    </label>
  );
  return { f, setF, input };
}

/** One person's full record: profile, login on/off, addresses, rider details, each pharmacy, documents. */
function PersonEditor({ id, back }: { id: string; back: () => void }) {
  const [p, setP] = useState<Person | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { adminApi.person(id).then(setP, (e) => setErr((e as Error).message)); }, [id]);
  const run = async (label: string, fn: () => Promise<Person>) => {
    setErr(null); setMsg(null);
    try { setP(await fn()); setMsg(label); } catch (e) { setErr((e as Error).message); }
  };

  if (!p) return <div className="space-y-3"><button onClick={back} className="underline">← Wapas</button>{err ? <p className="text-red-700">{err}</p> : <p>Load ho raha hai…</p>}</div>;
  const isRider = !!p.rider; const isStore = p.stores.length > 0;
  return (
    <div className="space-y-4">
      <button onClick={back} className="text-[15px] underline">← Sab log</button>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-extrabold tracking-tight">{p.full_name ?? local(p.phone)}</h1>
        <Pill tone="brand">{ROLE_LABEL[p.role] ?? p.role}</Pill>
        {p.is_active ? <Pill tone="ok">Login chalu</Pill> : <Pill tone="bad">Login band</Pill>}
      </div>
      {msg && <p className="rounded-xl bg-okbg p-3 text-ok">{msg}</p>}
      {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}

      <Panel title="Login aur panel">
        <div className="flex flex-wrap items-center gap-3">
          <Toggle label="Login chalu" on={p.is_active}
            onChange={(v) => run(v ? 'Login chalu kar diya.' : 'Login band kar diya. Woh ab app/panel mein nahi aa sakte.', () => adminApi.editPerson(p.id, { isActive: v }))} />
          <span>{p.is_active ? 'Yeh shakhs login kar sakta hai.' : 'Login band hai.'}</span>
        </div>
        <PasswordBox p={p} onDone={() => adminApi.person(p.id).then(setP, () => {})} />
        <div className="mt-3 flex flex-wrap gap-2">
          {isStore && <a target="_blank" rel="noreferrer" href={appUrl('pharmacy')} className="rounded-xl bg-plum px-4 py-2.5 text-sm font-semibold text-white">Pharmacy panel kholein ↗</a>}
          {isRider && <a target="_blank" rel="noreferrer" href={appUrl('rider')} className="rounded-xl bg-plum px-4 py-2.5 text-sm font-semibold text-white">Rider app kholein ↗</a>}
          <a target="_blank" rel="noreferrer" href={appUrl('customer')} className="rounded-xl border border-line px-4 py-2.5 text-sm font-semibold">Customer app kholein ↗</a>
        </div>
        <p className="mt-2 text-sm text-black/45">Aakhri login: {when(p.last_login_at)} · Register: {when(p.registered_at ?? p.created_at)}</p>
      </Panel>

      <ProfileForm key={`pf-${p.id}`} p={p} run={run} />
      {isRider && <RiderForm key={`r-${p.rider!.id}`} p={p} run={run} />}
      {p.stores.map((s) => <StoreForm key={`s-${s.id}`} pid={p.id} s={s} run={run} />)}
      {(p.role === 'customer' || p.addresses.length > 0) && <AddressBox p={p} run={run} />}
    </div>
  );
}

/**
 * App login password: the office makes a new one (or types one) and tells the person. Shown only once.
 * Mobile number + this password opens the customer app, rider app or pharmacy panel.
 */
function PasswordBox({ p, onDone }: { p: Person; onDone: () => void }) {
  const [typed, setTyped] = useState('');
  const [shown, setShown] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!['customer', 'rider', 'vendor'].includes(p.role)) {
    return <p className="mt-3 text-black/60">Staff ka password aur authenticator Staff tab se badlein.</p>;
  }
  const make = async () => {
    setBusy(true); setErr(null); setShown(null);
    try { setShown((await adminApi.setPassword(p.id, typed.trim() || undefined)).password); setTyped(''); onDone(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const l = p.login;
  return (
    <div className="mt-3 space-y-2 rounded-xl border border-line p-3">
      <p className="font-semibold">Login password</p>
      <p className="text-black/60">
        Login: mobile <b>{local(p.phone)}</b> + password.{' '}
        {l ? (l.hasPassword ? `Password bana hua hai (${when(l.setAt)}).` : 'Abhi koi password nahi, is liye yeh login nahi kar sakte.') : ''}
        {l?.lockedUntil ? ` Ghalat password ki wajah se login ${when(l.lockedUntil)} tak ruka hai; naya password banane se khul jayega.` : ''}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label="Naya password" value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Khaali chhorein: system khud banaye"
          className="h-11 w-64 rounded-xl border border-line px-3" />
        <button disabled={busy} onClick={make} className="h-11 rounded-xl bg-brand px-4 font-semibold text-white disabled:opacity-50">
          {l?.hasPassword ? 'Naya password banayein' : 'Password banayein'}
        </button>
      </div>
      {shown && (
        <p className="rounded-xl bg-okbg p-3 text-ok">
          Naya password: <b className="font-mono text-lg tracking-wider">{shown}</b> . Yeh {local(p.phone)} wale shakhs ko bata dein; yeh dobara nazar nahi aayega. Purana password aur un ke khule login band ho gaye.
        </p>
      )}
      {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
    </div>
  );
}

type Run = (label: string, fn: () => Promise<Person>) => Promise<void>;

function ProfileForm({ p, run }: { p: Person; run: Run }) {
  const { f, setF, input } = useForm({ fullName: p.full_name ?? '', fatherName: p.father_name ?? '', email: p.email ?? '', cnic: p.cnic ?? '',
    cnicExpiry: p.cnic_expiry ? p.cnic_expiry.slice(0, 10) : '', altPhone: p.alt_phone ? local(p.alt_phone) : '',
    whatsappPhone: p.whatsapp_phone ? local(p.whatsapp_phone) : '', gender: p.gender ?? '' });
  // A login that sees the CNIC masked (36302-*******-1) must not send it back: only a changed CNIC is saved.
  const save = () => {
    const { cnic, ...rest } = f;
    return adminApi.editPerson(p.id, { ...rest, ...(cnic !== (p.cnic ?? '') ? { cnic } : {}), gender: f.gender || null, cnicExpiry: f.cnicExpiry || null });
  };
  return (
    <Panel title="Zaati maloomat" right={<SignupBadge source={p.signup_source} verified={p.is_phone_verified} />}>
      <form className="grid gap-3 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); run('Record save ho gaya.', save); }}>
        <label className="block text-sm font-semibold">Mobile (login number)<input aria-label="Mobile" disabled value={local(p.phone)} className={`${field} bg-black/5`} /></label>
        {input('fullName', 'Poora naam')}{input('fatherName', 'Walid ka naam')}{input('cnic', 'CNIC', '36302-1234567-1')}{input('cnicExpiry', 'CNIC expiry (YYYY-MM-DD)', '2030-12-31')}
        {input('email', 'Email')}{input('altPhone', 'Doosra number')}{input('whatsappPhone', 'WhatsApp number')}
        <label className="block text-sm font-semibold">Jins
          <select aria-label="Jins" value={f.gender} onChange={(e) => setF((x) => ({ ...x, gender: e.target.value }))} className={field}>
            <option value="">—</option><option value="male">Mard</option><option value="female">Aurat</option><option value="other">Other</option>
          </select>
        </label>
        <button className="h-11 rounded-xl bg-brand font-bold text-white md:col-span-2">Save karein</button>
      </form>
      {p.role === 'customer' && <div className="mt-3"><div className="mb-1 text-sm font-semibold">Refund ke liye account</div><BankBox kind="customer" id={p.id} bank={p.bank} /></div>}
    </Panel>
  );
}

function Approve({ status, note, onApprove }: { status: string; note: string | null; onApprove: () => void }) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-3">
      <Pill tone={status === 'approved' ? 'ok' : status === 'rejected' ? 'bad' : 'warn'}>
        {status === 'approved' ? 'Manzoor' : status === 'rejected' ? 'Inkaar' : 'Intezar mein'}
      </Pill>
      {note && <span className="text-sm text-black/60">Wajah: {note}</span>}
      {status !== 'approved' && <button type="button" onClick={onApprove} className="h-9 rounded-xl bg-ok px-4 text-sm font-semibold text-white">Manzoor karein</button>}
    </div>
  );
}

function DocUpload({ kind, id, urls, run }: { kind: 'riders' | 'stores'; id: string; urls: string[]; run: Run }) {
  const [files, setFiles] = useState<File[]>([]);
  return (
    <div className="mt-3 rounded-xl border border-line p-3 md:col-span-2">
      <div className="mb-2 text-sm font-semibold">Documents ({urls.length})</div>
      <Docs urls={urls} />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input aria-label={`Naye documents ${kind}`} type="file" multiple accept="image/*,application/pdf" onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 4))} className="text-sm" />
        <button type="button" disabled={!files.length}
          onClick={() => run(`${files.length} document lag gaye.`, () => adminApi.uploadDocs(kind, id, files)).then(() => setFiles([]))}
          className="h-9 rounded-xl bg-plum px-4 text-sm font-semibold text-white disabled:opacity-40">Upload karein</button>
      </div>
    </div>
  );
}

function RiderForm({ p, run }: { p: Person; run: Run }) {
  const r = p.rider!;
  const { f, setF, input } = useForm({ vehicleType: r.vehicle_type, vehicleRegNo: r.vehicle_reg_no ?? '', drivingLicenseNo: r.driving_license_no ?? '', codLimit: String(r.cod_limit ?? '') });
  return (
    <Panel title="Rider">
      <Approve status={r.kyc_status} note={r.kyc_note} onApprove={() => run('Rider manzoor ho gaya. Ab usay order milenge.', async () => {
        await adminApi.decide('rider', r.id, true); return adminApi.person(p.id);
      })} />
      <form className="grid gap-3 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); run('Rider ka record save ho gaya.', () => adminApi.editRider(r.id, f)); }}>
        <label className="block text-sm font-semibold">Sawari
          <select aria-label="Sawari" value={f.vehicleType} onChange={(e) => setF((x) => ({ ...x, vehicleType: e.target.value }))} className={field}>
            <option value="motorbike">Motorbike</option><option value="bicycle">Cycle</option><option value="car">Gaari</option>
          </select>
        </label>
        {input('vehicleRegNo', 'Bike number')}{input('drivingLicenseNo', 'License number')}{input('codLimit', 'Cash had (Rs)', '5000')}
        <button className="h-11 rounded-xl bg-brand font-bold text-white md:col-span-2">Save karein</button>
      </form>
      <div className="mt-3"><div className="mb-1 text-sm font-semibold">Payment ka account</div><BankBox kind="rider" id={r.id} bank={r.bank} /></div>
      <DocUpload kind="riders" id={r.id} urls={r.doc_urls} run={run} />
    </Panel>
  );
}

function StoreForm({ pid, s, run }: { pid: string; s: PersonStore; run: Run }) {
  const { f, setF, input } = useForm({
    storeName: s.store_name, licenseNo: s.license_or_reg_no ?? '', licenseExpiry: s.license_expiry?.slice(0, 10) ?? '', storePhone: s.store_phone ? local(s.store_phone) : '',
    address: s.address, lat: String(s.lat), lng: String(s.lng), serviceRadiusM: String(s.service_radius_m ?? ''), is24Hours: s.is_24_hours, hasOwnRiders: s.has_own_riders,
  });
  const save = () => run('Pharmacy ka record save ho gaya.', () => adminApi.editStore(s.id, { ...f, lat: Number(f.lat), lng: Number(f.lng) }));
  return (
    <Panel title={`Pharmacy: ${s.store_name}`}
      right={<span className="flex items-center gap-2 text-sm font-semibold">{s.is_open ? 'Dukaan khuli' : 'Dukaan band'}
        <Toggle label="Dukaan khuli" on={s.is_open} onChange={(v) => run(v ? 'Dukaan khol di. Ab nuskhay aayenge.' : 'Dukaan band kar di.', () => adminApi.editStore(s.id, { isOpen: v }))} />
      </span>}>
      <Approve status={s.kyc_status} note={s.kyc_note} onApprove={() => run('Pharmacy manzoor ho gayi.', async () => {
        await adminApi.decide('store', s.id, true); return adminApi.person(pid);
      })} />
      <form className="grid gap-3 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save(); }}>
        {input('storeName', 'Pharmacy ka naam')}{input('licenseNo', 'Drug Sale License')}
        {input('licenseExpiry', 'License expiry', 'YYYY-MM-DD')}{input('storePhone', 'Dukaan ka number')}
        {input('address', 'Pata')}{input('serviceRadiusM', 'Delivery daira (meter)', '5000')}
        <LocationPicker lat={f.lat} lng={f.lng} set={(lat, lng) => setF((x) => ({ ...x, lat, lng }))} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.is24Hours} onChange={(e) => setF((x) => ({ ...x, is24Hours: e.target.checked }))} /> 24 ghante</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.hasOwnRiders} onChange={(e) => setF((x) => ({ ...x, hasOwnRiders: e.target.checked }))} /> Apne riders</label>
        <button className="h-11 rounded-xl bg-brand font-bold text-white md:col-span-2">Save karein</button>
      </form>
      <div className="mt-3"><div className="mb-1 text-sm font-semibold">Payment ka account{s.whatsapp_phone ? ` · WhatsApp ${s.whatsapp_phone}` : ''}{s.ntn_no ? ` · NTN ${s.ntn_no}` : ''}{s.timings_text ? ` · ${s.timings_text}` : ''}</div><BankBox kind="store" id={s.id} bank={s.bank} /></div>
      <DocUpload kind="stores" id={s.id} urls={s.doc_urls} run={run} />
    </Panel>
  );
}

function AddressBox({ p, run }: { p: Person; run: Run }) {
  const { f, setF, input } = useForm({ addressLine: '', landmark: '', label: 'Ghar', lat: '', lng: '' });
  return (
    <Panel title={`Pate (${p.addresses.length})`}>
      <ul className="space-y-2">
        {p.addresses.map((a) => (
          <li key={a.id} className="rounded-xl border border-line p-2">
            <b>{a.label}</b>{a.is_default && <span className="ml-2"><Pill tone="ok">Pehla</Pill></span>} · {a.address_line}{a.landmark ? ` (${a.landmark})` : ''} ·{' '}
            <a className="underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${a.lat},${a.lng}`}>naqsha</a>
          </li>
        ))}
      </ul>
      <form className="mt-3 grid gap-3 md:grid-cols-3" onSubmit={(e) => {
        e.preventDefault();
        if (!f.lat || !f.lng) return;
        run('Naya pata save ho gaya.', () => adminApi.editPerson(p.id, { address: { ...f, lat: Number(f.lat), lng: Number(f.lng) } }))
          .then(() => setF({ addressLine: '', landmark: '', label: 'Ghar', lat: '', lng: '' }));
      }}>
        {input('addressLine', 'Naya pata', 'H# 12, Gali 4, Gulgasht')}{input('landmark', 'Nishani')}{input('label', 'Naam', 'Ghar / Office')}
        <LocationPicker lat={f.lat} lng={f.lng} set={(lat, lng) => setF((x) => ({ ...x, lat, lng }))} />
        <button disabled={!f.addressLine || !f.lat} className="h-11 rounded-xl bg-brand font-bold text-white disabled:opacity-40 md:col-span-3">Pata add karein</button>
      </form>
    </Panel>
  );
}
