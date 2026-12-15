'use client';
import { useEffect, useMemo, useState } from 'react';
import { ApiError } from '@/lib/api';
import { getSession, setSession } from '@/lib/session';
import { getMe, type Me } from '@/lib/me';
import { BANK_EMPTY, BankSection, OWNER_EMPTY, OwnerMore, type Form } from '@/components/RegFields';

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

  useEffect(() => {
    if (!getSession()) { window.location.href = '/login/'; return; }
    getMe().then((m) => {
      setMe(m);
      // The CNIC comes back masked, so it is never copied into the form.
      setF((x) => ({ ...x, ownerName: x.ownerName || (m.full_name ?? ''), ownerFatherName: x.ownerFatherName || (m.father_name ?? ''),
        ownerAltPhone: x.ownerAltPhone || (m.alt_phone ?? ''), whatsappPhone: x.whatsappPhone || (m.whatsapp_phone ?? '') }));
    }).catch(() => undefined);
    fetch(`${BASE}/business-types?cityId=1&forRegistration=1`).then((r) => r.json())
      .then((x: BType[]) => setTypes(x.filter((t) => t.kind !== 'rx'))).catch(() => setErr({ msg: 'Qismein load nahi hui. Internet check karein.' }));
  }, []);
  const t = useMemo(() => types.find((x) => x.id === typeId), [types, typeId]);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: e.target.value }));

  function gps() {
    navigator.geolocation?.getCurrentPosition(
      (p) => setF((x) => ({ ...x, lat: p.coords.latitude.toFixed(6), lng: p.coords.longitude.toFixed(6) })),
      () => setErr({ msg: 'GPS nahi mila. Neeche ilaqa chunein.' }), { enableHighAccuracy: true, timeout: 10000 });
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!t) return setErr({ msg: 'Pehle karobar ki qisam chunein.' });
    if (!f.lat || !f.lng) return setErr({ msg: 'Jagah chunein (ilaqa ya GPS).', field: 'lat' });
    setBusy(true); setErr(null);
    try {
      const fd = new FormData();
      fd.append('typeId', String(t.id));
      for (const [k, v] of Object.entries(f)) if (v !== '') fd.append(k, String(v));
      fd.append('categoryIds', catIds.join(','));
      fd.append('hasOwnRiders', String(ownRiders));
      files.slice(0, 4).forEach((file) => fd.append('docs', file));
      const s = getSession()!;
      const res = await fetch(BASE + '/register/business', { method: 'POST', headers: { authorization: `Bearer ${s.accessToken}` }, body: fd });
      const body = await res.json();
      if (!res.ok) throw new ApiError(res.status, body);
      setSession({ ...s, accessToken: body.accessToken, refreshToken: body.refreshToken, storeId: body.storeId, isPharmacist: false });
      localStorage.setItem('sab_vendor_kind', t.kind);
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
          <div><div className="text-2xl font-extrabold tracking-tight text-brand">SAB KUCH</div><div className="text-black/60">Karobar registration</div></div>
          <a className="text-sm underline" href="/register/">Pharmacy ka form</a>
        </div>
        <form onSubmit={submit} className="space-y-4 rounded-2xl bg-white p-5 shadow-sm">
          <div>
            <h2 className="font-bold">Aap ka karobar kis qisam ka hai?</h2>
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
                  <h2 className="font-bold">{t.kind === 'service' ? 'Aap kya kya kaam karte hain?' : 'Aap kya bechte hain?'}</h2>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {t.categories.map((c) => {
                      const on = catIds.includes(c.id);
                      return <button type="button" key={c.id} onClick={() => setCatIds(on ? catIds.filter((x) => x !== c.id) : [...catIds, c.id])}
                        className={`rounded-full border px-3 py-1.5 ${on ? 'border-plum bg-plum text-white' : 'border-line'}`}>{c.name}</button>;
                    })}
                  </div>
                </div>
              )}
              <h2 className="pt-2 font-bold">Karobar</h2>
              {input('businessName', 'Karobar ka naam *', { placeholder: t.kind === 'service' ? 'Akram Plumbing Services' : 'Usman Karyana Store' })}
              {input('businessPhone', 'Karobar ka phone (agar alag ho)', { inputMode: 'tel', placeholder: '03xx xxxxxxx' })}
              {input('address', t.kind === 'service' ? 'Aap ka pata / dukaan *' : 'Dukaan ka pata *')}
              <div className="rounded-xl bg-screen p-3">
                <div className="text-sm font-semibold">Jagah *</div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" onClick={gps} className="h-10 rounded-lg bg-plum px-3 text-sm font-semibold text-white">📍 Meri mojooda jagah</button>
                  <select className="h-10 rounded-lg border border-line px-2 text-sm" value=""
                    onChange={(e) => { const a = AREAS[Number(e.target.value)]; if (a) setF((x) => ({ ...x, lat: String(a[1]), lng: String(a[2]) })); }}>
                    <option value="">…ya ilaqa chunein</option>{AREAS.map((a, i) => <option key={a[0]} value={i}>{a[0]}</option>)}
                  </select>
                </div>
                {f.lat && f.lng && <p className="mt-2 text-sm text-black/60">{f.lat}, {f.lng}</p>}
              </div>
              {t.kind === 'service' && input('visitFee', `Aap ki visit fee (Rs) · khali = Rs ${Number(t.visit_fee)}`, { inputMode: 'numeric' })}
              {t.kind === 'shop' && <label className="flex items-center gap-2 text-[15px]"><input type="checkbox" checked={ownRiders} onChange={(e) => setOwnRiders(e.target.checked)} className="h-5 w-5" />Hamare apne delivery wale hain</label>}
              {input('websiteUrl', 'Apni website (agar ho)', { placeholder: 'https://' })}
              <label className="block text-sm font-semibold">Thori tafseel
                <textarea value={String(f.description)} onChange={set('description')} className="mt-1 min-h-20 w-full rounded-xl border border-line p-3 text-base font-normal" placeholder="Jaise: 10 saal ka tajurba, Sunday bhi kaam" />
              </label>
              <h2 className="pt-2 font-bold">Malik</h2>
              {input('ownerName', 'Malik ka naam *')}
              {input('ownerCnic', me?.has_cnic ? `Malik ka CNIC (pehle diya hua: ${me.cnic}; khaali chhor sakte hain)` : 'Malik ka CNIC *', { placeholder: '36302-1234567-1', inputMode: 'numeric' })}
              <OwnerMore f={f} setF={setF} errField={err?.field} />
              {input('regNo', 'Trade licence / registration number (agar ho)')}
              <BankSection f={f} setF={setF} errField={err?.field} />
              <label className="block text-sm font-semibold">Documents (CNIC dono taraf, dukaan ki photo) — 4 tak
                <input type="file" accept="image/*,application/pdf" multiple onChange={(e) => setFiles(Array.from(e.target.files ?? []))} className="mt-1 block w-full text-sm" />
              </label>
            </>
          )}
          {err && <p className="rounded-lg bg-red-50 p-2 text-sm text-red-700">{err.msg}</p>}
          <button disabled={busy || !t} className="h-12 w-full rounded-xl bg-brand font-bold text-white disabled:opacity-50">{busy ? 'Bhej rahe hain…' : 'Darkhwast bhejein'}</button>
        </form>
      </div>
    </main>
  );
}
