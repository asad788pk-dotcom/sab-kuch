'use client';
import { useEffect, useMemo, useState } from 'react';
import { ApiError } from '@/lib/api';
import { getSession, setSession } from '@/lib/session';
import { getMe, type Me } from '@/lib/me';
import { BANK_EMPTY, BankSection, OWNER_EMPTY, OwnerMore, type Form } from '@/components/RegFields';
import { lang, tx } from '@/lib/lang';
import { LangSwitch } from '@/components/Lang';
import { TermsBox } from '@/components/Terms';

const BASE = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/v1';
const AREAS: [string, number, number][] = [
  ['Gulgasht Colony', 30.2170, 71.4830], ['Bosan Road', 30.2280, 71.4890], ['Shah Rukn-e-Alam Colony', 30.2050, 71.4950],
  ['Nishtar Road', 30.2040, 71.4470], ['Ghanta Ghar / Hussain Agahi', 30.1975, 71.4690], ['Cantt', 30.1830, 71.4400],
  ['Mumtazabad', 30.1680, 71.4930], ['New Multan', 30.2140, 71.4560], ['Model Town', 30.2240, 71.4700], ['BZU / Zakariya Town', 30.2600, 71.5110],
];
interface Cat { id: number; name: string; name_ur: string | null }
interface BType { id: number; slug: string; name: string; name_ur: string | null; kind: 'rx' | 'shop' | 'service'; tagline: string | null; color: string | null; provider_label: string | null; visit_fee: string | number; categories: Cat[] }

