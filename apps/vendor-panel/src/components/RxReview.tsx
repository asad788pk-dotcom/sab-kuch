'use client';
import { useEffect, useMemo, useState } from 'react';
import { RX_DISCOUNT_MAX_PCT, rxBill, rxDiscount, rxIsOtherMedicine, type ExtractedMedicine, type VerifiedLine } from '@sab/shared';
import { kindLabel, maxUnits, num, perDayFromAi, perUnitFromLabel, rupees, rxApi, rxName, supplyLabel, type CatalogSuggestion, type PriceMemory, type RxDetail } from '@/lib/rx';
import type { Session } from '@/lib/session';
import { api, DEMO, fileUrl } from '@/lib/api';
import { PhotoViewer } from './PhotoViewer';
import { tx } from '@/lib/lang';

type Decision = 'pending' | 'confirmed' | 'edited' | 'rejected' | 'added';

interface Line {
  key: string;
  ai: ExtractedMedicine | null;
  decision: Decision;
  editing: boolean;
  name: string;
  strength: string;
  quantity: number;
  unitLabel: string;
  unitPrice: number;
  variantId: string | null;
  isSubstitute: boolean;
  isAvailable: boolean;
  note: string;
  /** Where the price came from, shown as a hint: catalog, this pharmacy's last price, or typed. */
  priceFrom: 'catalog' | 'memory' | null;
  /** Limited-days prescription: doses a day and doses in one unit (strip of 10 = 10). They set the most units. */
  perDay: number | null;
  perUnit: number | null;
}

/** Most units this line may have for the customer's days, or null while the dose is not filled in. */
const lineMax = (l: Line, days: number | null) =>
  days && l.perDay && l.perDay > 0 && l.perUnit && l.perUnit >= 1 ? maxUnits(days, l.perDay, l.perUnit) : null;

/**
 * Keeps a line inside the customer's days: filling the dose sets the quantity to the full allowed amount
 * (the pharmacist can lower it), and a quantity above the limit comes back down to it.
 */
function capped(l: Line, patch: Partial<Line>, days: number | null): Line {
  if (!days) return l;
  // A new unit ("patta 10 goli") brings its own count, unless the pharmacist typed one in the same change.
  if ('unitLabel' in patch && !('perUnit' in patch)) {
    const u = perUnitFromLabel(l.unitLabel);
    if (u && u !== l.perUnit) return capped({ ...l, perUnit: u }, { perUnit: u }, days);
  }
  const max = lineMax(l, days);
  if (max == null) return l;
  if ('perDay' in patch || 'perUnit' in patch) return { ...l, quantity: max };
  return l.quantity > max ? { ...l, quantity: max } : l;
}

/** Units pharmacists use most; any other word can be typed too. */
const UNITS = ['tablet', 'capsule', 'strip', 'pack', 'bottle', 'injection', 'drip', 'tube', 'sachet', 'spoon'];

const pickSuggestion = (s: CatalogSuggestion[] = []) => s.find((x) => (x.stock_quantity ?? 1) > 0) ?? s[0];

function fromAi(m: ExtractedMedicine, sugg: CatalogSuggestion[] = [], mem: { unit_label: string; unit_price: number } | undefined, days: number | null): Line {
  const s = pickSuggestion(sugg);
  const aiName = m.brand_name ?? m.generic_name ?? m.raw_text;
  const sub = !!s && !!m.brand_name && !s.name.toLowerCase().includes(m.brand_name.toLowerCase());
  const unitLabel = s?.label ?? mem?.unit_label ?? m.unit ?? m.dosage_form ?? 'tablet';
  const line: Line = {
    key: `ai-${m.line_index}`, ai: m, decision: 'pending', editing: false,
    name: s ? s.name.replace(/\s+\d.*$/, '') : aiName, strength: m.strength ?? '',
    quantity: m.quantity_suggested ?? 1, unitLabel,
    unitPrice: s ? num(s.price) : mem?.unit_price ?? 0, variantId: s?.variant_id ?? null,
    isSubstitute: sub, isAvailable: true, note: sub ? subNote(aiName) : '',
    priceFrom: s ? 'catalog' : mem ? 'memory' : null,
    // Filled from the prescription where the AI could read it; the pharmacist checks and corrects.
    perDay: days ? perDayFromAi(m.frequency, m.dose) : null,
    perUnit: days ? perUnitFromLabel(unitLabel) : null,
  };
  return capped(line, { perDay: line.perDay }, days);
}

/**
 * After "Nuskha dobara parhein": the line as the AI read it, with quantity and price at 0 for the
 * pharmacist to fill in again (no catalog or last-time price filled in). The customer's days still
 * cap the quantity as soon as it is entered.
 */
function zeroed(m: ExtractedMedicine, days: number | null): Line {
  const unitLabel = m.unit ?? m.dosage_form ?? 'tablet';
  return {
    key: `ai-${m.line_index}-${Math.random().toString(36).slice(2, 6)}`, ai: m, decision: 'pending', editing: false,
    name: m.brand_name ?? m.generic_name ?? m.raw_text, strength: m.strength ?? '',
    quantity: 0, unitLabel, unitPrice: 0, variantId: null, isSubstitute: false, isAvailable: true, note: '', priceFrom: null,
    perDay: days ? perDayFromAi(m.frequency, m.dose) : null,
    perUnit: days ? perUnitFromLabel(unitLabel) : null,
  };
}

const blank = (): Line => ({
  key: `add-${Math.random().toString(36).slice(2, 8)}`, ai: null, decision: 'added', editing: true,
  name: '', strength: '', quantity: 1, unitLabel: 'tablet', unitPrice: 0, variantId: null, isSubstitute: false, isAvailable: true, note: '', priceFrom: null,
  perDay: null, perUnit: 1,
});

