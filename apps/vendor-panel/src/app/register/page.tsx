'use client';
import { useCallback, useEffect, useState } from 'react';
import { ApiError } from '@/lib/api';
import { getMe, homeFor, workAs, type Me, type MyStore } from '@/lib/me';
import { getSession, setSession } from '@/lib/session';
import { getSocket } from '@/lib/socket';
import { BANK_EMPTY, BankSection, OWNER_EMPTY, OwnerMore, type Form } from '@/components/RegFields';
import { lang, tx } from '@/lib/lang';
import { LangSwitch } from '@/components/Lang';
import { TermsBox } from '@/components/Terms';

const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/v1';

/** Well-known Multan areas (approximate centre points) so the owner can pick without a map. */
const AREAS: [string, number, number][] = [
  ['Gulgasht Colony', 30.2170, 71.4830],
  ['Bosan Road', 30.2280, 71.4890],
  ['Shah Rukn-e-Alam Colony', 30.2050, 71.4950],
  ['Nishtar Road / Nishtar Hospital', 30.2040, 71.4470],
  ['Ghanta Ghar / Hussain Agahi', 30.1975, 71.4690],
  ['Cantt', 30.1830, 71.4400],
  ['Mumtazabad', 30.1680, 71.4930],
  ['New Multan', 30.2140, 71.4560],
  ['Model Town', 30.2240, 71.4700],
  ['BZU / Zakariya Town', 30.2600, 71.5110],
];

const EMPTY: Form = { ...OWNER_EMPTY, ...BANK_EMPTY,
  storeName: '', ownerName: '', ownerCnic: '', licenseNo: '', licenseExpiry: '', storePhone: '', address: '', lat: '', lng: '',
  is24Hours: false, hasOwnRiders: false, ownerIsPharmacist: true, pharmacistName: '', pharmacistPhone: '', pharmacistRegNo: '',
};

