'use client';
import { useRef, useState } from 'react';
import { ApiError, fileUrl } from '@/lib/api';
import { catalogApi, type Category } from '@/lib/biz';
import { tx } from '@/lib/lang';

/**
 * Many products at once, from a computer or a phone:
 *  - Excel / CSV price list: read here on the server, no AI needed.
 *  - PDF price list, or photos of a written/printed list: read by AI (needs GEMINI_API_KEY on the server).
 *  - Only product photos: each photo becomes one item (or adds a photo to an item the shop already has).
 * Whatever was read is only a draft: the shop checks and corrects every row here, and only "Mehfooz karein" saves.
 * Rates are optional; an item without a rate shows to customers as "qeemat poochein".
 */
type Row = { key: number; on: boolean; name: string; size: string; price: string; imageUrl: string | null; exists: boolean };
type Source = 'excel' | 'pdf' | 'listPhoto' | 'photos';
const SOURCES: { id: Source; title: string; note: string; accept: string; multiple: boolean }[] = [
  { id: 'excel', title: tx('Excel / CSV list', 'Excel / CSV فہرست'), note: tx('Columns for name, size and rate. Read straight away.', 'نام، سائز اور ریٹ کے کالم۔ فوراً پڑھی جاتی ہے۔'), accept: '.xlsx,.csv,.txt,text/csv', multiple: false },
  { id: 'pdf', title: tx('PDF price list', 'PDF قیمتوں کی فہرست'), note: tx('A company or shop PDF list. AI reads it, then you check it.', 'کمپنی یا دکان کی PDF فہرست۔ AI پڑھتی ہے، پھر آپ چیک کریں۔'), accept: '.pdf,application/pdf', multiple: false },
  { id: 'listPhoto', title: tx('Photo of a list', 'فہرست کی تصویر'), note: tx('Photo of a list written on paper or in a register (up to 10). AI reads it.', 'کاغذ یا رجسٹر پر لکھی فہرست کی تصویر (10 تک)۔ AI پڑھتی ہے۔'), accept: 'image/jpeg,image/png,image/webp', multiple: true },
  { id: 'photos', title: tx('Item photos only', 'صرف سامان کی تصویریں'), note: tx('Each photo is one item. Type the name or pick an existing item (only the photo will be added).', 'ہر تصویر ایک سامان۔ نام آپ لکھیں یا پہلے والا چنیں (صرف تصویر لگ جائے گی)۔'), accept: 'image/jpeg,image/png,image/webp', multiple: true },
];
let seq = 1;
const nameFromFile = (f: File) => {
  const n = f.name.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').trim();
  return /^(img|image|dsc|pxl|photo|whatsapp|screenshot|wa\d|\d)/i.test(n) ? '' : n.slice(0, 200);
};