export function RxReview({ rx: first, session, now, onSent, onDeclined }: {
  rx: RxDetail; session: Session; now: number; onSent: (total: number) => void; onDeclined: () => void;
}) {
  // Replaced by the new reading when the pharmacist presses "Nuskha dobara parhein".
  const [rx, setRx] = useState(first);
  const ex = rx.ai_extracted_data;
  /** "Kitne din ki dawai": the customer's days; null = the full course on the prescription (no limit). */
  const days = rx.supply_days ?? null;
  const [lines, setLines] = useState<Line[]>(() => ex?.medicines.map((m) => fromAi(m, rx.suggestions[String(m.line_index)], rx.memory?.[String(m.line_index)], days)) ?? []);
  const [img, setImg] = useState(0);
  const [full, setFull] = useState(false);
  const [rotate, setRotate] = useState(0);
  const [rereading, setRereading] = useState(false);
  const [rereadNote, setRereadNote] = useState<string | null>(null);
  const [rereadErr, setRereadErr] = useState<string | null>(null);
  const [mode, setMode] = useState<'platform_rider' | 'store_rider'>('platform_rider');
  // Shops with their own riders start on "our own rider"; with SAB KUCH riders switched off (pilot) it is the only choice.
  const [ridersOn, setRidersOn] = useState(true);
  useEffect(() => {
    if (DEMO) return;
    api<{ platformRiders: boolean; ownRiders: boolean | null }>(`/delivery-settings?store=${encodeURIComponent(session.storeId)}`)
      .then((d) => { setRidersOn(d.platformRiders); if (!d.platformRiders || d.ownRiders) setMode('store_rider'); })
      .catch(() => {});
  }, [session.storeId]);
  const [eta, setEta] = useState(35);
  const [note, setNote] = useState('');
  // Discount off the full medicine rate: starts at the minimum agreed with the admin; may go higher, not lower.
  const minPct = Number(rx.discount?.min_pct ?? 0);
  const [pctText, setPctText] = useState(String(minPct));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const set = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? capped({ ...l, ...patch }, patch, days) : l)));
  const pending = lines.filter((l) => l.decision === 'pending').length;
  const billable = lines.filter((l) => l.decision !== 'rejected' && l.decision !== 'pending');
  // Same sum as the server (packages/shared rx-bill): not-available lines cost nothing, removed ones are off the bill.
  const subtotal = rxBill(billable.map((l) => ({ action: l.decision, quantity: l.quantity, unit_price: l.unitPrice, is_available: l.isAvailable }))).subtotal;
  const km = rx.distance_m / 1000;
  // The server's own fee for this customer when it sent one; otherwise the zone formula (pricing.ts).
  const deliveryEst = rx.discount?.delivery_fee ?? Math.ceil(100 + Math.max(0, km - 2) * 20 - 1e-9);
  const pct = pctText.trim() === '' ? 0 : Number(pctText);
  const pctBad = !(pct >= 0) || pct > RX_DISCOUNT_MAX_PCT || pct + 1e-9 < minPct;
  const discount = pctBad ? 0 : rxDiscount(subtotal, pct);
  // The percent that would roughly pay for the customer's delivery (rounded up to half a percent).
  const coverPct = subtotal > 0 ? Math.min(RX_DISCOUNT_MAX_PCT, Math.max(minPct, Math.ceil((deliveryEst / subtotal) * 200) / 2)) : null;
  const left = Math.max(0, Math.round((new Date(rx.expires_at).getTime() - now) / 60_000));
  // A medicine marked "not available" is not billed, so it needs only its name (no price or quantity work).
  const incomplete = billable.some((l) => !l.name.trim() || (l.isAvailable && (l.quantity < 1 || !(l.unitPrice > 0) || !l.unitLabel.trim())));
  const notGiven = billable.filter((l) => !l.isAvailable).length;
  // Limited days: every medicine being sent needs its dose filled in, and no more units than the days allow.
  const noDose = days ? billable.filter((l) => l.isAvailable && lineMax(l, days) == null).length : 0;
  const overDays = days ? billable.some((l) => l.isAvailable && l.quantity > (lineMax(l, days) ?? Infinity)) : false;
  const canSend = session.isPharmacist && pending === 0 && billable.length > 0 && !incomplete && !noDose && !overDays && !pctBad && !busy;

  const blockReason = !session.isPharmacist ? tx('Only a registered pharmacist can send a price.', 'صرف رجسٹرڈ فارماسسٹ قیمت بھیج سکتا ہے۔')
    : pending ? tx(`${pending} medicines still need a decision.`, `${pending} دوائی پر ابھی فیصلہ باقی ہے۔`)
    : !billable.length ? tx('There must be at least one medicine.', 'کم از کم ایک دوائی ہونی چاہیے۔')
    : incomplete ? tx('Fill in the name, quantity and price of every medicine being given (a medicine marked "Not available" needs no price).', 'جو دوائی دے رہے ہیں اس کا نام، مقدار اور قیمت بھریں ("نہیں ہے" والی دوائی کی قیمت نہیں چاہیے)۔')
    : noDose ? tx(`Fill in "per day" and "per unit" for ${noDose} medicines (the customer asked for only ${supplyLabel(days)}).`, `${noDose} دوائی کا "روزانہ کتنی" اور "ایک یونٹ میں کتنی" لکھیں (کسٹمر نے صرف ${supplyLabel(days)} مانگی ہے)۔`)
    : overDays ? tx(`The customer asked for only ${supplyLabel(days)}: the quantity is over the limit.`, `کسٹمر نے صرف ${supplyLabel(days)} مانگی ہے: تعداد حد سے زیادہ ہے۔`)
    : pctBad ? (pct + 1e-9 < minPct
      ? tx(`The discount agreed for your pharmacy is at least ${minPct}%.`, `آپ کی فارمیسی کا طے شدہ ڈسکاؤنٹ کم از کم ${minPct}% ہے۔`)
      : tx(`Discount: enter between ${minPct} and ${RX_DISCOUNT_MAX_PCT}%.`, `ڈسکاؤنٹ: ${minPct} سے ${RX_DISCOUNT_MAX_PCT}% کے درمیان لکھیں۔`)) : null;

  async function send() {
    setBusy(true);
    setErr(null);
    const out: VerifiedLine[] = lines.map((l) => ({
      ai_line_index: l.ai ? l.ai.line_index : null,
      action: l.decision as VerifiedLine['action'],
      medicine_name: l.name.trim(),
      strength: l.strength.trim() || null,
      dosage_form: l.ai?.dosage_form ?? null,
      variant_id: l.variantId,
      // A removed or "not available" line left at 0 after a re-read still goes as 1 (it is not billed).
      quantity: Math.max(1, l.quantity),
      unit_label: l.unitLabel.trim(),
      unit_price: l.unitPrice,
      is_substitute: l.isSubstitute,
      is_available: l.isAvailable,
      ...(l.note.trim() ? { note: l.note.trim() } : {}),
      ...(days && l.perDay && l.perUnit ? { per_day: l.perDay, per_unit: l.perUnit } : {}),
    }));
    try {
      const r = await rxApi.quote(session.storeId, rx.id, { lines: out, deliveryMode: mode, etaMinutes: eta, discountPct: pct, ...(note.trim() ? { note: note.trim() } : {}) });
      onSent(r.total);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  /** "Nuskha dobara parhein": after a yes, the AI reads the photo again and every line starts over at 0. */
  async function reread() {
    const photo = rx.image_urls.length > 0;
    const ask = photo
      ? tx('The AI will read the prescription again. Everything you entered (quantities, prices, decisions, medicines you added) will be cleared and start from 0. Continue?',
        'AI نسخہ دوبارہ پڑھے گا۔ آپ نے جو کچھ لکھا ہے (تعداد، قیمت، فیصلے، شامل کی گئی دوائیاں) سب مٹ جائے گا اور صفر سے شروع ہو گا۔ جاری رکھیں؟')
      : tx('Everything you entered (quantities, prices, decisions, medicines you added) will be cleared and start from 0. Continue?',
        'آپ نے جو کچھ لکھا ہے (تعداد، قیمت، فیصلے، شامل کی گئی دوائیاں) سب مٹ جائے گا اور صفر سے شروع ہو گا۔ جاری رکھیں؟');
    if (!window.confirm(ask)) return;
    setRereading(true);
    setRereadErr(null);
    setRereadNote(null);
    try {
      const d = await rxApi.reread(session.storeId, rx.id);
      setRx(d);
      setLines(d.ai_extracted_data?.medicines.map((m) => zeroed(m, days)) ?? []);
      setRereadNote(photo
        ? tx(`The AI read it again: ${d.ai_extracted_data?.medicines.length ?? 0} medicines. Enter the quantity and price of each one.`,
          `AI نے دوبارہ پڑھ لیا: ${d.ai_extracted_data?.medicines.length ?? 0} دوائیاں۔ اب ہر دوائی کی تعداد اور قیمت لکھیں۔`)
        : tx('Started over. Enter the quantity and price of each medicine.', 'دوبارہ شروع ہو گیا۔ اب ہر دوائی کی تعداد اور قیمت لکھیں۔'));
    } catch (e) {
      setRereadErr((e as Error).message);
    } finally {
      setRereading(false);
    }
  }

  async function decline() {
    setBusy(true);
    try {
      await rxApi.decline(session.storeId, rx.id, 'not_available');
      onDeclined();
    } catch (e) {
      setErr((e as Error).message);
      setBusy(false);
    }
  }

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      {/* Left: the customer's photo, as large as possible */}
      <div className="xl:sticky xl:top-6 xl:self-start">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-2xl font-extrabold tracking-tight">{rxName(rx.id, rx.kind)}</h2>
          <span className={`font-semibold ${left < 10 ? 'text-brand' : 'text-black/55'}`}>{left} {tx('minutes left ·', 'منٹ باقی ·')} {km.toFixed(1)} {tx('km', 'کلومیٹر')}</span>
        </div>
        {rx.kind && rx.kind !== 'prescription' && (
          <p className="mb-3 rounded-xl bg-warnbg p-3 text-[15px] text-warn">
            <b>{kindLabel(rx.kind)}</b> {tx('· not a doctor\'s prescription. Give only medicines that can be sold without a prescription; ask the customer for a prescription for the rest.', '· ڈاکٹر کا نسخہ نہیں۔ صرف وہ دوائیاں دیں جو بغیر نسخے دی جا سکتی ہیں؛ باقی کے لیے کسٹمر سے نسخہ منگوائیں۔')}
          </p>
        )}
        {rx.image_urls.length === 0 ? (
          <div className="rounded-2xl border border-line bg-white p-4">
            <div className="mb-2 font-semibold">{tx('Customer\'s list', 'کسٹمر کی فہرست')}</div>
            <ol className="list-decimal space-y-1 pl-5 text-[17px]">
              {(rx.customer_items ?? []).map((it, i) => <li key={i}><b>{it.name}</b> × {it.quantity} {it.unit ?? ''}</li>)}
            </ol>
          </div>
        ) : (
        <div className="relative overflow-auto rounded-2xl border border-line bg-white" style={{ maxHeight: '70vh' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={fileUrl(rx.image_urls[img])}
            alt={tx(`Prescription photo ${img + 1}`, `نسخے کی تصویر ${img + 1}`)}
            title={tx('Open on the full screen', 'پوری اسکرین پر کھولیں')}
            onClick={() => setFull(true)}
            className="block w-full cursor-zoom-in transition-transform"
            style={{ transform: `rotate(${rotate}deg)` }}
          />
        </div>
        )}
        {full && rx.image_urls.length > 0 && (
          <PhotoViewer urls={rx.image_urls.map((u) => fileUrl(u))} start={img} rotate={rotate}
            onClose={(st) => { setImg(st.index); setRotate(st.rotate); setFull(false); }} />
        )}
        <div className="mt-2 flex flex-wrap gap-2">
          {rx.image_urls.length > 1 && rx.image_urls.map((_, i) => (
            <button key={i} onClick={() => setImg(i)} className={`h-11 rounded-xl border px-4 ${i === img ? 'border-brand font-semibold' : 'border-line bg-white'}`}>{tx('Photo', 'تصویر')} {i + 1}</button>
          ))}
          {rx.image_urls.length > 0 && <>
          <button onClick={() => setFull(true)} className="h-11 rounded-xl bg-plum px-4 font-semibold text-white">{tx('⛶ Full screen (zoom)', '⛶ پوری اسکرین پر بڑا دیکھیں')}</button>
          <button onClick={() => setRotate((r) => (r + 90) % 360)} className="h-11 rounded-xl border border-line bg-white px-4">{tx('Rotate', 'گھمائیں')}</button>
          </>}
        </div>
        {rx.customer_note && <p className="mt-3 rounded-xl bg-white p-3 text-[15px]"><b>{tx('Customer\'s note:', 'کسٹمر کا نوٹ:')}</b> {rx.customer_note}</p>}
        {ex?.doctor_name && <p className="mt-2 text-sm text-black/55">{tx('Doctor according to AI:', 'AI کے مطابق ڈاکٹر:')} {ex.doctor_name} {tx('· handwriting:', '· لکھائی:')} {ex.legibility === 'clear' ? tx('clear', 'صاف') : ex.legibility === 'partial' ? tx('partly clear', 'تھوڑی صاف') : tx('unreadable', 'پڑھی نہیں جا رہی')}</p>}
      </div>

      {/* Right: AI draft -> pharmacist decisions -> quotation */}
      <div className="min-w-0">
        {days ? (
          <div className="mb-3 rounded-2xl border-2 border-warn bg-warnbg p-4 text-warn">
            <div className="text-lg font-extrabold">{tx('The customer needs only', 'کسٹمر کو صرف')} {supplyLabel(days)} {tx('chahiye', 'چاہیے')}</div>
            <p className="mt-1 text-[15px]">{tx('Under each medicine write', 'ہر دوائی کے نیچے')} <b>{tx('how many per day', 'روزانہ کتنی')}</b> {tx('(tablet / spoon / puff) and', '(گولی / چمچ / پف) اور')} <b>{tx('how many in one unit', 'ایک یونٹ میں کتنی')}</b> {tx('(strip of 10 tablets = 10). The quantity is set automatically for', '(پتہ 10 گولی = 10) لکھیں۔ تعداد خود')} {days} {tx('days; you cannot send more, you can send less.', 'دن کے حساب سے لگ جائے گی؛ اس سے زیادہ نہیں بھیج سکتے، کم کر سکتے ہیں۔')}</p>
          </div>
        ) : null}
        {!ex && (
          <div className="mb-3 rounded-2xl bg-warnbg p-4 text-warn">
            <b>{tx('AI could not read this prescription.', 'AI یہ نسخہ پڑھ نہیں سکا۔')}</b> {tx('Look at the photo and add medicines yourself with "Add medicine", or skip it.', 'تصویر دیکھ کر دوائیاں خود "دوائی شامل کریں" سے لکھیں، یا چھوڑ دیں۔')}
          </div>
        )}
        {ex && rx.kind === 'medicine_list' && !rx.image_urls.length && <p className="mb-2 text-[15px] text-black/60">{tx('The customer wrote', 'کسٹمر نے')} {ex.medicines.length} {tx('medicines. Check each name and choose', 'دوائیاں لکھیں۔ ہر ایک کا نام چیک کر کے')} <b>{tx('Correct', 'صحیح')}</b>, <b>{tx('Change', 'بدلیں')}</b> {tx('or', 'یا')} <b>{tx('Remove', 'ہٹائیں')}</b> {tx('.', 'چنیں۔')}</p>}
        {ex && !(rx.kind === 'medicine_list' && !rx.image_urls.length) && <p className="mb-2 text-[15px] text-black/60">{tx('AI read', 'AI نے')} {ex.medicines.length} {tx('medicines. Match each one with the photo and choose', 'دوائیاں پڑھیں۔ ہر ایک کو تصویر سے ملا کر')} <b>{tx('Correct', 'صحیح')}</b>, <b>{tx('Change', 'بدلیں')}</b> {tx('or', 'یا')} <b>{tx('Remove', 'ہٹائیں')}</b> {tx('.', 'چنیں۔')}</p>}

        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white p-3 text-[15px]">
          <button onClick={reread} disabled={rereading || busy || (rx.image_urls.length > 0 && rx.rereads_left === 0)}
            className="h-11 rounded-xl border-2 border-brand px-4 font-bold text-brand disabled:opacity-40">
            {rereading ? tx('AI is reading again…', 'AI دوبارہ پڑھ رہا ہے…')
              : rx.image_urls.length ? tx('↻ Read the prescription again', '↻ نسخہ دوبارہ پڑھیں') : tx('↻ Start the lines over', '↻ لائنیں دوبارہ شروع کریں')}
          </button>
          <span className="min-w-0 flex-1 text-black/60">
            {rx.image_urls.length
              ? tx('If the quantities or medicines went wrong, the AI reads the photo again and every quantity and price starts from 0.', 'اگر تعداد یا دوائیاں غلط ہو گئی ہیں تو AI تصویر دوبارہ پڑھے گا اور ہر تعداد اور قیمت صفر سے شروع ہو گی۔')
              : tx('If the quantities went wrong, every quantity and price starts from 0.', 'اگر تعداد غلط ہو گئی ہے تو ہر تعداد اور قیمت صفر سے شروع ہو گی۔')}
            {rx.image_urls.length > 0 && rx.rereads_left != null && <> {tx(`(${rx.rereads_left} tries left)`, `(${rx.rereads_left} دفعہ باقی)`)}</>}
          </span>
          {rereadNote && <p className="w-full font-semibold text-ok">{rereadNote}</p>}
          {rereadErr && <p className="w-full rounded-lg bg-red-50 p-2 text-sm text-red-700">{rereadErr}</p>}
        </div>

        {lines.length > 0 && (
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-okbg/60 p-3 text-[15px]">
            <span>{tx('Under each medicine write', 'ہر دوائی کے نیچے')} <b>{tx('quantity', 'تعداد')}</b> {tx('and', 'اور')} <b>{tx('price', 'قیمت')}</b> {tx('directly (Enter = next medicine). Last time\'s price fills in by itself.', 'سیدھا لکھیں (Enter = اگلی دوائی)۔ پچھلی دفعہ کی قیمت خود بھر جاتی ہے۔')}</span>
            <button
              onClick={() => setLines((ls) => ls.map((l) => (l.decision === 'pending' && !l.ai?.is_controlled_suspected && l.unitPrice > 0 ? { ...l, decision: 'confirmed', editing: false } : l)))}
              disabled={!lines.some((l) => l.decision === 'pending' && !l.ai?.is_controlled_suspected && l.unitPrice > 0)}
              className="h-10 rounded-xl bg-ok px-4 font-semibold text-white disabled:opacity-40">{tx('Mark all priced ones correct', 'جن کی قیمت ہے، سب صحیح')}</button>
          </div>
        )}
        <ol className="space-y-3">
          {lines.map((l, i) => (
            <LineCard key={l.key} n={i + 1} l={l} days={days} storeId={session.storeId} sugg={l.ai ? rx.suggestions[String(l.ai.line_index)] ?? [] : []} set={(p) => set(l.key, p)}
              remove={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} />
          ))}
        </ol>
        <button onClick={() => setLines((ls) => [...ls, blank()])} className="mt-3 h-11 w-full rounded-xl border-2 border-dashed border-line font-semibold text-black/60 hover:border-black/30">
          {tx('+ Add medicine (one AI missed)', '+ دوائی شامل کریں (جو AI سے رہ گئی)')}
        </button>

        <div className="mt-5 rounded-2xl border border-line bg-white p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-semibold">{tx('Who delivers', 'ڈیلیوری کون کرے گا')}
              <select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)} className="mt-1 h-11 w-full rounded-xl border border-line bg-white px-3 text-base font-normal">
                {ridersOn && <option value="platform_rider">{tx('SAB KUCH rider', 'SAB KUCH رائیڈر')}</option>}
                <option value="store_rider">{tx('Our own rider', 'ہمارا اپنا رائیڈر')}</option>
              </select>
            </label>
            <label className="block text-sm font-semibold">{tx('Ready in (minutes)', 'کتنی دیر میں (منٹ)')}
              <input type="number" min={5} max={240} value={eta} onChange={(e) => setEta(Number(e.target.value))} className="mt-1 h-11 w-full rounded-xl border border-line px-3 text-base font-normal" />
            </label>
          </div>
          <label className="mt-3 block text-sm font-semibold">{tx('Note for the customer (optional)', 'کسٹمر کے لیے نوٹ (اختیاری)')}
            <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder={tx('e.g. Omeprazole instead of Risek, same medicine', 'مثلاً: Risek کی جگہ Omeprazole، وہی دوائی ہے')} className="mt-1 h-11 w-full rounded-xl border border-line px-3 text-base font-normal" />
          </label>
          <label className="mt-3 block text-sm font-semibold">{tx('Discount on medicines (%)', 'دوائی پر ڈسکاؤنٹ (%)')}
            <input type="number" min={minPct} max={RX_DISCOUNT_MAX_PCT} step={0.5} inputMode="decimal" value={pctText} onChange={(e) => setPctText(e.target.value)}
              className="mt-1 h-11 w-full rounded-xl border border-line px-3 text-base font-normal sm:w-40" />
          </label>
          <p className="mt-1 text-sm text-black/60">
            {minPct > 0 && tx(`Agreed minimum: ${minPct}%. `, `طے شدہ کم از کم: ${minPct}%۔ `)}
            {coverPct != null && tx(`Delivery for this customer is ${rupees(deliveryEst)}: about ${coverPct}% discount makes the delivery free for them.`,
              `اس کسٹمر کی ڈیلیوری ${rupees(deliveryEst)} ہے: تقریباً ${coverPct}% ڈسکاؤنٹ سے ڈیلیوری ان کے لیے مفت ہو جاتی ہے۔`)}
            {coverPct != null && coverPct !== pct && (
              <button type="button" onClick={() => setPctText(String(coverPct))} className="ms-2 rounded-lg border border-line px-2 py-0.5 font-semibold text-black/80">
                {tx(`Use ${coverPct}%`, `${coverPct}% لگائیں`)}
              </button>
            )}
          </p>
          <dl className="mt-4 space-y-1 text-[15px]">
            <div className="flex justify-between"><dt>{tx('Medicines (', 'دوائیاں (')}{billable.filter((l) => l.isAvailable).length})</dt><dd className="font-semibold tabular-nums">{rupees(subtotal)}</dd></div>
            {notGiven > 0 && <div className="flex justify-between text-black/60"><dt>{tx('Not available (not in the bill)', 'نہیں ہے (بل میں شامل نہیں)')}</dt><dd className="tabular-nums">{notGiven}</dd></div>}
            {discount > 0 && <div className="flex justify-between text-ok"><dt>{tx(`Discount (${pct}%)`, `ڈسکاؤنٹ (${pct}%)`)}</dt><dd className="font-semibold tabular-nums">−{rupees(discount)}</dd></div>}
            <div className="flex justify-between text-black/60"><dt>{tx('Delivery (estimate, the server confirms)', 'ڈیلیوری (اندازہ، سرور پکا کرے گا)')}</dt><dd className="tabular-nums">{rupees(deliveryEst)}</dd></div>
            <div className="flex justify-between border-t border-line pt-2 text-lg font-extrabold"><dt>{tx('Total for the customer', 'کسٹمر کو کل')}</dt><dd className="tabular-nums">{rupees(subtotal - discount + deliveryEst)}</dd></div>
            {discount > 0 && <div className="flex justify-between text-sm text-black/55"><dt>{tx('Your pharmacy receives for the medicines', 'آپ کی فارمیسی کو دوائی کے')}</dt><dd className="tabular-nums">{rupees(subtotal - discount)}</dd></div>}
          </dl>
          {err && <p className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
          {blockReason && <p className="mt-3 text-sm font-semibold text-warn">{blockReason}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button disabled={!canSend} onClick={send} className="min-h-12 flex-[2_1_240px] rounded-xl px-4 bg-ok font-bold text-white disabled:cursor-not-allowed disabled:opacity-40">
              {busy ? tx('Sending…', 'بھیج رہے ہیں…') : tx('Approve and send price', 'منظور کر کے قیمت بھیجیں')}
            </button>
            <button disabled={busy} onClick={decline} className="min-h-12 flex-[1_1_180px] rounded-xl px-4 border border-line bg-white font-semibold">{tx('We don\'t have it, skip', 'ہمارے پاس نہیں، چھوڑ دیں')}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** The note a substitute line carries for the customer: "Risek کی جگہ". */
const subNote = (asked: string) => tx(`instead of ${asked}`, `${asked} کی جگہ`);

/**
 * The pharmacist types a new name on a line: from now on it is that medicine. The old catalog link goes
 * (its price was locked to the old item, and the stock would come off the wrong product); the price stays
 * for them to change. On a line the customer asked for, a different medicine is marked "Substitute" with
 * the note "X کی جگہ" by itself. Only this line changes; the other lines and their totals stay as they are.
 */
function renamed(l: Line, name: string): Partial<Line> {
  const p: Partial<Line> = { name };
  if (l.variantId) { p.variantId = null; p.priceFrom = null; }
  if (l.ai && name.trim()) {
    const asked = l.ai.brand_name ?? l.ai.raw_text;
    const other = rxIsOtherMedicine([asked], name);
    p.isSubstitute = other;
    if (!l.note.trim() || l.note === subNote(asked)) p.note = other ? subNote(asked) : '';
  }
  return p;
}

function LineCard({ n, l, days, storeId, sugg: aiSugg, set, remove }: { n: number; l: Line; days: number | null; storeId: string; sugg: CatalogSuggestion[]; set: (p: Partial<Line>) => void; remove: () => void }) {
  const ai = l.ai;
  // Hand-added medicine: look it up in the pharmacy's own catalog as the name is typed.
  const [found, setFound] = useState<CatalogSuggestion[]>([]);
  // Also for a line the pharmacist is changing: typing a substitute's name finds it in the catalog.
  const typing = !ai || l.editing;
  useEffect(() => {
    if (!typing || l.variantId || l.name.trim().length < 3) return;
    const t = setTimeout(() => { rxApi.catalog(storeId, l.name.trim()).then(setFound).catch(() => setFound([])); }, 400);
    return () => clearTimeout(t);
  }, [typing, l.name, l.variantId, storeId]);
  const [remembered, setRemembered] = useState<PriceMemory[]>([]);
  useEffect(() => {
    if (!typing || l.name.trim().length < 3) { setRemembered([]); return; }
    const t = setTimeout(() => { rxApi.priceMemory(storeId, `${l.name} ${l.strength}`.trim()).then(setRemembered).catch(() => setRemembered([])); }, 400);
    return () => clearTimeout(t);
  }, [typing, l.name, l.strength, storeId]);
  const sugg = ai ? [...aiSugg, ...found.filter((f) => !aiSugg.some((s) => s.variant_id === f.variant_id))] : found;
  const conf = ai ? Math.round(ai.confidence * 100) : null;
  const controlled = !!ai?.is_controlled_suspected;
  const decided = l.decision !== 'pending';
  const border = l.decision === 'rejected' ? 'border-line opacity-60' : l.decision === 'pending' ? (ai?.needs_review ? 'border-warn' : 'border-line') : 'border-ok';
  const showFields = l.editing || l.decision === 'added';
  const chosen = useMemo(() => sugg.find((s) => s.variant_id === l.variantId), [sugg, l.variantId]);

  return (
    <li className={`rounded-2xl border-2 bg-white p-4 ${border}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="text-sm text-black/50">{n}. {ai ? (ai.source === 'customer_typed' ? tx(`The customer wrote: "${ai.raw_text}"`, `کسٹمر نے لکھا: "${ai.raw_text}"`) : tx(`AI read: "${ai.raw_text}"`, `AI نے پڑھا: "${ai.raw_text}"`)) : tx('Added by the pharmacist', 'فارماسسٹ نے شامل کی')}</div>
          <div className="text-lg font-bold">{l.name || tx('New medicine', 'نئی دوائی')} {l.strength}</div>
          {ai && <div className="text-[15px] text-black/60">{[ai.dose, ai.frequency, ai.duration_days ? tx(`${ai.duration_days} days`, `${ai.duration_days} دن`) : null].filter(Boolean).join(' · ')}</div>}
        </div>
        {conf != null && ai?.source !== 'customer_typed' && (
          <span className={`rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${conf >= 85 ? 'bg-okbg text-ok' : 'bg-warnbg text-warn'}`}>AI {conf}%</span>
        )}
      </div>

      {controlled && (
        <p className="mt-2 rounded-lg bg-red-50 p-2 text-sm text-red-700">{tx('This looks like a controlled medicine. By law it cannot be delivered:', 'یہ کنٹرولڈ دوائی لگتی ہے۔ قانون کے مطابق ڈیلیوری پر نہیں دی جا سکتی: اسے')} <b>{tx('Remove', 'ہٹائیں')}</b>.</p>
      )}
      {!controlled && ai?.needs_review && l.decision === 'pending' && (
        <p className="mt-2 text-sm font-semibold text-warn">{ai.source === 'customer_typed' ? tx('The customer typed this: check the name and strength (mg).', 'کسٹمر نے خود لکھا ہے: نام اور طاقت (mg) چیک کریں۔') : tx('AI is not sure. Be sure to match it with the photo.', 'AI کو یقین کم ہے۔ تصویر سے ضرور ملائیں۔')}</p>
      )}

      {days && l.decision !== 'rejected' && l.isAvailable && !controlled ? <SupplyRow l={l} n={n} days={days} set={set} /> : null}

      {!showFields && l.decision !== 'rejected' && (
        <QuickPrice l={l} n={n} max={lineMax(l, days)} set={set} disabled={controlled}>
          {chosen && (chosen.stock_quantity ?? 1) > 0 && <span className="text-ok">{tx('in stock', 'اسٹاک میں')} {chosen.stock_quantity}</span>}
          {l.isSubstitute && <span className="rounded-full bg-warnbg px-2 py-0.5 text-[13px] text-warn">{tx('Substitute', 'متبادل')}</span>}
        </QuickPrice>
      )}

      {showFields && (
        <div className="mt-3 grid gap-2 sm:grid-cols-6">
          {sugg.length > 0 && (
            <label className="text-sm font-semibold sm:col-span-6">{tx('Choose from catalog', 'کیٹلاگ سے چنیں')}
              <select
                value={l.variantId ?? ''}
                onChange={(e) => {
                  const s = sugg.find((x) => x.variant_id === e.target.value);
                  set(s ? { variantId: s.variant_id, name: s.name.replace(/\s+\d.*$/, ''), strength: s.name.match(/\s(\d.*)$/)?.[1] ?? l.strength, unitLabel: s.label, unitPrice: num(s.price), isSubstitute: !!ai?.brand_name && !s.name.toLowerCase().includes(ai.brand_name.toLowerCase()) } : { variantId: null });
                }}
                className="mt-1 h-11 w-full rounded-xl border border-line bg-white px-3 font-normal"
              >
                <option value="">{tx('Without catalog (type it)', 'کیٹلاگ کے بغیر (خود لکھیں)')}</option>
                {sugg.map((s) => (
                  <option key={s.variant_id} value={s.variant_id}>
                    {s.name} · {rupees(num(s.price))}/{s.label} · {(s.stock_quantity ?? 1) > 0 ? (s.stock_quantity != null ? tx(`stock ${s.stock_quantity}`, `اسٹاک ${s.stock_quantity}`) : tx('in stock', 'اسٹاک میں')) : tx('out of stock', 'اسٹاک ختم')}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Field className="sm:col-span-3" label={tx('Medicine name', 'دوائی کا نام')} value={l.name} onChange={(v) => set(renamed(l, v))} />
          {remembered.length > 0 && !l.variantId && (
            <div className="flex flex-wrap gap-1.5 sm:col-span-6">
              {remembered.slice(0, 4).map((m) => (
                <button key={m.name + m.unit_label} type="button" onClick={() => set({ unitLabel: m.unit_label, unitPrice: m.unit_price, priceFrom: 'memory' })}
                  className="rounded-full border border-ok/40 bg-okbg px-3 py-1 text-sm text-ok">{tx('Last price:', 'پچھلی قیمت:')} {m.name} · {rupees(m.unit_price)}/{m.unit_label}</button>
              ))}
            </div>
          )}
          <Field className="sm:col-span-3" label={tx('Strength', 'طاقت (strength)')} value={l.strength} onChange={(v) => set({ strength: v })} />
          <Field className="sm:col-span-2" label={tx('Quantity', 'مقدار')} type="number" value={String(l.quantity)} onChange={(v) => set({ quantity: Math.max(1, Math.round(Number(v) || 1)) })} />
          <Field className="sm:col-span-2" label={tx('Unit', 'یونٹ')} value={l.unitLabel} onChange={(v) => set({ unitLabel: v })} />
          <Field className="sm:col-span-2" label={tx('Price per unit (Rs)', 'قیمت فی یونٹ (روپے)')} type="number" value={String(l.unitPrice)} disabled={!!l.variantId} onChange={(v) => set({ unitPrice: Math.max(0, Number(v) || 0) })} />
          <label className="flex min-h-11 items-center gap-2 text-sm sm:col-span-3"><input type="checkbox" className="h-5 w-5" checked={l.isSubstitute} onChange={(e) => set({ isSubstitute: e.target.checked })} /> {tx('Substitute (same medicine, other company)', 'متبادل (وہی دوائی، دوسری کمپنی)')}</label>
          <label className="flex min-h-11 items-center gap-2 text-sm sm:col-span-3"><input type="checkbox" className="h-5 w-5" checked={!l.isAvailable} onChange={(e) => set({ isAvailable: !e.target.checked })} /> {tx('Not in stock right now', 'اس وقت اسٹاک میں نہیں')}</label>
          <Field className="sm:col-span-6" label={tx('Note (optional)', 'نوٹ (اختیاری)')} value={l.note} onChange={(v) => set({ note: v })} />
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {ai ? (
          <>
            <Choice on={l.decision === 'confirmed'} disabled={controlled} tone="ok" onClick={() => set({ decision: 'confirmed', editing: false })}>{tx('Correct', 'صحیح ہے')}</Choice>
            <Choice on={l.decision === 'edited'} disabled={controlled} tone="warn" onClick={() => set({ decision: 'edited', editing: true })}>{tx('Change', 'بدلیں')}</Choice>
            <Choice on={l.decision === 'rejected'} tone="bad" onClick={() => set({ decision: 'rejected', editing: false })}>{tx('Remove', 'ہٹائیں')}</Choice>
            {l.decision === 'edited' && l.editing && <Choice on={false} tone="ok" onClick={() => set({ editing: false })}>{tx('OK, close', 'ٹھیک ہے، بند کریں')}</Choice>}
          </>
        ) : (
          <>
            {l.editing && <Choice on={false} tone="ok" onClick={() => set({ editing: false })}>{tx('Save', 'محفوظ کریں')}</Choice>}
            {!l.editing && <Choice on={false} tone="warn" onClick={() => set({ editing: true })}>{tx('Change', 'بدلیں')}</Choice>}
            <Choice on={false} tone="bad" onClick={remove}>{tx('Remove', 'نکال دیں')}</Choice>
          </>
        )}
        {decided && ai && <span className="self-center text-sm text-black/50">{tx('Decision:', 'فیصلہ:')} {l.decision === 'confirmed' ? 'sahi' : l.decision === 'edited' ? tx('changed', 'بدلا گیا') : tx('removed', 'ہٹایا گیا')}</span>}
      </div>
    </li>
  );
}

/**
 * One row per medicine: quantity (- / +), unit, price per unit, line total. Typing a price on a line
 * still waiting counts as "Sahi hai". Enter jumps to the next medicine's price.
 */
function QuickPrice({ l, n, max, set, disabled, children }: { l: Line; n: number; max: number | null; set: (p: Partial<Line>) => void; disabled?: boolean; children?: React.ReactNode }) {
  const accept = (p: Partial<Line>) => set({ ...p, ...(l.decision === 'pending' && !disabled ? { decision: 'confirmed' as const } : {}) });
  const next = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    const all = [...document.querySelectorAll<HTMLInputElement>('input[data-price]')];
    const i = all.indexOf(e.currentTarget);
    (all[i + 1] ?? all[i])?.focus();
    all[i + 1]?.select();
  };
  const off = !l.isAvailable;
  return (
    <div className={`mt-3 rounded-xl p-2.5 ${off ? 'bg-black/5' : 'bg-screen'}`}>
      <div className={`flex flex-wrap items-end gap-2 ${off ? 'opacity-50' : ''}`}>
        <div>
          <div className="text-[12px] font-semibold text-black/55">{tx('Quantity', 'تعداد')}</div>
          <div className="mt-0.5 flex h-11 items-center rounded-xl border border-line bg-white">
            <button type="button" aria-label={tx('Less', 'کم کریں')} disabled={disabled} onClick={() => set({ quantity: Math.max(1, l.quantity - 1) })} className="h-full w-10 text-xl font-bold disabled:opacity-30">−</button>
            <input aria-label={tx(`Medicine ${n} quantity`, `دوائی ${n} تعداد`)} inputMode="numeric" value={l.quantity || ''} placeholder="0" disabled={disabled}
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => set({ quantity: Math.max(1, Math.min(500, Math.round(Number(e.target.value.replace(/\D/g, '')) || 1))) })}
              className={`h-full w-12 border-x text-center text-lg font-bold tabular-nums ${l.quantity > 0 ? 'border-line' : 'border-warn bg-warnbg/60'}`} />
            <button type="button" aria-label={tx('More', 'زیادہ کریں')} disabled={disabled || (max != null && l.quantity >= max)} onClick={() => set({ quantity: Math.min(500, l.quantity + 1) })} className="h-full w-10 text-xl font-bold disabled:opacity-30">+</button>
          </div>
        </div>
        <label className="block">
          <span className="text-[12px] font-semibold text-black/55">{tx('Unit', 'یونٹ')}</span>
          <input list="sk-units" value={l.unitLabel} disabled={disabled} onChange={(e) => set({ unitLabel: e.target.value })}
            className="mt-0.5 block h-11 w-36 rounded-xl border border-line bg-white px-3" />
        </label>
        <label className="block">
          <span className="text-[12px] font-semibold text-black/55">{tx('Price per unit (Rs)', 'قیمت فی یونٹ (روپے)')}</span>
          <input data-price aria-label={tx(`Medicine ${n} price`, `دوائی ${n} قیمت`)} inputMode="decimal" value={l.unitPrice ? String(l.unitPrice) : ''} placeholder="0"
            disabled={disabled || !!l.variantId} onKeyDown={next} onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => { const v = Math.max(0, Number(e.target.value.replace(/[^\d.]/g, '')) || 0); accept({ unitPrice: v, priceFrom: null }); }}
            className={`mt-0.5 block h-11 w-28 rounded-xl border bg-white px-3 text-lg font-bold tabular-nums disabled:bg-screen ${l.unitPrice > 0 ? 'border-line' : 'border-warn'}`} />
        </label>
        <div className="ml-auto text-right">
          <div className="text-[12px] font-semibold text-black/55">{tx('Total', 'کل')}</div>
          <div className={`text-xl font-extrabold tabular-nums ${off ? 'line-through' : ''}`}>{rupees(off ? 0 : l.quantity * l.unitPrice)}</div>
        </div>
      </div>
      <div className="mt-1.5 flex flex-wrap gap-2 text-sm">
        {l.priceFrom === 'memory' && <span className="text-ok">{tx('Last time\'s price', 'پچھلی دفعہ والی قیمت')}</span>}
        {l.priceFrom === 'catalog' && <span className="text-ok">{tx('Catalog price', 'کیٹلاگ کی قیمت')}</span>}
        {!l.quantity && !off && <span className="font-semibold text-warn">{tx('Enter quantity', 'تعداد لکھیں')}</span>}
        {!l.unitPrice && !off && <span className="font-semibold text-warn">{tx('Enter price', 'قیمت لکھیں')}</span>}
        {off && <span className="font-semibold text-black/60">{tx('Not available: not in the bill, the customer is told', 'نہیں ہے: بل میں شامل نہیں، کسٹمر کو بتا دیا جائے گا')}</span>}
        {max != null && <span className="font-semibold text-warn">{tx('Limit:', 'حد:')} {max} {l.unitLabel}</span>}
        {children}
        {!disabled && (
          <button type="button" onClick={() => accept({ isAvailable: off })} aria-pressed={off}
            className={`ml-auto h-9 rounded-lg border px-3 font-semibold ${off ? 'border-ok bg-okbg text-ok' : 'border-line bg-white text-black/70'}`}>
            {off ? tx('Available again', 'ہے، بل میں ڈالیں') : tx('Not available', 'نہیں ہے')}
          </button>
        )}
      </div>
      <datalist id="sk-units">{UNITS.map((u) => <option key={u} value={u} />)}</datalist>
    </div>
  );
}

/**
 * Limited-days prescription: the dose for one medicine. From it the panel works out the most units
 * (days x per day / per unit, rounded up) and sets the quantity; the server checks the same sum.
 */
function SupplyRow({ l, n, days, set }: { l: Line; n: number; days: number; set: (p: Partial<Line>) => void }) {
  const max = lineMax(l, days);
  const numIn = (v: string) => { const x = Number(v.replace(/[^\d.]/g, '')); return x > 0 ? x : null; };
  return (
    <div className={`mt-3 rounded-xl border p-2.5 ${max == null ? 'border-warn bg-warnbg/60' : 'border-line bg-screen'}`}>
      <div className="flex flex-wrap items-end gap-2">
        <label className="block">
          <span className="text-[12px] font-semibold text-black/55">{tx('Per day (tablet / spoon / puff)', 'روزانہ کتنی (گولی / چمچ / پف)')}</span>
          <input aria-label={tx(`Medicine ${n} per day`, `دوائی ${n} روزانہ کتنی`)} inputMode="decimal" value={l.perDay ?? ''} placeholder={tx('e.g. 2', 'مثلاً 2')}
            onChange={(e) => set({ perDay: numIn(e.target.value) })}
            className="mt-0.5 block h-11 w-32 rounded-xl border border-line bg-white px-3 text-lg font-bold tabular-nums" />
        </label>
        <label className="block">
          <span className="text-[12px] font-semibold text-black/55">{tx('In one unit (', 'ایک یونٹ (')}{l.unitLabel || 'unit'}{tx(')', ') میں کتنی')}</span>
          <input aria-label={tx(`Medicine ${n} per unit`, `دوائی ${n} ایک یونٹ میں کتنی`)} inputMode="numeric" value={l.perUnit ?? ''} placeholder={tx('e.g. 10', 'مثلاً 10')}
            onChange={(e) => { const x = numIn(e.target.value); set({ perUnit: x ? Math.max(1, Math.round(x)) : null }); }}
            className="mt-0.5 block h-11 w-32 rounded-xl border border-line bg-white px-3 text-lg font-bold tabular-nums" />
        </label>
        <div className="ml-auto text-right text-sm">
          {max == null
            ? <span className="font-semibold text-warn">{tx('Fill in both, the quantity is set for you', 'دونوں لکھیں، تعداد خود لگے گی')}</span>
            : <span><span className="text-black/55">{days} {tx('days: at most', 'دن کے لیے زیادہ سے زیادہ')}</span><br /><b className="text-lg">{max} {l.unitLabel}</b></span>}
        </div>
      </div>
    </div>
  );
}

function Field({ label, value, onChange, type = 'text', className = '', disabled }: {
  label: string; value: string; onChange: (v: string) => void; type?: string; className?: string; disabled?: boolean;
}) {
  return (
    <label className={`block text-sm font-semibold ${className}`}>{label}
      <input type={type} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}
        className="mt-1 h-11 w-full rounded-xl border border-line px-3 text-base font-normal disabled:bg-screen" />
    </label>
  );
}

function Choice({ on, tone, children, onClick, disabled }: { on: boolean; tone: 'ok' | 'warn' | 'bad'; children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  const onCls = tone === 'ok' ? 'bg-ok text-white border-ok' : tone === 'warn' ? 'bg-warn text-white border-warn' : 'bg-red-600 text-white border-red-600';
  return (
    <button disabled={disabled} onClick={onClick} aria-pressed={on}
      className={`h-11 rounded-xl border px-4 font-semibold disabled:opacity-35 ${on ? onCls : 'border-line bg-white'}`}>
      {children}
    </button>
  );
}