/** Pharmacy sign-up form, and the waiting / rejected / approved status of an application. */
export default function RegisterPage() {
  const [me, setMe] = useState<Me | null>(null);
  const [f, setF] = useState<Form>(EMPTY);
  const [files, setFiles] = useState<File[]>([]);
  const [err, setErr] = useState<{ msg: string; field?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [termsV, setTermsV] = useState<number | null>(null);

  const load = useCallback(async () => {
    try { setMe(await getMe()); } catch (e) { setErr({ msg: (e as Error).message }); }
  }, []);

  useEffect(() => {
    const s = getSession();
    if (!s) { window.location.href = '/login/'; return; }
    load();
    const sock = getSocket(s.accessToken);
    const onDecision = () => load();
    sock.on('kyc.decision', onDecision);
    const t = setInterval(load, 15000);
    return () => { sock.off('kyc.decision', onDecision); clearInterval(t); };
  }, [load]);

  // The business this tab is working as (a login with several businesses picked it on the list); else the newest one.
  const sid = typeof window === 'undefined' ? '' : getSession()?.storeId;
  const store: MyStore | undefined = me?.stores.find((x) => x.id === sid) ?? me?.stores[me.stores.length - 1];
  useEffect(() => {
    // The CNIC comes back masked: never put it in the form. An owner who already gave it may leave the box empty.
    if (me && !f.ownerName) setF((x) => ({ ...x, ownerName: me.full_name ?? '', ownerFatherName: me.father_name ?? '',
      ownerAltPhone: me.alt_phone ?? '', whatsappPhone: me.whatsapp_phone ?? '' }));
  }, [me, f.ownerName]);

  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setF((x) => ({ ...x, [k]: e.target.type === 'checkbox' ? (e.target as HTMLInputElement).checked : e.target.value }));

  function gps() {
    navigator.geolocation?.getCurrentPosition(
      (p) => setF((x) => ({ ...x, lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) })),
      () => setErr({ msg: tx('GPS not found. Choose an area below.', 'GPS نہیں ملا۔ نیچے علاقہ چنیں۔') }), { enableHighAccuracy: true, timeout: 10000 });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!f.lat || !f.lng) return setErr({ msg: tx('Choose the store\'s location (area or GPS).', 'اسٹور کی جگہ چنیں (علاقہ یا GPS)۔'), field: 'lat' });
    if (!termsV) return setErr({ msg: tx('Read the terms and tick the box to accept them.', 'شرائط پڑھیں اور منظوری کے خانے پر نشان لگائیں۔'), field: 'acceptTerms' });
    setBusy(true); setErr(null);
    try {
      const fd = new FormData();
      for (const [k, v] of Object.entries(f)) fd.append(k, String(v));
      fd.append('acceptTerms', 'true');
      fd.append('termsVersion', String(termsV));
      files.slice(0, 4).forEach((file) => fd.append('docs', file));
      const s = getSession()!;
      const res = await fetch(BASE + '/register/store', { method: 'POST', headers: { authorization: `Bearer ${s.accessToken}`, 'x-lang': lang() }, body: fd });
      const body = await res.json();
      if (!res.ok) throw new ApiError(res.status, body);
      setSession({ ...s, accessToken: body.accessToken, refreshToken: body.refreshToken, storeId: body.storeId,
        isPharmacist: !!body.user.pharmacistStoreIds?.includes(body.storeId) });
      setShowForm(false);
      await load();
    } catch (e) {
      const b = (e as ApiError).body as { message?: string; field?: string } | undefined;
      setErr({ msg: b?.message ?? (e as Error).message, field: b?.field });
    } finally { setBusy(false); }
  }

  function openPanel() {
    if (store && me) workAs(store, me.stores.length);
    window.location.href = homeFor(store?.vertical_kind ?? 'rx');
  }

  const status = store?.kyc_status;
  const formVisible = !store || showForm || (status === 'rejected' && showForm);
  const input = (k: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block text-sm font-semibold">{label}
      <input value={String(f[k] ?? '')} onChange={set(k)} {...props}
        className={`mt-1 h-11 w-full rounded-xl border px-3 text-base font-normal ${err?.field === k ? 'border-red-500' : 'border-line'}`} />
    </label>
  );
  const check = (k: string, label: string) => (
    <label className="flex items-center gap-2 text-[15px]"><input type="checkbox" checked={!!f[k]} onChange={set(k)} className="h-5 w-5" />{label}</label>
  );

  return (
    <main className="min-h-screen bg-screen p-4">
      <div className="mx-auto max-w-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div><div className="text-2xl font-extrabold tracking-tight text-brand">SAB KUCH</div><div className="text-black/60">{tx('Pharmacy registration', 'فارمیسی رجسٹریشن')}</div></div><LangSwitch className="text-plum" />
          <button className="text-sm underline" onClick={() => { setSession(null); window.location.href = '/login/'; }}>{tx('Log out', 'لاگ آؤٹ')}</button>
        </div>

        {store && !formVisible && (
          <div className="rounded-2xl bg-white p-5 shadow-sm">
            <div className="text-lg font-bold">{store.store_name}</div>
            <div className="text-black/60">{store.address}</div>
            {status === 'pending' && (
              <p className="mt-4 rounded-xl bg-warnbg p-3">{tx('⏳ Application submitted. The admin is checking your documents. This page will change by itself once approved.', '⏳ درخواست جمع ہے۔ ایڈمن آپ کے کاغذات چیک کر رہا ہے۔ منظوری ہوتے ہی یہ صفحہ خود بدل جائے گا۔')}</p>
            )}
            {status === 'rejected' && (
              <>
                <p className="mt-4 rounded-xl bg-red-50 p-3 text-red-800">{tx('The application was not approved. Reason:', 'درخواست منظور نہیں ہوئی۔ وجہ:')} <b>{store.kyc_note ?? '-'}</b></p>
                <button className="mt-3 h-11 rounded-xl bg-brand px-5 font-bold text-white" onClick={() => setShowForm(true)}>{tx('Fix and send again', 'ٹھیک کر کے دوبارہ بھیجیں')}</button>
              </>
            )}
            {status === 'approved' && (
              <>
                <p className="mt-4 rounded-xl bg-okbg p-3 text-ok">{tx('✅ Congratulations!', '✅ مبارک!')} {store.vertical_kind && store.vertical_kind !== 'rx' ? tx('Your business is approved.', 'آپ کا کاروبار منظور ہو گیا۔') : tx('Your pharmacy is approved.', 'آپ کی فارمیسی منظور ہو گئی۔')}</p>
                <button className="mt-3 h-11 rounded-xl bg-brand px-5 font-bold text-white" onClick={openPanel}>{tx('Open panel', 'پینل کھولیں')}</button>
              </>
            )}
          </div>
        )}

        {formVisible && (
          <form onSubmit={submit} className="space-y-3 rounded-2xl bg-white p-5 shadow-sm">
            {!store && (
              <a href="/register/business/" className="block rounded-xl border-2 border-brand/30 bg-brand/5 p-3 font-semibold text-brand">
                {tx('Not a pharmacy? Register a shop, wholesale or service (plumber, electrician, painter …) here →', 'فارمیسی نہیں؟ دکان، ہول سیل یا سروس (پلمبر، الیکٹریشن، پینٹر …) کے لیے یہاں رجسٹر کریں ←')}
              </a>
            )}
            <p className="text-black/70">{tx('Fill in the pharmacy form. The admin will check and approve it, then you\'ll start getting nearby prescriptions.', 'فارمیسی کا فارم بھریں۔ ایڈمن چیک کر کے منظور کرے گا، پھر قریب کے نسخے آپ کو ملنے لگیں گے۔')}</p>
            <h2 className="pt-2 font-bold">{tx('Store', 'اسٹور')}</h2>
            {input('storeName', tx('Store name *', 'اسٹور کا نام *'), { placeholder: 'Al-Shifa Pharmacy' })}
            {input('licenseNo', tx('Drug Sale License number *', 'ڈرگ سیل لائسنس نمبر *'))}
            {input('licenseExpiry', tx('License expiry', 'لائسنس کی ایکسپائری'), { type: 'date' })}
            {input('storePhone', tx('Store phone', 'اسٹور کا فون'), { inputMode: 'tel', placeholder: '03xx xxxxxxx' })}
            {input('address', tx('Store address *', 'اسٹور کا پتہ *'), { placeholder: 'Shop 7, Chowk Kumharanwala, Multan' })}
            <div className="rounded-xl bg-screen p-3">
              <div className="text-sm font-semibold">{tx('Store location (on the map) *', 'اسٹور کی جگہ (نقشے پر) *')}</div>
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" onClick={gps} className="h-10 rounded-lg bg-plum px-3 text-sm font-semibold text-white">{tx('📍 My current location', '📍 میری موجودہ جگہ')}</button>
                <select className="h-10 rounded-lg border border-line px-2 text-sm" value=""
                  onChange={(e) => { const a = AREAS[Number(e.target.value)]; if (a) setF((x) => ({ ...x, lat: String(a[1]), lng: String(a[2]) })); }}>
                  <option value="">{tx('…or choose an area', '…یا علاقہ چنیں')}</option>
                  {AREAS.map((a, i) => <option key={a[0]} value={i}>{a[0]}</option>)}
                </select>
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">{input('lat', 'Latitude', { inputMode: 'decimal' })}{input('lng', 'Longitude', { inputMode: 'decimal' })}</div>
              {f.lat && f.lng && <a className="mt-1 inline-block text-sm underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${f.lat},${f.lng}`}>{tx('Check on Google Maps', 'گوگل میپس پر چیک کریں')}</a>}
            </div>
            {check('is24Hours', tx('Open 24 hours', '24 گھنٹے کھلا'))}
            {check('hasOwnRiders', tx('We have our own delivery riders', 'ہمارے اپنے ڈیلیوری رائیڈر ہیں'))}
            <h2 className="pt-2 font-bold">{tx('Owner', 'مالک')}</h2>
            {input('ownerName', tx('Owner\'s name *', 'مالک کا نام *'))}
            {input('ownerCnic', me?.has_cnic ? tx(`Owner's CNIC (given earlier: ${me.cnic}; can be left empty)`, `مالک کا شناختی کارڈ (پہلے دیا ہوا: ${me.cnic}؛ خالی چھوڑ سکتے ہیں)`) : tx('Owner\'s CNIC *', 'مالک کا شناختی کارڈ *'), { placeholder: '36302-1234567-1', inputMode: 'numeric' })}
            <OwnerMore f={f} setF={setF} errField={err?.field} />
            <h2 className="pt-2 font-bold">{tx('Pharmacist', 'فارماسسٹ')}</h2>
            {check('ownerIsPharmacist', tx('I am a registered pharmacist myself', 'میں خود رجسٹرڈ فارماسسٹ ہوں'))}
            {!f.ownerIsPharmacist && <>{input('pharmacistName', tx('Pharmacist\'s name', 'فارماسسٹ کا نام'))}{input('pharmacistPhone', tx('Pharmacist\'s mobile *', 'فارماسسٹ کا موبائل *'), { inputMode: 'tel' })}</>}
            {input('pharmacistRegNo', tx('Pharmacy Council registration number *', 'فارمیسی کونسل رجسٹریشن نمبر *'), { placeholder: 'PPC-12345' })}
            <BankSection f={f} setF={setF} errField={err?.field} />
            <label className="block text-sm font-semibold">{tx('Documents (license, CNIC both sides, shop photo) — up to 4', 'کاغذات (لائسنس، شناختی کارڈ دونوں طرف، دکان کی تصویر) — 4 تک')}
              <input type="file" accept="image/*,application/pdf" multiple onChange={(e) => setFiles(Array.from(e.target.files ?? []))} className="mt-1 block w-full text-sm" />
            </label>
            <TermsBox onChange={setTermsV} />
            {err && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{err.msg}</p>}
            <button disabled={busy || !termsV} className="h-12 w-full rounded-xl bg-brand font-bold text-white disabled:opacity-50">{busy ? tx('Sending…', 'بھیج رہے ہیں…') : tx('Send application', 'درخواست بھیجیں')}</button>
          </form>
        )}
        {!formVisible && err && <p className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{err.msg}</p>}
      </div>
    </main>
  );
}
