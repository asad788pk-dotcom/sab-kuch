'use client';
import { useCallback, useEffect, useState } from 'react';
import { adminApi, type Person, type PersonRow, type PersonStore } from '@/lib/admin';
import { AddForm, Docs, LocationPicker } from './Applications';
import { BankBox, SignupBadge } from './BankBox';
import { Panel, Pill, Table, Toggle } from './ui';
import { tx } from '@/lib/lang';

type Kind = 'customer' | 'rider' | 'store';
const ROLE_LABEL: Record<string, string> = { customer: tx('Customer', 'کسٹمر'), rider: tx('Rider', 'رائیڈر'), vendor: tx('Pharmacy', 'فارمیسی'), admin: tx('Admin', 'ایڈمن'), super_admin: tx('Admin', 'ایڈمن') };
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
        <h1 className="text-3xl font-extrabold tracking-tight">{tx('Registration', 'رجسٹریشن')}</h1>
        <div className="flex flex-wrap gap-2">
          {([['customer', tx('+ New customer', '+ نیا کسٹمر')], ['store', tx('+ New pharmacy', '+ نئی فارمیسی')], ['rider', tx('+ New rider', '+ نیا رائیڈر')]] as const).map(([k, l]) => (
            <button key={k} onClick={() => { setAdding(adding === k ? null : k); setMsg(null); }}
              className={`h-10 rounded-xl px-3 text-sm font-semibold ${adding === k ? 'bg-brand text-white' : 'bg-plum text-white'}`}>{l}</button>
          ))}
        </div>
      </div>
      <p className="max-w-[75ch] text-black/60">
        {tx('You can register anyone yourself here. Riders and pharmacies added by an admin are approved at once. They log in with mobile number and password (open their record and create it under "Login password"). Press any name to open the full record.', 'یہاں سے آپ خود کسی کو بھی رجسٹر کر سکتے ہیں۔ ایڈمن کا ڈالا ہوا رائیڈر اور فارمیسی فوراً منظور ہوتے ہیں۔ وہ موبائل نمبر اور پاس ورڈ سے لاگ ان کرتے ہیں (پاس ورڈ ان کا ریکارڈ کھول کر "لاگ ان پاس ورڈ" میں بنائیں)۔ کسی کا بھی نام دبائیں تو اس کا پورا ریکارڈ کھلتا ہے۔')}
      </p>
      {msg && <p className="rounded-xl bg-okbg p-3 text-ok">{msg}</p>}
      {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
      {adding && <AddForm kind={adding} done={(m, id) => { setAdding(null); setMsg(m); load(); if (id) setOpen(id); }} />}
      <Panel title={tx('Everyone', 'سب لوگ') + (rows ? ` (${rows.length})` : '')}
        right={<div className="flex flex-wrap gap-2">
          <input aria-label={tx('Search', 'تلاش')} value={q} onChange={(e) => setQ(e.target.value)} placeholder={tx('Name, mobile, CNIC or shop', 'نام، موبائل، شناختی کارڈ یا دکان')}
            className="h-10 w-56 rounded-xl border border-line px-3" />
          <select aria-label={tx('Type', 'قسم')} value={role} onChange={(e) => setRole(e.target.value)} className="h-10 rounded-xl border border-line px-2">
            <option value="">{tx('All', 'سب')}</option><option value="customer">{tx('Customers', 'کسٹمرز')}</option><option value="vendor">{tx('Pharmacy', 'فارمیسی')}</option>
            <option value="rider">{tx('Riders', 'رائیڈرز')}</option><option value="admin">{tx('Admin', 'ایڈمن')}</option>
          </select>
        </div>}>
        {!rows ? <p className="text-black/50">{tx('Loading…', 'لوڈ ہو رہا ہے…')}</p> : !rows.length ? <p className="text-black/50">{tx('No one found.', 'کوئی نہیں ملا۔')}</p> : (
          <Table head={[tx('Name', 'نام'), tx('Mobile', 'موبائل'), tx('Type', 'قسم'), tx('Status', 'حالت'), tx('Details', 'تفصیل'), tx('Registered', 'رجسٹر')]}>
            {rows.map((r) => (
              <tr key={r.id} onClick={() => setOpen(r.id)} className="cursor-pointer hover:bg-black/[.03]">
                <td className="border-b border-line px-2 py-2 font-semibold underline">{r.full_name ?? tx('(no name)', '(نام نہیں)')}</td>
                <td className="border-b border-line px-2 py-2">{local(r.phone)}</td>
                <td className="border-b border-line px-2 py-2">{ROLE_LABEL[r.role] ?? r.role}</td>
                <td className="border-b border-line px-2 py-2">
                  {!r.is_active ? <Pill tone="bad">{tx('Login off', 'لاگ ان بند')}</Pill>
                    : r.rider_status && r.rider_status !== 'approved' ? <Pill tone="warn">{r.rider_status}</Pill> : <Pill tone="ok">{tx('Active', 'چالو')}</Pill>}
                </td>
                <td className="border-b border-line px-2 py-2 text-sm text-black/60">{r.stores ?? (r.cnic ? tx(`CNIC ${r.cnic}`, `شناختی کارڈ ${r.cnic}`) : '')}</td>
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

  if (!p) return <div className="space-y-3"><button onClick={back} className="underline">{tx('← Back', '← واپس')}</button>{err ? <p className="text-red-700">{err}</p> : <p>{tx('Loading…', 'لوڈ ہو رہا ہے…')}</p>}</div>;
  const isRider = !!p.rider; const isStore = p.stores.length > 0;
  return (
    <div className="space-y-4">
      <button onClick={back} className="text-[15px] underline">{tx('← Everyone', '← سب لوگ')}</button>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-3xl font-extrabold tracking-tight">{p.full_name ?? local(p.phone)}</h1>
        <Pill tone="brand">{ROLE_LABEL[p.role] ?? p.role}</Pill>
        {p.is_active ? <Pill tone="ok">{tx('Login on', 'لاگ ان چالو')}</Pill> : <Pill tone="bad">{tx('Login off', 'لاگ ان بند')}</Pill>}
      </div>
      {msg && <p className="rounded-xl bg-okbg p-3 text-ok">{msg}</p>}
      {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}

      <Panel title={tx('Login and panel', 'لاگ ان اور پینل')}>
        <div className="flex flex-wrap items-center gap-3">
          <Toggle label={tx('Login on', 'لاگ ان چالو')} on={p.is_active}
            onChange={(v) => run(v ? tx('Login turned on.', 'لاگ ان چالو کر دیا۔') : tx('Login turned off. They can no longer enter the app/panel.', 'لاگ ان بند کر دیا۔ وہ اب ایپ/پینل میں نہیں آ سکتے۔'), () => adminApi.editPerson(p.id, { isActive: v }))} />
          <span>{p.is_active ? tx('This person can log in.', 'یہ شخص لاگ ان کر سکتا ہے۔') : tx('Login is off.', 'لاگ ان بند ہے۔')}</span>
        </div>
        <PasswordBox p={p} onDone={() => adminApi.person(p.id).then(setP, () => {})} />
        <div className="mt-3 flex flex-wrap gap-2">
          {isStore && <a target="_blank" rel="noreferrer" href={appUrl('pharmacy')} className="rounded-xl bg-plum px-4 py-2.5 text-sm font-semibold text-white">{tx('Open pharmacy panel ↗', 'فارمیسی پینل کھولیں ↗')}</a>}
          {isRider && <a target="_blank" rel="noreferrer" href={appUrl('rider')} className="rounded-xl bg-plum px-4 py-2.5 text-sm font-semibold text-white">{tx('Open rider app ↗', 'رائیڈر ایپ کھولیں ↗')}</a>}
          <a target="_blank" rel="noreferrer" href={appUrl('customer')} className="rounded-xl border border-line px-4 py-2.5 text-sm font-semibold">{tx('Open customer app ↗', 'کسٹمر ایپ کھولیں ↗')}</a>
        </div>
        <p className="mt-2 text-sm text-black/45">{tx('Last login:', 'آخری لاگ ان:')} {when(p.last_login_at)} {tx('· Registered:', '· رجسٹر:')} {when(p.registered_at ?? p.created_at)}</p>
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
    return <p className="mt-3 text-black/60">{tx('Change staff passwords and authenticators from the Staff tab.', 'اسٹاف کا پاس ورڈ اور آتھنٹیکیٹر اسٹاف ٹیب سے بدلیں۔')}</p>;
  }
  const make = async () => {
    setBusy(true); setErr(null); setShown(null);
    try { setShown((await adminApi.setPassword(p.id, typed.trim() || undefined)).password); setTyped(''); onDone(); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const l = p.login;
  return (
    <div className="mt-3 space-y-2 rounded-xl border border-line p-3">
      <p className="font-semibold">{tx('Login password', 'لاگ ان پاس ورڈ')}</p>
      <p className="text-black/60">
        {tx('Login: mobile', 'لاگ ان: موبائل')} <b>{local(p.phone)}</b> {tx('+ password.', '+ پاس ورڈ۔')}{' '}
        {l ? (l.hasPassword ? tx(`Password is set (${when(l.setAt)}).`, `پاس ورڈ بنا ہوا ہے (${when(l.setAt)})۔`) : tx('No password yet, so they can\'t log in.', 'ابھی کوئی پاس ورڈ نہیں، اس لیے یہ لاگ ان نہیں کر سکتے۔')) : ''}
        {l?.lockedUntil ? tx(`Login is locked until ${when(l.lockedUntil)} after wrong passwords; a new password unlocks it.`, `غلط پاس ورڈ کی وجہ سے لاگ ان ${when(l.lockedUntil)} تک رکا ہے؛ نیا پاس ورڈ بنانے سے کھل جائے گا۔`) : ''}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <input aria-label={tx('New password', 'نیا پاس ورڈ')} value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={tx('Leave empty: the system makes one', 'خالی چھوڑیں: سسٹم خود بنائے')}
          className="h-11 w-64 rounded-xl border border-line px-3" />
        <button disabled={busy} onClick={make} className="h-11 rounded-xl bg-brand px-4 font-semibold text-white disabled:opacity-50">
          {l?.hasPassword ? tx('Make a new password', 'نیا پاس ورڈ بنائیں') : tx('Make a password', 'پاس ورڈ بنائیں')}
        </button>
      </div>
      {shown && (
        <p className="rounded-xl bg-okbg p-3 text-ok">
          {tx('New password:', 'نیا پاس ورڈ:')} <b className="font-mono text-lg tracking-wider">{shown}</b> {tx('. Tell it to the person with', '۔ یہ')} {local(p.phone)} {tx('; it won\'t be shown again. The old password and their open logins have ended.', 'والے شخص کو بتا دیں؛ یہ دوبارہ نظر نہیں آئے گا۔ پرانا پاس ورڈ اور ان کے کھلے لاگ ان بند ہو گئے۔')}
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
    <Panel title={tx('Personal details', 'ذاتی معلومات')} right={<SignupBadge source={p.signup_source} verified={p.is_phone_verified} />}>
      <form className="grid gap-3 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); run(tx('Record saved.', 'ریکارڈ محفوظ ہو گیا۔'), save); }}>
        <label className="block text-sm font-semibold">{tx('Mobile (login number)', 'موبائل (لاگ ان نمبر)')}<input aria-label={tx('Mobile', 'موبائل')} disabled value={local(p.phone)} className={`${field} bg-black/5`} /></label>
        {input('fullName', tx('Full name', 'پورا نام'))}{input('fatherName', tx('Father\'s name', 'والد کا نام'))}{input('cnic', 'CNIC', '36302-1234567-1')}{input('cnicExpiry', tx('CNIC expiry (YYYY-MM-DD)', 'شناختی کارڈ کی میعاد (YYYY-MM-DD)'), '2030-12-31')}
        {input('email', tx('Email', 'ای میل'))}{input('altPhone', tx('Second number', 'دوسرا نمبر'))}{input('whatsappPhone', tx('WhatsApp number', 'واٹس ایپ نمبر'))}
        <label className="block text-sm font-semibold">{tx('Gender', 'جنس')}
          <select aria-label={tx('Gender', 'جنس')} value={f.gender} onChange={(e) => setF((x) => ({ ...x, gender: e.target.value }))} className={field}>
            <option value="">—</option><option value="male">{tx('Male', 'مرد')}</option><option value="female">{tx('Female', 'عورت')}</option><option value="other">{tx('Other', 'دیگر')}</option>
          </select>
        </label>
        <button className="h-11 rounded-xl bg-brand font-bold text-white md:col-span-2">{tx('Save', 'محفوظ کریں')}</button>
      </form>
      {p.role === 'customer' && <div className="mt-3"><div className="mb-1 text-sm font-semibold">{tx('Account for refunds', 'ریفنڈ کے لیے اکاؤنٹ')}</div><BankBox kind="customer" id={p.id} bank={p.bank} /></div>}
    </Panel>
  );
}

function Approve({ status, note, onApprove }: { status: string; note: string | null; onApprove: () => void }) {
  return (
    <div className="mb-3 flex flex-wrap items-center gap-3">
      <Pill tone={status === 'approved' ? 'ok' : status === 'rejected' ? 'bad' : 'warn'}>
        {status === 'approved' ? tx('Approved', 'منظور') : status === 'rejected' ? tx('Rejected', 'انکار') : tx('Pending', 'انتظار میں')}
      </Pill>
      {note && <span className="text-sm text-black/60">{tx('Reason:', 'وجہ:')} {note}</span>}
      {status !== 'approved' && <button type="button" onClick={onApprove} className="h-9 rounded-xl bg-ok px-4 text-sm font-semibold text-white">{tx('Approve', 'منظور کریں')}</button>}
    </div>
  );
}

function DocUpload({ kind, id, urls, run }: { kind: 'riders' | 'stores'; id: string; urls: string[]; run: Run }) {
  const [files, setFiles] = useState<File[]>([]);
  return (
    <div className="mt-3 rounded-xl border border-line p-3 md:col-span-2">
      <div className="mb-2 text-sm font-semibold">{tx('Documents (', 'دستاویزات (')}{urls.length})</div>
      <Docs urls={urls} />
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input aria-label={tx(`New documents ${kind}`, `نئی دستاویزات ${kind}`)} type="file" multiple accept="image/*,application/pdf" onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 4))} className="text-sm" />
        <button type="button" disabled={!files.length}
          onClick={() => run(tx(`${files.length} documents uploaded.`, `${files.length} دستاویزات لگ گئیں۔`), () => adminApi.uploadDocs(kind, id, files)).then(() => setFiles([]))}
          className="h-9 rounded-xl bg-plum px-4 text-sm font-semibold text-white disabled:opacity-40">{tx('Upload', 'اپ لوڈ کریں')}</button>
      </div>
    </div>
  );
}

function RiderForm({ p, run }: { p: Person; run: Run }) {
  const r = p.rider!;
  const { f, setF, input } = useForm({ vehicleType: r.vehicle_type, vehicleRegNo: r.vehicle_reg_no ?? '', drivingLicenseNo: r.driving_license_no ?? '', codLimit: String(r.cod_limit ?? '') });
  return (
    <Panel title={tx('Rider', 'رائیڈر')}>
      <Approve status={r.kyc_status} note={r.kyc_note} onApprove={() => run(tx('Rider approved. They will now get orders.', 'رائیڈر منظور ہو گیا۔ اب اسے آرڈر ملیں گے۔'), async () => {
        await adminApi.decide('rider', r.id, true); return adminApi.person(p.id);
      })} />
      <form className="grid gap-3 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); run(tx('Rider record saved.', 'رائیڈر کا ریکارڈ محفوظ ہو گیا۔'), () => adminApi.editRider(r.id, f)); }}>
        <label className="block text-sm font-semibold">{tx('Vehicle', 'سواری')}
          <select aria-label={tx('Vehicle', 'سواری')} value={f.vehicleType} onChange={(e) => setF((x) => ({ ...x, vehicleType: e.target.value }))} className={field}>
            <option value="motorbike">{tx('Motorbike', 'موٹر سائیکل')}</option><option value="bicycle">{tx('Bicycle', 'سائیکل')}</option><option value="car">{tx('Car', 'گاڑی')}</option>
          </select>
        </label>
        {input('vehicleRegNo', tx('Bike number', 'بائیک نمبر'))}{input('drivingLicenseNo', tx('License number', 'لائسنس نمبر'))}{input('codLimit', tx('Cash limit (Rs)', 'کیش حد (روپے)'), '5000')}
        <button className="h-11 rounded-xl bg-brand font-bold text-white md:col-span-2">{tx('Save', 'محفوظ کریں')}</button>
      </form>
      <div className="mt-3"><div className="mb-1 text-sm font-semibold">{tx('Payment account', 'ادائیگی کا اکاؤنٹ')}</div><BankBox kind="rider" id={r.id} bank={r.bank} /></div>
      <DocUpload kind="riders" id={r.id} urls={r.doc_urls} run={run} />
    </Panel>
  );
}

function StoreForm({ pid, s, run }: { pid: string; s: PersonStore; run: Run }) {
  const { f, setF, input } = useForm({
    storeName: s.store_name, licenseNo: s.license_or_reg_no ?? '', licenseExpiry: s.license_expiry?.slice(0, 10) ?? '', storePhone: s.store_phone ? local(s.store_phone) : '',
    address: s.address, lat: String(s.lat), lng: String(s.lng), serviceRadiusM: String(s.service_radius_m ?? ''), is24Hours: s.is_24_hours, hasOwnRiders: s.has_own_riders,
  });
  const save = () => run(tx('Pharmacy record saved.', 'فارمیسی کا ریکارڈ محفوظ ہو گیا۔'), () => adminApi.editStore(s.id, { ...f, lat: Number(f.lat), lng: Number(f.lng) }));
  return (
    <Panel title={tx(`Pharmacy: ${s.store_name}`, `فارمیسی: ${s.store_name}`)}
      right={<span className="flex items-center gap-2 text-sm font-semibold">{s.is_open ? tx('Shop open', 'دکان کھلی') : tx('Shop closed', 'دکان بند')}
        <Toggle label={tx('Shop open', 'دکان کھلی')} on={s.is_open} onChange={(v) => run(v ? tx('Shop opened. Prescriptions will now come in.', 'دکان کھول دی۔ اب نسخے آئیں گے۔') : tx('Shop closed.', 'دکان بند کر دی۔'), () => adminApi.editStore(s.id, { isOpen: v }))} />
      </span>}>
      <Approve status={s.kyc_status} note={s.kyc_note} onApprove={() => run(tx('Pharmacy approved.', 'فارمیسی منظور ہو گئی۔'), async () => {
        await adminApi.decide('store', s.id, true); return adminApi.person(pid);
      })} />
      <form className="grid gap-3 md:grid-cols-2" onSubmit={(e) => { e.preventDefault(); save(); }}>
        {input('storeName', tx('Pharmacy name', 'فارمیسی کا نام'))}{input('licenseNo', tx('Drug Sale License', 'ڈرگ سیل لائسنس'))}
        {input('licenseExpiry', tx('License expiry', 'لائسنس کی میعاد'), 'YYYY-MM-DD')}{input('storePhone', tx('Shop number', 'دکان کا نمبر'))}
        {input('address', tx('Address', 'پتہ'))}{input('serviceRadiusM', tx('Delivery radius (metres)', 'ڈیلیوری دائرہ (میٹر)'), '5000')}
        <LocationPicker lat={f.lat} lng={f.lng} set={(lat, lng) => setF((x) => ({ ...x, lat, lng }))} />
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.is24Hours} onChange={(e) => setF((x) => ({ ...x, is24Hours: e.target.checked }))} /> {tx('24 hours', '24 گھنٹے')}</label>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.hasOwnRiders} onChange={(e) => setF((x) => ({ ...x, hasOwnRiders: e.target.checked }))} /> {tx('Own riders', 'اپنے رائیڈرز')}</label>
        <button className="h-11 rounded-xl bg-brand font-bold text-white md:col-span-2">{tx('Save', 'محفوظ کریں')}</button>
      </form>
      <div className="mt-3"><div className="mb-1 text-sm font-semibold">{tx('Payment account', 'ادائیگی کا اکاؤنٹ')}{s.whatsapp_phone ? tx(`· WhatsApp ${s.whatsapp_phone}`, `· واٹس ایپ ${s.whatsapp_phone}`) : ''}{s.ntn_no ? ` · NTN ${s.ntn_no}` : ''}{s.timings_text ? ` · ${s.timings_text}` : ''}</div><BankBox kind="store" id={s.id} bank={s.bank} /></div>
      <DocUpload kind="stores" id={s.id} urls={s.doc_urls} run={run} />
    </Panel>
  );
}

function AddressBox({ p, run }: { p: Person; run: Run }) {
  const { f, setF, input } = useForm({ addressLine: '', landmark: '', label: 'Home', lat: '', lng: '' });
  return (
    <Panel title={tx(`Addresses (${p.addresses.length})`, `پتے (${p.addresses.length})`)}>
      <ul className="space-y-2">
        {p.addresses.map((a) => (
          <li key={a.id} className="rounded-xl border border-line p-2">
            <b>{a.label}</b>{a.is_default && <span className="ml-2"><Pill tone="ok">{tx('Default', 'پہلا')}</Pill></span>} · {a.address_line}{a.landmark ? ` (${a.landmark})` : ''} ·{' '}
            <a className="underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${a.lat},${a.lng}`}>{tx('map', 'نقشہ')}</a>
          </li>
        ))}
      </ul>
      <form className="mt-3 grid gap-3 md:grid-cols-3" onSubmit={(e) => {
        e.preventDefault();
        if (!f.lat || !f.lng) return;
        run(tx('New address saved.', 'نیا پتہ محفوظ ہو گیا۔'), () => adminApi.editPerson(p.id, { address: { ...f, lat: Number(f.lat), lng: Number(f.lng) } }))
          .then(() => setF({ addressLine: '', landmark: '', label: 'Home', lat: '', lng: '' }));
      }}>
        {input('addressLine', tx('New address', 'نیا پتہ'), tx('House 12, Street 4, Gulgasht', 'مکان 12، گلی 4، گلگشت'))}{input('landmark', tx('Landmark', 'نشانی'))}{input('label', tx('Name', 'نام'), tx('Home / Office', 'گھر / دفتر'))}
        <LocationPicker lat={f.lat} lng={f.lng} set={(lat, lng) => setF((x) => ({ ...x, lat, lng }))} />
        <button disabled={!f.addressLine || !f.lat} className="h-11 rounded-xl bg-brand font-bold text-white disabled:opacity-40 md:col-span-3">{tx('Add address', 'پتہ شامل کریں')}</button>
      </form>
    </Panel>
  );
}