/** Sign-up for any business that is not a pharmacy: shop, wholesaler, plumber, electrician, painter … (types come from the admin). */
export default function BusinessRegisterPage() {
  const [types, setTypes] = useState<BType[]>([]);
  const [typeId, setTypeId] = useState<number | null>(null);
  const [f, setF] = useState<Form>({ businessName: '', ownerName: '', ownerCnic: '', businessPhone: '', regNo: '', address: '', lat: '', lng: '', description: '', visitFee: '', websiteUrl: '',
    ...OWNER_EMPTY, ...BANK_EMPTY });
  const [me, setMe] = useState<Me | null>(null);
  const [catIds, setCatIds] = useState<number[]>([]);
  const [ownRiders, setOwnRiders] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const [err, setErr] = useState<{ msg: string; field?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [termsV, setTermsV] = useState<number | null>(null);

  useEffect(() => {
    if (!getSession()) { window.location.href = '/login/'; return; }
    getMe().then((m) => {
      setMe(m);
      // The CNIC comes back masked, so it is never copied into the form.
      setF((x) => ({ ...x, ownerName: x.ownerName || (m.full_name ?? ''), ownerFatherName: x.ownerFatherName || (m.father_name ?? ''),
        ownerAltPhone: x.ownerAltPhone || (m.alt_phone ?? ''), whatsappPhone: x.whatsappPhone || (m.whatsapp_phone ?? '') }));
    }).catch(() => undefined);
    fetch(`${BASE}/business-types?cityId=1&forRegistration=1`, { headers: { 'x-lang': lang() } }).then((r) => r.json())
      .then((x: BType[]) => setTypes(x.filter((t) => t.kind !== 'rx'))).catch(() => setErr({ msg: tx('Categories did not load. Check the internet.', 'قسمیں لوڈ نہیں ہوئیں۔ انٹرنیٹ چیک کریں۔') }));
  }, []);
  const t = useMemo(() => types.find((x) => x.id === typeId), [types, typeId]);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  function gps() {
    navigator.geolocation?.getCurrentPosition(
      (p) => setF((x) => ({ ...x, lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) })),
      () => setErr({ msg: tx('GPS not found. Choose an area below.', 'GPS نہیں ملا۔ نیچے علاقہ چنیں۔') }), { enableHighAccuracy: true, timeout: 10000 });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!t) return setErr({ msg: tx('First choose the type of business.', 'پہلے کاروبار کی قسم چنیں۔') });
    if (!f.lat || !f.lng) return setErr({ msg: tx('Choose the location (area or GPS).', 'جگہ چنیں (علاقہ یا GPS)۔'), field: 'lat' });
    if (!termsV) return setErr({ msg: tx('Read the terms and tick the box to accept them.', 'شرائط پڑھیں اور منظوری کے خانے پر نشان لگائیں۔'), field: 'acceptTerms' });
    setBusy(true); setErr(null);
    try {
      const fd = new FormData();
      fd.append('typeId', String(t.id));
      for (const [k, v] of Object.entries(f)) if (v !== '') fd.append(k, String(v));
      fd.append('categoryIds', catIds.join(','));
      fd.append('hasOwnRiders', String(ownRiders));
      fd.append('acceptTerms', 'true');
      fd.append('termsVersion', String(termsV));
      files.slice(0, 4).forEach((file) => fd.append('docs', file));
      const s = getSession()!;
      const res = await fetch(BASE + '/register/business', { method: 'POST', headers: { authorization: `Bearer ${s.accessToken}`, 'x-lang': lang() }, body: fd });
      const body = await res.json();
      if (!res.ok) throw new ApiError(res.status, body);
      setSession({ ...s, accessToken: body.accessToken, refreshToken: body.refreshToken, storeId: body.storeId, isPharmacist: false,
        kind: t.kind, storeName: undefined, typeName: undefined });
      window.location.href = '/register/';
    } catch (e) {
      const b = (e as ApiError).body as { message?: string; field?: string } | undefined;
      setErr({ msg: b?.message ?? (e as Error).message, field: b?.field });
    } finally { setBusy(false); }
  }

  const input = (k: string, label: string, props: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <label className="block text-sm font-semibold">{label}
      <input value={String(f[k] ?? '')} onChange={set(k)} {...props} className={`mt-1 h-11 w-full rounded-xl border px-3 text-base font-normal ${err?.field === k ? 'border-red-500' : 'border-line'}`} />
    </label>
  );

  return (
    <main className="min-h-screen bg-screen p-4">
      <div className="mx-auto max-w-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div><div className="text-2xl font-extrabold tracking-tight text-brand">SAB KUCH</div><div className="text-black/60">{tx('Business registration', 'کاروبار رجسٹریشن')}</div></div><LangSwitch className="text-plum" />
          <a className="text-sm underline" href="/register/">{tx('Pharmacy form', 'فارمیسی کا فارم')}</a>
        </div>
        <form onSubmit={submit} className="space-y-4 rounded-2xl bg-white p-5 shadow-sm">
          <div>
            <h2 className="font-bold">{tx('What type of business do you have?', 'آپ کا کاروبار کس قسم کا ہے؟')}</h2>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              {types.map((x) => (
                <button type="button" key={x.id} onClick={() => { setTypeId(x.id); setCatIds([]); }}
                  className={`rounded-xl border-2 p-3 text-left ${typeId === x.id ? 'border-brand bg-brand/5' : 'border-line'}`}>
                  <span className="flex items-center gap-2"><span className="h-3 w-3 rounded-full" style={{ background: x.color ?? '#999' }} />
                    <span className="font-bold">{x.name}</span>{x.name_ur && <span dir="rtl" className="text-black/55">{x.name_ur}</span>}</span>
                  {x.tagline && <span className="mt-1 block text-sm text-black/55">{x.tagline}</span>}
                </button>
              ))}
            </div>
          </div>
          {t && (
            <>
              {t.categories.length > 0 && (
                <div>
                  <h2 className="font-bold">{t.kind === 'service' ? tx('What work do you do?', 'آپ کیا کیا کام کرتے ہیں؟') : tx('What do you sell?', 'آپ کیا بیچتے ہیں؟')}</h2>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {t.categories.map((c) => {
                      const on = catIds.includes(c.id);
                      return <button type="button" key={c.id} onClick={() => setCatIds(on ? catIds.filter((x) => x !== c.id) : [...catIds, c.id])}
                        className={`rounded-full border px-3 py-1.5 ${on ? 'border-plum bg-plum text-white' : 'border-line'}`}>{c.name}</button>;
                    })}
                  </div>
                </div>
              )}
              <h2 className="pt-2 font-bold">{tx('Business', 'کاروبار')}</h2>
              {input('businessName', tx('Business name *', 'کاروبار کا نام *'), { placeholder: t.kind === 'service' ? 'Akram Plumbing Services' : 'Usman Karyana Store' })}
              {input('businessPhone', tx('Business phone (if different)', 'کاروبار کا فون (اگر الگ ہو)'), { inputMode: 'tel', placeholder: '03xx xxxxxxx' })}
              {input('address', t.kind === 'service' ? tx('Your address / shop *', 'آپ کا پتہ / دکان *') : tx('Shop address *', 'دکان کا پتہ *'))}
              <div className="rounded-xl bg-screen p-3">
                <div className="text-sm font-semibold">{tx('Location *', 'جگہ *')}</div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" onClick={gps} className="h-10 rounded-lg bg-plum px-3 text-sm font-semibold text-white">{tx('📍 My current location', '📍 میری موجودہ جگہ')}</button>
                  <select className="h-10 rounded-lg border border-line px-2 text-sm" value=""
                    onChange={(e) => { const a = AREAS[Number(e.target.value)]; if (a) setF((x) => ({ ...x, lat: String(a[1]), lng: String(a[2]) })); }}>
                    <option value="">{tx('…or choose an area', '…یا علاقہ چنیں')}</option>{AREAS.map((a, i) => <option key={a[0]} value={i}>{a[0]}</option>)}
                  </select>
                </div>
                {f.lat && f.lng && <p className="mt-2 text-sm text-black/60">{f.lat}, {f.lng}</p>}
              </div>
              {t.kind === 'service' && input('visitFee', tx(`Your visit fee (Rs) · empty = Rs ${Number(t.visit_fee)}`, `آپ کی وزٹ فیس (روپے) · خالی = ${Number(t.visit_fee)} روپے`), { inputMode: 'numeric' })}
              {t.kind === 'shop' && <label className="flex items-center gap-2 text-[15px]"><input type="checkbox" checked={ownRiders} onChange={(e) => setOwnRiders(e.target.checked)} className="h-5 w-5" />{tx('We have our own delivery staff', 'ہمارے اپنے ڈیلیوری والے ہیں')}</label>}
              {input('websiteUrl', tx('Your website (if any)', 'اپنی ویب سائٹ (اگر ہو)'), { placeholder: 'https://' })}
              <label className="block text-sm font-semibold">{tx('A few details', 'تھوڑی تفصیل')}
                <textarea value={String(f.description)} onChange={set('description')} className="mt-1 min-h-20 w-full rounded-xl border border-line p-3 text-base font-normal" placeholder={tx('e.g. 10 years\' experience, also work on Sundays', 'جیسے: 10 سال کا تجربہ، اتوار بھی کام')} />
              </label>
              <h2 className="pt-2 font-bold">{tx('Owner', 'مالک')}</h2>
              {input('ownerName', tx('Owner\'s name *', 'مالک کا نام *'))}
              {input('ownerCnic', me?.has_cnic ? tx(`Owner's CNIC (given earlier: ${me.cnic}; can be left empty)`, `مالک کا شناختی کارڈ (پہلے دیا ہوا: ${me.cnic}؛ خالی چھوڑ سکتے ہیں)`) : tx('Owner\'s CNIC *', 'مالک کا شناختی کارڈ *'), { placeholder: '36302-1234567-1', inputMode: 'numeric' })}
              <OwnerMore f={f} setF={setF} errField={err?.field} />
              {input('regNo', tx('Trade licence / registration number (if any)', 'ٹریڈ لائسنس / رجسٹریشن نمبر (اگر ہو)'))}
              <BankSection f={f} setF={setF} errField={err?.field} />
              <label className="block text-sm font-semibold">{tx('Documents (CNIC both sides, shop photo) — up to 4', 'کاغذات (شناختی کارڈ دونوں طرف، دکان کی تصویر) — 4 تک')}
                <input type="file" accept="image/*,application/pdf" multiple onChange={(e) => setFiles(Array.from(e.target.files ?? []))} className="mt-1 block w-full text-sm" />
              </label>
              <TermsBox onChange={setTermsV} />
            </>
          )}
          {err && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{err.msg}</p>}
          <button disabled={busy || !t || !termsV} className="h-12 w-full rounded-xl bg-brand font-bold text-white disabled:opacity-50">{busy ? tx('Sending…', 'بھیج رہے ہیں…') : tx('Send application', 'درخواست بھیجیں')}</button>
        </form>
      </div>
    </main>
  );
}