export function BulkImport({ storeId, cats, known, onClose, onSaved }: {
  storeId: string; cats: Category[]; known: string[]; onClose: () => void; onSaved: (msg: string) => Promise<void> | void;
}) {
  const [source, setSource] = useState<Source | null>(null);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [ai, setAi] = useState(false);
  const [cat, setCat] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const knownSet = new Set(known.map((k) => k.toLowerCase()));

  function choose(s: Source) {
    setSource(s); setErr(null);
    if (file.current) { file.current.value = ''; file.current.accept = SOURCES.find((x) => x.id === s)!.accept; file.current.multiple = SOURCES.find((x) => x.id === s)!.multiple; file.current.click(); }
  }

  async function picked(list: FileList | null) {
    const files = Array.from(list ?? []).slice(0, source === 'photos' ? 30 : 10);
    if (!files.length || !source) return;
    setErr(null);
    try {
      if (source === 'photos') {
        const out: Row[] = [];
        let aiOn = true;
        for (const [i, f] of files.entries()) {
          setBusy(tx(`Uploading photo ${i + 1} / ${files.length}...`, `تصویر ${i + 1} / ${files.length} لگ رہی ہے...`));
          const { url } = await catalogApi.uploadPhoto(storeId, f);
          let name = nameFromFile(f);
          if (aiOn) {
            try { const r = await catalogApi.readList(storeId, [f], 'photo'); if (r.rows[0]?.name) name = r.rows[0].name; }
            catch (e) { if (e instanceof ApiError && e.status === 503) aiOn = false; }
          }
          out.push({ key: seq++, on: true, name, size: '', price: '', imageUrl: url, exists: knownSet.has(name.toLowerCase()) });
        }
        setAi(aiOn); setRows((o) => [...(o ?? []), ...out]);
      } else {
        setBusy(source === 'excel' ? tx('Reading the list...', 'فہرست پڑھی جا رہی ہے...') : tx('AI is reading the list, please wait...', 'AI فہرست پڑھ رہی ہے، تھوڑا انتظار کریں...'));
        const r = await catalogApi.readList(storeId, files, 'list');
        if (!r.rows.length) { setErr(tx('No items found in this file. Choose another file, or add items one by one.', 'اس فائل میں کوئی سامان نہیں ملا۔ دوسری فائل چنیں، یا سامان ایک ایک کر کے ڈالیں۔')); return; }
        setAi(r.ai);
        setRows((o) => [...(o ?? []), ...r.rows.map((x) => ({
          key: seq++, on: true, name: x.name, size: x.size ?? '', price: x.price == null ? '' : String(x.price), imageUrl: null, exists: !!x.exists,
        }))]);
      }
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(null); }
  }

  const set = (key: number, patch: Partial<Row>) => setRows((o) => (o ?? []).map((r) => (r.key === key ? { ...r, ...patch, ...(patch.name !== undefined ? { exists: knownSet.has(patch.name.trim().toLowerCase()) } : {}) } : r)));
  const chosen = (rows ?? []).filter((r) => r.on);
  const bad = chosen.filter((r) => r.name.trim().length < 2 || (r.price.trim() !== '' && !(Number(r.price) >= 0)));

  async function save() {
    if (!chosen.length) { setErr(tx('Tick (✓) at least one item.', 'کم سے کم ایک سامان پر صحیح (✓) لگائیں۔')); return; }
    if (bad.length) { setErr(tx(`${bad.length} lines have no name or a wrong rate. Fix them or remove their ✓.`, `${bad.length} لائنوں میں نام نہیں لکھا یا ریٹ غلط ہے۔ ٹھیک کریں یا ان کا ✓ ہٹا دیں۔`)); return; }
    setBusy(tx('Saving...', 'محفوظ ہو رہا ہے...')); setErr(null);
    try {
      const r = await catalogApi.bulk(storeId, chosen.map((x) => ({
        name: x.name.trim(), size: x.size.trim() || null, price: x.price.trim() === '' ? null : Number(x.price), imageUrl: x.imageUrl,
      })), cat ? Number(cat) : undefined);
      await onSaved(tx(`${r.added} new items added, ${r.updated} existing items updated.`, `${r.added} نیا سامان ڈالا، ${r.updated} پہلے والا اپڈیٹ ہوا۔`));
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(null); }
  }

  const inp = 'h-10 w-full rounded-lg border border-line bg-white px-2';
  return (
    <div role="dialog" aria-modal="true" aria-label={tx('Add many items at once', 'بہت سا سامان اکٹھا ڈالیں')} className="fixed inset-0 z-50 grid place-items-center overflow-y-auto bg-black/50 p-2 sm:p-4">
      <div className="my-4 w-full max-w-4xl rounded-2xl bg-white p-4 sm:p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold">{tx('Add many items at once', 'بہت سا سامان اکٹھا ڈالیں')}</h2>
            <p className="text-sm text-black/60">{tx('A rate is optional. Items without a rate show "Ask for price" to the customer.', 'ریٹ دینا ضروری نہیں۔ جس سامان کا ریٹ خالی ہو، کسٹمر کو "قیمت پوچھیں" دکھے گا۔')}</p>
          </div>
          <button className="min-h-9 rounded-lg border border-line px-3 text-sm font-semibold" onClick={onClose}>{tx('Close', 'بند کریں')}</button>
        </div>

        <input ref={file} type="file" hidden onChange={(e) => picked(e.target.files)} />
        <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {SOURCES.map((s) => (
            <button key={s.id} disabled={!!busy} onClick={() => choose(s.id)}
              className={`rounded-xl border p-3 text-left disabled:opacity-50 ${source === s.id ? 'border-brand bg-brand/5' : 'border-line hover:bg-black/[0.03]'}`}>
              <div className="font-bold">{s.title}</div>
              <div className="mt-1 text-sm text-black/60">{s.note}</div>
            </button>
          ))}
        </div>
        <p className="mt-2 text-xs text-black/50">{tx('On a phone you can choose a file or the camera. Excel reads best when the first row has column names (like Name, Size, Rate).', 'فون پر فائل یا کیمرہ دونوں چن سکتے ہیں۔ Excel میں پہلی لائن پر کالم کے نام ہوں (جیسے نام، سائز، ریٹ) تو بہتر پڑھی جاتی ہے۔')}</p>

        {busy && <p className="mt-3 rounded-lg bg-black/5 p-2 text-sm" role="status">{busy}</p>}
        {err && <p className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700" role="alert">{err}</p>}

        {rows && rows.length > 0 && (
          <>
            {ai && <p className="mt-3 rounded-lg bg-amber-50 p-2 text-sm text-amber-900">{tx('AI read this list. Check every name, size and rate once; fix anything wrong right here.', 'یہ فہرست AI نے پڑھی ہے۔ ہر نام، سائز اور ریٹ ایک بار ضرور چیک کریں؛ غلط ہو تو یہیں ٹھیک کریں۔')}</p>}
            <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
              <div className="text-sm"><b>{chosen.length}</b> / {rows.length} {tx('items chosen ·', 'سامان چنے ہوئے ·')} {chosen.filter((r) => r.exists).length} {tx('already exist (will be updated)', 'پہلے سے موجود (اپڈیٹ ہوں گے)')}</div>
              <label className="text-sm font-semibold">{tx('Category for all', 'سب کی قسم')}
                <select className={`${inp} mt-1 min-w-44`} value={cat} onChange={(e) => setCat(e.target.value)}>
                  <option value="">{tx('— (later)', '— (بعد میں)')}</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
            </div>
            <datalist id="sk-known-products">{known.slice(0, 500).map((k) => <option key={k} value={k} />)}</datalist>
            <div className="mt-2 max-h-[55vh] overflow-auto rounded-xl border border-line">
              <table className="rtable w-full min-w-[640px] text-[15px]">
                <thead><tr className="text-left text-sm text-black/55">
                  <th className="border-b border-line p-2">{tx('Add', 'ڈالیں')}</th><th className="border-b border-line p-2">{tx('Photo', 'تصویر')}</th><th className="border-b border-line p-2">{tx('Name', 'نام')}</th>
                  <th className="border-b border-line p-2">{tx('Size', 'سائز')}</th><th className="border-b border-line p-2">{tx('Rate (Rs, can be left empty)', 'ریٹ (روپے، خالی چھوڑ سکتے ہیں)')}</th><th className="border-b border-line p-2" />
                </tr></thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.key} className={r.on ? '' : 'opacity-45'}>
                      <td className="border-b border-line p-2"><input type="checkbox" className="h-5 w-5" aria-label={tx(`Add ${r.name || 'item'}`, `${r.name || 'سامان'} ڈالیں`)} checked={r.on} onChange={(e) => set(r.key, { on: e.target.checked })} /></td>
                      <td className="border-b border-line p-2">{r.imageUrl ? <img src={fileUrl(r.imageUrl)} alt="" className="h-12 w-12 rounded-lg object-cover" /> : <span className="text-black/35">—</span>}</td>
                      <td className="border-b border-line p-2">
                        <input className={inp} list="sk-known-products" value={r.name} placeholder={tx('Item name', 'سامان کا نام')} onChange={(e) => set(r.key, { name: e.target.value })} />
                        {r.exists && <span className="mt-1 inline-block rounded-full bg-blue-50 px-2 py-0.5 text-xs font-semibold text-blue-800">{tx('already exists: will be updated', 'پہلے سے ہے: اپڈیٹ ہو گا')}</span>}
                      </td>
                      <td className="border-b border-line p-2"><input className={inp} value={r.size} placeholder={tx('e.g. 1 kg', 'جیسے 1 kg')} onChange={(e) => set(r.key, { size: e.target.value })} /></td>
                      <td className="border-b border-line p-2"><input className={inp} inputMode="decimal" value={r.price} placeholder={tx('Ask for price', 'قیمت پوچھیں')} onChange={(e) => set(r.key, { price: e.target.value })} /></td>
                      <td className="border-b border-line p-2"><button className="min-h-9 rounded-lg px-2 text-sm text-red-700 underline" onClick={() => setRows((o) => (o ?? []).filter((x) => x.key !== r.key))}>{tx('Remove', 'ہٹائیں')}</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button className="h-11 rounded-xl border border-line px-4 font-semibold" onClick={() => setRows(null)}>{tx('Remove all', 'سب ہٹائیں')}</button>
              <button disabled={!!busy} className="h-11 rounded-xl bg-brand px-4 font-bold text-white disabled:opacity-40" onClick={save}>{chosen.length} {tx('Save items', 'سامان محفوظ کریں')}</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
