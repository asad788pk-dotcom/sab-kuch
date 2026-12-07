'use client';
import { useEffect, useMemo, useState } from 'react';
import type { ExtractedMedicine, VerifiedLine } from '@sab/shared';
import { kindLabel, num, rupees, rxApi, rxName, type CatalogSuggestion, type RxDetail } from '@/lib/rx';
import type { Session } from '@/lib/session';
import { fileUrl } from '@/lib/api';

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
}

const pickSuggestion = (s: CatalogSuggestion[] = []) => s.find((x) => (x.stock_quantity ?? 1) > 0) ?? s[0];

function fromAi(m: ExtractedMedicine, sugg: CatalogSuggestion[] = []): Line {
  const s = pickSuggestion(sugg);
  const aiName = m.brand_name ?? m.generic_name ?? m.raw_text;
  const sub = !!s && !!m.brand_name && !s.name.toLowerCase().includes(m.brand_name.toLowerCase());
  return {
    key: `ai-${m.line_index}`, ai: m, decision: 'pending', editing: false,
    name: s ? s.name.replace(/\s+\d.*$/, '') : aiName, strength: m.strength ?? '',
    quantity: m.quantity_suggested ?? 1, unitLabel: s?.label ?? m.unit ?? m.dosage_form ?? 'piece',
    unitPrice: s ? num(s.price) : 0, variantId: s?.variant_id ?? null,
    isSubstitute: sub, isAvailable: true, note: sub ? `${aiName} ki jagah` : '',
  };
}

const blank = (): Line => ({
  key: `add-${Math.random().toString(36).slice(2, 8)}`, ai: null, decision: 'added', editing: true,
  name: '', strength: '', quantity: 1, unitLabel: 'goli', unitPrice: 0, variantId: null, isSubstitute: false, isAvailable: true, note: '',
});

