'use client';
import { useCallback, useEffect, useState } from 'react';
import { BulkImport } from '@/components/BulkImport';
import { ProductPhotos } from '@/components/ProductPhotos';
import { Shell } from '@/components/Shell';
import { DEMO } from '@/lib/api';
import { catalogApi, rs, UNIT_TYPES, type Category, type Product } from '@/lib/biz';
import { requireApprovedStore } from '@/lib/me';
import { getSession, setSession, type Session } from '@/lib/session';
import { tx } from '@/lib/lang';

type NewVariant = { label: string; unitType: string; unitValue: string; price: string; stock: string };
const blankVariant = (): NewVariant => ({ label: '', unitType: 'piece', unitValue: '1', price: '', stock: '10' });

/** Shop catalog: what customers can order. Add items one by one (photo, name, rate optional) or many at once (Excel, PDF,
 *  photos), change price, switch out-of-stock items off. An item without a rate shows to customers as "qeemat poochein". */
export default function CatalogPage() {
  const [session, setS] = useState<Session | null>(null);
  const [q, setQ] = useState('');
  const [products, setProducts] = useState<Product[] | null>(null);
  const [cats, setCats] = useState<Category[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [bulk, setBulk] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (DEMO) return;
    const s = getSession();
    if (!s) { window.location.href = '/login/'; return; }
    requireApprovedStore(['shop']).then((ok) => ok && setS(s));
  }, []);

  const load = useCallback(async () => {
    if (!session) return;
    try { const r = await catalogApi.list(session.storeId, q.trim() || undefined); setProducts(r.products); setCats(r.categories); setErr(null); }
    catch (e) { setErr((e as Error).message); }
  }, [session, q]);
  useEffect(() => { const t = setTimeout(load, 250); return () => clearTimeout(t); }, [load]);

  async function act(id: string, f: () => Promise<unknown>) {
    setBusy(id); setErr(null);
    try { await f(); await load(); } catch (e) { setErr((e as Error).message); } finally { setBusy(null); }
  }

  if (DEMO) return <main className="p-6"><h1 className="text-xl font-semibold">{tx('Catalog (not in demo)', 'کیٹلاگ (ڈیمو میں نہیں)')}</h1></main>;
  if (!session) return null;

  return (
    <Shell page="catalog" storeName={session.phone} onLogout={() => { setSession(null); window.location.href = '/login/'; }}>
      <main className="space-y-4 p-4 md:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-3xl font-extrabold tracking-tight">{tx('Catalog', 'کیٹلاگ')}</h1>
            <p className="text-black/60">{tx('Only items marked "In stock" here are shown to customers in the app.', 'جو سامان یہاں "موجود" ہے وہی کسٹمر کو ایپ میں نظر آتا ہے۔')}</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="h-11 rounded-xl border border-brand px-4 font-bold text-brand" onClick={() => setBulk(true)}>{tx('⇪ Many items (Excel, PDF, photos)', '⇪ بہت سا سامان (Excel، PDF، تصویریں)')}</button>
            <button className="h-11 rounded-xl bg-brand px-4 font-bold text-white" onClick={() => setAdding(true)}>{tx('+ New item', '+ نیا سامان')}</button>
          </div>
        </div>
        <input className="h-11 w-full max-w-md rounded-xl border border-line bg-white px-3" placeholder={tx('Search items', 'سامان ڈھونڈیں')} value={q} onChange={(e) => setQ(e.target.value)} />
        {err && <p className="rounded-xl bg-red-50 p-3 text-red-700">{err}</p>}
        {note && <p className="rounded-xl bg-green-50 p-3 text-green-800" role="status">{note}</p>}
        <div className="overflow-x-auto rounded-2xl border border-line bg-white">
          <table className="rtable w-full min-w-[760px] text-[15px]">
            <thead><tr className="text-left text-sm text-black/55">
              <th className="border-b border-line p-2">{tx('Item', 'سامان')}</th><th className="border-b border-line p-2">{tx('Photo', 'تصویر')}</th><th className="border-b border-line p-2">{tx('Size and price', 'سائز اور قیمت')}</th><th className="border-b border-line p-2">{tx('In stock', 'موجود')}</th>
            </tr></thead>
            <tbody>
              {(products ?? []).map((p) => (
                <tr key={p.id} className={p.is_available ? '' : 'opacity-50'}>
                  <td className="border-b border-line p-2 align-top"><div className="font-semibold">{p.name}</div><div className="text-sm text-black/55">{p.category_name ?? '—'}</div></td>
                  <td className="border-b border-line p-2 align-top">
                    <ProductPhotos compact storeId={session.storeId} urls={p.image_urls ?? []}
                      onChange={async (u) => { await catalogApi.product(p.id, { imageUrls: u }); await load(); }} />
                  </td>
                  <td className="border-b border-line p-2 align-top">
                    {p.variants.length === 0 && (
                      <div className="flex flex-wrap items-center gap-2 py-0.5">
                        <span className="text-black/60">{tx('No rate (the customer will use "Ask for price")', 'ریٹ نہیں (کسٹمر "قیمت پوچھیں" سے پوچھے گا)')}</span>
                        <button disabled={busy === p.id} className="rounded-lg border border-line px-2 py-0.5 text-sm" onClick={() => {
                          const x = window.prompt(tx(`${p.name}: price (Rs)`, `${p.name}: قیمت (روپے)`), '');
                          if (x !== null && x.trim() !== '' && Number(x) > 0) void act(p.id, () => catalogApi.bulk(session.storeId, [{ name: p.name, price: Number(x) }]));
                        }}>{tx('+ Rate', '+ ریٹ')}</button>
                      </div>
                    )}
                    {p.variants.map((v) => (
                      <div key={v.id} className="flex flex-wrap items-center gap-2 py-0.5">
                        <span className="min-w-20">{v.label}</span>
                        <span className="font-semibold">{rs(v.price)}</span>
                        <button disabled={busy === v.id} className="rounded-lg border border-line px-2 py-0.5 text-sm" onClick={() => {
                          const x = window.prompt(tx(`${p.name} ${v.label}: new price (Rs)`, `${p.name} ${v.label}: نئی قیمت (روپے)`), String(Number(v.price)));
                          if (x !== null && x.trim() !== '' && Number(x) > 0) void act(v.id, () => catalogApi.variant(v.id, { price: Number(x) }));
                        }}>{tx('Price', 'قیمت')}</button>
                        <label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={v.isAvailable} disabled={busy === v.id}
                          onChange={(e) => act(v.id, () => catalogApi.variant(v.id, { isAvailable: e.target.checked }))} /> {tx('in stock', 'موجود')}</label>
                      </div>
                    ))}
                  </td>
                  <td className="border-b border-line p-2 align-top">
                    <button role="switch" aria-checked={p.is_available} aria-label={tx(`${p.name} in stock`, `${p.name} موجود`)} disabled={busy === p.id}
                      onClick={() => act(p.id, () => catalogApi.product(p.id, { isAvailable: !p.is_available }))}
                      className={`relative h-8 w-14 rounded-full transition ${p.is_available ? 'bg-ok' : 'bg-black/20'}`}>
                      <span className={`absolute top-1 h-6 w-6 rounded-full bg-white shadow transition-all ${p.is_available ? 'left-7' : 'left-1'}`} />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {products?.length === 0 && <p className="p-4 text-black/50">{tx('No items yet. Add them with "New item".', 'ابھی کوئی سامان نہیں۔ "نیا سامان" سے ڈالیں۔')}</p>}
        </div>
      </main>
      {bulk && <BulkImport storeId={session.storeId} cats={cats} known={(products ?? []).map((p) => p.name)} onClose={() => setBulk(false)}
        onSaved={async (msg) => { setBulk(false); setNote(msg); await load(); }} />}
      {adding && <AddProduct storeId={session.storeId} cats={cats} onClose={() => setAdding(false)} onSave={async (b) => { await catalogApi.add(session.storeId, b); setAdding(false); await load(); }} />}
    </Shell>
  );
}

function AddProduct({ storeId, cats, onClose, onSave }: { storeId: string; cats: Category[]; onClose: () => void; onSave: (b: Parameters<typeof catalogApi.add>[1]) => Promise<void> }) {
  const [name, setName] = useState('');
  const [cat, setCat] = useState('');
  const [vs, setVs] = useState<NewVariant[]>([blankVariant()]);
  const [photos, setPhotos] = useState<string[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const setV = (i: number, k: keyof NewVariant, x: string) => setVs((o) => o.map((v, j) => (j === i ? { ...v, [k]: x } : v)));

  async function save() {
    setErr(null);
    if (name.trim().length < 2) { setErr(tx('Enter the item name', 'سامان کا نام لکھیں')); return; }
    const variants = vs.filter((v) => v.price !== '').map((v) => ({
      label: v.label.trim() || `${v.unitValue} ${v.unitType}`, unitType: v.unitType, unitValue: Number(v.unitValue) || 1,
      price: Number(v.price), stockQuantity: Math.max(0, Math.round(Number(v.stock) || 0)),
    }));
    // Rate is optional: no rate = customers see "qeemat poochein" and ask the shop.
    if (variants.some((v) => !(v.price > 0))) { setErr(tx('Enter a price above 0 (numbers only), or leave it empty', 'قیمت 0 سے زیادہ لکھیں (صرف نمبر)، یا خالی چھوڑ دیں')); return; }
    setBusy(true);
    try { await onSave({ name: name.trim(), ...(cat ? { categoryId: Number(cat) } : {}), ...(photos.length ? { imageUrls: photos } : {}), variants }); }
    catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  }

  const inp = 'h-10 w-full rounded-lg border border-line px-2';
  return (
    <div role="dialog" aria-modal="true" className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/50 p-4">
      <div className="my-6 w-full max-w-2xl rounded-2xl bg-white p-5">
        <h2 className="text-xl font-bold">{tx('New item', 'نیا سامان')}</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block font-semibold">{tx('Name', 'نام')}<input className={`${inp} mt-1 h-11`} value={name} onChange={(e) => setName(e.target.value)} placeholder={tx('e.g. Basmati Rice', 'جیسے باسمتی چاول')} /></label>
          <label className="block font-semibold">{tx('Category', 'قسم')}
            <select className={`${inp} mt-1 h-11`} value={cat} onChange={(e) => setCat(e.target.value)}>
              <option value="">—</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
        </div>
        <h3 className="mt-4 font-bold">{tx('Photo (shown to customers in the app)', 'تصویر (کسٹمر کو ایپ میں دکھے گی)')}</h3>
        <p className="text-sm text-black/55">{tx('Camera or gallery on a phone, a file on a computer. A photo from the web: save it and add it, or paste its address.', 'فون پر کیمرہ یا گیلری، کمپیوٹر پر فائل۔ انٹرنیٹ والی تصویر: محفوظ کر کے لگائیں یا اس کا ایڈریس پیسٹ کریں۔')}</p>
        <div className="mt-2"><ProductPhotos storeId={storeId} urls={photos} onChange={setPhotos} /></div>
        <h3 className="mt-4 font-bold">{tx('Size and price (optional)', 'سائز اور قیمت (ضروری نہیں)')}</h3>
        <p className="text-sm text-black/55">{tx('Leave the price empty and customers see "Ask for price"; you can add the rate later.', 'قیمت خالی چھوڑ دیں تو کسٹمر کو "قیمت پوچھیں" دکھے گا؛ بعد میں ریٹ ڈال سکتے ہیں۔')}</p>
        {vs.map((v, i) => (
          <div key={i} className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-5">
            <input className={inp} placeholder={tx('Size, e.g. 1 kg', 'سائز، جیسے 1 kg')} value={v.label} onChange={(e) => setV(i, 'label', e.target.value)} />
            <select className={inp} value={v.unitType} onChange={(e) => setV(i, 'unitType', e.target.value)}>{UNIT_TYPES.map((u) => <option key={u}>{u}</option>)}</select>
            <input className={inp} inputMode="decimal" placeholder={tx('Amount', 'مقدار')} value={v.unitValue} onChange={(e) => setV(i, 'unitValue', e.target.value)} />
            <input className={inp} inputMode="numeric" placeholder={tx('Price Rs', 'قیمت روپے')} value={v.price} onChange={(e) => setV(i, 'price', e.target.value)} />
            <input className={inp} inputMode="numeric" placeholder={tx('Stock', 'اسٹاک')} value={v.stock} onChange={(e) => setV(i, 'stock', e.target.value)} />
          </div>
        ))}
        {vs.length < 6 && <button className="mt-2 text-sm font-semibold underline" onClick={() => setVs((o) => [...o, blankVariant()])}>{tx('+ Another size', '+ اور سائز')}</button>}
        {err && <p className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button className="h-11 rounded-xl border border-line px-4 font-semibold" onClick={onClose}>{tx('Back', 'واپس')}</button>
          <button disabled={busy} className="h-11 rounded-xl bg-brand px-4 font-bold text-white disabled:opacity-40" onClick={save}>{tx('Save', 'محفوظ کریں')}</button>
        </div>
      </div>
    </div>
  );
}