export function RxReview({ rx, session, now, onSent, onDeclined }: {
  rx: RxDetail; session: Session; now: number; onSent: (total: number) => void; onDeclined: () => void;
}) {
  const ex = rx.ai_extracted_data;
  const [lines, setLines] = useState<Line[]>(() => ex?.medicines.map((m) => fromAi(m, rx.suggestions[String(m.line_index)])) ?? []);
  const [img, setImg] = useState(0);
  const [zoom, setZoom] = useState(false);
  const [rotate, setRotate] = useState(0);
  const [mode, setMode] = useState<'platform_rider' | 'store_rider'>('platform_rider');
  const [eta, setEta] = useState(35);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const set = (key: string, patch: Partial<Line>) => setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  const pending = lines.filter((l) => l.decision === 'pending').length;
  const billable = lines.filter((l) => l.decision !== 'rejected' && l.decision !== 'pending');
  const subtotal = billable.filter((l) => l.isAvailable).reduce((a, l) => a + l.quantity * l.unitPrice, 0);
  const km = rx.distance_m / 1000;
  // Same zone formula as the API (pricing.ts): Rs 100 for the first 2 km, then Rs 20 per km.
  const deliveryEst = 100 + Math.max(0, km - 2) * 20;
  const left = Math.max(0, Math.round((new Date(rx.expires_at).getTime() - now) / 60_000));
  const incomplete = billable.some((l) => !l.name.trim() || l.quantity < 1 || !(l.unitPrice > 0) || !l.unitLabel.trim());
  const canSend = session.isPharmacist && pending === 0 && billable.length > 0 && !incomplete && !busy;

  const blockReason = !session.isPharmacist ? 'Sirf registered pharmacist qeemat bhej sakta hai.'
    : pending ? `${pending} dawai par abhi faisla baqi hai.`
    : !billable.length ? 'Kam az kam aik dawai honi chahiye.'
    : incomplete ? 'Har dawai ka naam, miqdar aur qeemat bharein.' : null;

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
      quantity: l.quantity,
      unit_label: l.unitLabel.trim(),
      unit_price: l.unitPrice,
      is_substitute: l.isSubstitute,
      is_available: l.isAvailable,
      ...(l.note.trim() ? { note: l.note.trim() } : {}),
    }));
    try {
      const r = await rxApi.quote(session.storeId, rx.id, { lines: out, deliveryMode: mode, etaMinutes: eta, ...(note.trim() ? { note: note.trim() } : {}) });
      onSent(r.total);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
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
          <span className={`font-semibold ${left < 10 ? 'text-brand' : 'text-black/55'}`}>{left} minute baqi · {km.toFixed(1)} km</span>
        </div>
        {rx.kind && rx.kind !== 'prescription' && (
          <p className="mb-3 rounded-xl bg-warnbg p-3 text-[15px] text-warn">
            <b>{kindLabel(rx.kind)}</b> · doctor ka nuskha nahi. Sirf woh dawaiyan dein jo baghair nuskhay di ja sakti hain; baqi ke liye customer se nuskha mangwayein.
          </p>
        )}
        {rx.image_urls.length === 0 ? (
          <div className="rounded-2xl border border-line bg-white p-4">
            <div className="mb-2 font-semibold">Customer ki list</div>
            <ol className="list-decimal space-y-1 pl-5 text-[17px]">
              {(rx.customer_items ?? []).map((it, i) => <li key={i}><b>{it.name}</b> × {it.quantity} {it.unit ?? ''}</li>)}
            </ol>
          </div>
        ) : (
        <div className="relative overflow-auto rounded-2xl border border-line bg-white" style={{ maxHeight: '70vh' }}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={fileUrl(rx.image_urls[img])}
            alt={`Nuskha photo ${img + 1}`}
            onClick={() => setZoom((z) => !z)}
            className={`block cursor-zoom-in transition-transform ${zoom ? 'max-w-none' : 'w-full'}`}
            style={{ width: zoom ? '180%' : undefined, transform: `rotate(${rotate}deg)` }}
          />
        </div>
        )}
        <div className="mt-2 flex flex-wrap gap-2">
          {rx.image_urls.length > 1 && rx.image_urls.map((_, i) => (
            <button key={i} onClick={() => setImg(i)} className={`h-11 rounded-xl border px-4 ${i === img ? 'border-brand font-semibold' : 'border-line bg-white'}`}>Photo {i + 1}</button>
          ))}
          {rx.image_urls.length > 0 && <>
          <button onClick={() => setZoom((z) => !z)} className="h-11 rounded-xl border border-line bg-white px-4">{zoom ? 'Chhota' : 'Bara karein'}</button>
          <button onClick={() => setRotate((r) => (r + 90) % 360)} className="h-11 rounded-xl border border-line bg-white px-4">Ghumayein</button>
          </>}
        </div>
        {rx.customer_note && <p className="mt-3 rounded-xl bg-white p-3 text-[15px]"><b>Customer ka note:</b> {rx.customer_note}</p>}
        {ex?.doctor_name && <p className="mt-2 text-sm text-black/55">AI ke mutabiq doctor: {ex.doctor_name} · likhai: {ex.legibility === 'clear' ? 'saaf' : ex.legibility === 'partial' ? 'thori saaf' : 'parhi nahi ja rahi'}</p>}
      </div>

      {/* Right: AI draft -> pharmacist decisions -> quotation */}
      <div className="min-w-0">
        {!ex && (
          <div className="mb-3 rounded-2xl bg-warnbg p-4 text-warn">
            <b>AI yeh nuskha parh nahi saka.</b> Photo dekh kar dawaiyan khud "Dawai shamil karein" se likhein, ya chhor dein.
          </div>
        )}
        {ex && rx.kind === 'medicine_list' && !rx.image_urls.length && <p className="mb-2 text-[15px] text-black/60">Customer ne {ex.medicines.length} dawaiyan likhi. Har aik ka naam check kar ke <b>Sahi</b>, <b>Badlein</b> ya <b>Hatayein</b> chunein.</p>}
        {ex && !(rx.kind === 'medicine_list' && !rx.image_urls.length) && <p className="mb-2 text-[15px] text-black/60">AI ne {ex.medicines.length} dawaiyan parhi. Har aik ko photo se mila kar <b>Sahi</b>, <b>Badlein</b> ya <b>Hatayein</b> chunein.</p>}

        <ol className="space-y-3">
          {lines.map((l, i) => (
            <LineCard key={l.key} n={i + 1} l={l} storeId={session.storeId} sugg={l.ai ? rx.suggestions[String(l.ai.line_index)] ?? [] : []} set={(p) => set(l.key, p)}
              remove={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} />
          ))}
        </ol>
        <button onClick={() => setLines((ls) => [...ls, blank()])} className="mt-3 h-11 w-full rounded-xl border-2 border-dashed border-line font-semibold text-black/60 hover:border-black/30">
          + Dawai shamil karein (jo AI se reh gayi)
        </button>

        <div className="mt-5 rounded-2xl border border-line bg-white p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm font-semibold">Delivery kaun karega
              <select value={mode} onChange={(e) => setMode(e.target.value as typeof mode)} className="mt-1 h-11 w-full rounded-xl border border-line bg-white px-3 text-base font-normal">
                <option value="platform_rider">SAB KUCH rider</option>
                <option value="store_rider">Hamara apna rider</option>
              </select>
            </label>
            <label className="block text-sm font-semibold">Kitni dair mein (minute)
              <input type="number" min={5} max={240} value={eta} onChange={(e) => setEta(Number(e.target.value))} className="mt-1 h-11 w-full rounded-xl border border-line px-3 text-base font-normal" />
            </label>
          </div>
          <label className="mt-3 block text-sm font-semibold">Customer ke liye note (optional)
            <input value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Maslan: Risek ki jagah Omeprazole, wahi dawai hai" className="mt-1 h-11 w-full rounded-xl border border-line px-3 text-base font-normal" />
          </label>
          <dl className="mt-4 space-y-1 text-[15px]">
            <div className="flex justify-between"><dt>Dawaiyan ({billable.filter((l) => l.isAvailable).length})</dt><dd className="font-semibold tabular-nums">{rupees(subtotal)}</dd></div>
            <div className="flex justify-between text-black/60"><dt>Delivery (andaza, server pakka karega)</dt><dd className="tabular-nums">{rupees(deliveryEst)}</dd></div>
            <div className="flex justify-between border-t border-line pt-2 text-lg font-extrabold"><dt>Customer ko total</dt><dd className="tabular-nums">{rupees(subtotal + deliveryEst)}</dd></div>
          </dl>
          {err && <p className="mt-3 rounded-lg bg-red-50 p-2 text-sm text-red-700">{err}</p>}
          {blockReason && <p className="mt-3 text-sm font-semibold text-warn">{blockReason}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            <button disabled={!canSend} onClick={send} className="min-h-12 flex-[2_1_240px] rounded-xl px-4 bg-ok font-bold text-white disabled:cursor-not-allowed disabled:opacity-40">
              {busy ? 'Bhej rahe hain…' : 'Approve kar ke qeemat bhejein'}
            </button>
            <button disabled={busy} onClick={decline} className="min-h-12 flex-[1_1_180px] rounded-xl px-4 border border-line bg-white font-semibold">Hamare paas nahi, chhor dein</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function LineCard({ n, l, storeId, sugg: aiSugg, set, remove }: { n: number; l: Line; storeId: string; sugg: CatalogSuggestion[]; set: (p: Partial<Line>) => void; remove: () => void }) {
  const ai = l.ai;
  // Hand-added medicine: look it up in the pharmacy's own catalog as the name is typed.
  const [found, setFound] = useState<CatalogSuggestion[]>([]);
  useEffect(() => {
    if (ai || l.variantId || l.name.trim().length < 3) return;
    const t = setTimeout(() => { rxApi.catalog(storeId, l.name.trim()).then(setFound).catch(() => setFound([])); }, 400);
    return () => clearTimeout(t);
  }, [ai, l.name, l.variantId, storeId]);
  const sugg = ai ? aiSugg : found;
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
          <div className="text-sm text-black/50">{n}. {ai ? (ai.source === 'customer_typed' ? `Customer ne likha: "${ai.raw_text}"` : `AI ne parha: "${ai.raw_text}"`) : 'Pharmacist ne shamil ki'}</div>
          <div className="text-lg font-bold">{l.name || 'Nayi dawai'} {l.strength}</div>
          {ai && <div className="text-[15px] text-black/60">{[ai.dose, ai.frequency, ai.duration_days ? `${ai.duration_days} din` : null].filter(Boolean).join(' · ')}</div>}
        </div>
        {conf != null && ai?.source !== 'customer_typed' && (
          <span className={`rounded-full px-2.5 py-0.5 text-[13px] font-semibold ${conf >= 85 ? 'bg-okbg text-ok' : 'bg-warnbg text-warn'}`}>AI {conf}%</span>
        )}
      </div>

      {controlled && (
        <p className="mt-2 rounded-lg bg-red-50 p-2 text-sm text-red-700">Yeh controlled dawai lagti hai. Qanoon ke mutabiq delivery par nahi di ja sakti: isay <b>Hatayein</b>.</p>
      )}
      {!controlled && ai?.needs_review && l.decision === 'pending' && (
        <p className="mt-2 text-sm font-semibold text-warn">{ai.source === 'customer_typed' ? 'Customer ne khud likha hai: naam aur taqat (mg) check karein.' : 'AI ko yaqeen kam hai. Photo se zaroor milayein.'}</p>
      )}

      {!showFields && l.decision !== 'rejected' && (
        <div className="mt-2 text-[15px]">
          {l.quantity} {l.unitLabel} × {rupees(l.unitPrice)} = <b>{rupees(l.quantity * l.unitPrice)}</b>
          {chosen && (chosen.stock_quantity ?? 1) > 0 && <span className="ml-2 text-ok">stock mein {chosen.stock_quantity}</span>}
          {l.isSubstitute && <span className="ml-2 rounded-full bg-warnbg px-2 py-0.5 text-[13px] text-warn">Mutabadil</span>}
          {!l.variantId && ai && <span className="ml-2 text-warn">catalog mein nahi mili, qeemat khud likhein</span>}
        </div>
      )}

      {showFields && (
        <div className="mt-3 grid gap-2 sm:grid-cols-6">
          {sugg.length > 0 && (
            <label className="text-sm font-semibold sm:col-span-6">Catalog se chunein
              <select
                value={l.variantId ?? ''}
                onChange={(e) => {
                  const s = sugg.find((x) => x.variant_id === e.target.value);
                  set(s ? { variantId: s.variant_id, name: s.name.replace(/\s+\d.*$/, ''), strength: s.name.match(/\s(\d.*)$/)?.[1] ?? l.strength, unitLabel: s.label, unitPrice: num(s.price), isSubstitute: !!ai?.brand_name && !s.name.toLowerCase().includes(ai.brand_name.toLowerCase()) } : { variantId: null });
                }}
                className="mt-1 h-11 w-full rounded-xl border border-line bg-white px-3 font-normal"
              >
                <option value="">Catalog ke baghair (khud likhein)</option>
                {sugg.map((s) => (
                  <option key={s.variant_id} value={s.variant_id}>
                    {s.name} · {rupees(num(s.price))}/{s.label} · {(s.stock_quantity ?? 1) > 0 ? (s.stock_quantity != null ? `stock ${s.stock_quantity}` : 'stock mein') : 'stock khatam'}
                  </option>
                ))}
              </select>
            </label>
          )}
          <Field className="sm:col-span-3" label="Dawai ka naam" value={l.name} onChange={(v) => set({ name: v })} />
          <Field className="sm:col-span-3" label="Taqat (strength)" value={l.strength} onChange={(v) => set({ strength: v })} />
          <Field className="sm:col-span-2" label="Miqdar" type="number" value={String(l.quantity)} onChange={(v) => set({ quantity: Math.max(1, Math.round(Number(v) || 1)) })} />
          <Field className="sm:col-span-2" label="Unit" value={l.unitLabel} onChange={(v) => set({ unitLabel: v })} />
          <Field className="sm:col-span-2" label="Qeemat fi unit (Rs)" type="number" value={String(l.unitPrice)} disabled={!!l.variantId} onChange={(v) => set({ unitPrice: Math.max(0, Number(v) || 0) })} />
          <label className="flex min-h-11 items-center gap-2 text-sm sm:col-span-3"><input type="checkbox" className="h-5 w-5" checked={l.isSubstitute} onChange={(e) => set({ isSubstitute: e.target.checked })} /> Mutabadil (wahi dawai, doosri company)</label>
          <label className="flex min-h-11 items-center gap-2 text-sm sm:col-span-3"><input type="checkbox" className="h-5 w-5" checked={!l.isAvailable} onChange={(e) => set({ isAvailable: !e.target.checked })} /> Is waqt stock mein nahi</label>
          <Field className="sm:col-span-6" label="Note (optional)" value={l.note} onChange={(v) => set({ note: v })} />
        </div>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {ai ? (
          <>
            <Choice on={l.decision === 'confirmed'} disabled={controlled} tone="ok" onClick={() => set({ decision: 'confirmed', editing: false })}>Sahi hai</Choice>
            <Choice on={l.decision === 'edited'} disabled={controlled} tone="warn" onClick={() => set({ decision: 'edited', editing: true })}>Badlein</Choice>
            <Choice on={l.decision === 'rejected'} tone="bad" onClick={() => set({ decision: 'rejected', editing: false })}>Hatayein</Choice>
            {l.decision === 'edited' && l.editing && <Choice on={false} tone="ok" onClick={() => set({ editing: false })}>Theek hai, band karein</Choice>}
          </>
        ) : (
          <>
            {l.editing && <Choice on={false} tone="ok" onClick={() => set({ editing: false })}>Mehfooz karein</Choice>}
            {!l.editing && <Choice on={false} tone="warn" onClick={() => set({ editing: true })}>Badlein</Choice>}
            <Choice on={false} tone="bad" onClick={remove}>Nikaal dein</Choice>
          </>
        )}
        {decided && ai && <span className="self-center text-sm text-black/50">Faisla: {l.decision === 'confirmed' ? 'sahi' : l.decision === 'edited' ? 'badla gaya' : 'hataya gaya'}</span>}
      </div>
    </li>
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
