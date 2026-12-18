import type { ExtractedMedicine, PrescriptionExtraction, VerifiedLine } from '@sab/shared';
import { api, DEMO } from './api';
import * as demo from './demo-data';
import { tx } from '@/lib/lang';

/** Row of GET /pharmacy/:storeId/rx-requests */
export type RxKind = 'prescription' | 'medicine_list' | 'medicine_photo';

export interface InboxRow {
  id: string;
  status: string;
  kind?: RxKind;
  /** Days of medicine the customer asked for; null = full course on the prescription. */
  supply_days?: number | null;
  ai_flags: string[] | null;
  ai_overall_confidence: string | number | null;
  expires_at: string;
  distance_m: number;
  seen_at: string | null;
  my_quotation_id: string | null;
  my_quotation_status: string | null;
  ai_line_count: number;
  /** The AI is still reading the photo (lines arrive in a few seconds). */
  ai_reading?: boolean;
  ai_error?: string | null;
  /** Timers: press "Qubool karein" before accept_by, then send prices before quote_by. */
  notified_at?: string;
  accepted_at?: string | null;
  accept_by: string;
  quote_by?: string | null;
}

export interface CatalogSuggestion {
  variant_id: string;
  name: string;
  label: string;
  price: string | number;
  stock_quantity: number | null;
  score: number;
}

/** GET /pharmacy/:storeId/rx-requests/:id */
export interface RxDetail {
  id: string;
  status: string;
  kind?: RxKind;
  /** Days of medicine the customer asked for; null = full course. The bill can't give more than that. */
  supply_days?: number | null;
  customer_items?: { name: string; quantity: number; unit?: string }[] | null;
  image_urls: string[];
  ai_extracted_data: PrescriptionExtraction | null;
  ai_flags: string[] | null;
  customer_note: string | null;
  expires_at: string;
  distance_m: number;
  suggestions: Record<string, CatalogSuggestion[]>;
  /** This pharmacy's last price for the medicine on each AI line (by line_index). */
  memory?: Record<string, { unit_label: string; unit_price: number }>;
  /** How many more times this pharmacy can press "Nuskha dobara parhein" on this request. */
  rereads_left?: number;
  /** The discount box: the minimum percent agreed with the admin, and this customer's delivery fee by our rider. */
  discount?: { min_pct: number; delivery_fee: number | null };
}

export interface PriceMemory { name: string; unit_label: string; unit_price: number }
export interface ChatMessage { id: string; sender: 'customer' | 'store'; body: string | null; audio_url: string | null; audio_sec: number | null; image_url?: string | null; created_at: string }

export interface QuoteInput {
  lines: VerifiedLine[];
  deliveryMode: 'store_rider' | 'platform_rider';
  etaMinutes?: number;
  note?: string;
  /** Percent off the full medicine rate, shown to the customer as its own line. */
  discountPct?: number;
}

export type { ExtractedMedicine, VerifiedLine };

export const rxApi = {
  inbox: (storeId: string): Promise<InboxRow[]> =>
    DEMO ? demo.inbox() : api(`/pharmacy/${storeId}/rx-requests`),
  view: (storeId: string, id: string): Promise<RxDetail> =>
    DEMO ? demo.view(id) : api(`/pharmacy/${storeId}/rx-requests/${id}`),
  /** "Nuskha dobara parhein": the AI reads the photo again for this pharmacy; returns the new view. */
  reread: (storeId: string, id: string): Promise<RxDetail> =>
    DEMO ? demo.view(id) : api(`/pharmacy/${storeId}/rx-requests/${id}/reread`, { method: 'POST' }),
  quote: (storeId: string, id: string, q: QuoteInput): Promise<{ quotationId: string; total: number }> =>
    DEMO ? demo.quote(id, q) : api(`/pharmacy/${storeId}/rx-requests/${id}/quotation`, { method: 'POST', body: JSON.stringify(q) }),
  /** Search this pharmacy's own catalog (for medicines the pharmacist adds by hand). */
  catalog: async (storeId: string, q: string): Promise<CatalogSuggestion[]> => {
    if (DEMO) return [];
    type Row = { name: string; variants: { id: string; label: string; price: string | number; discountPrice: string | number | null; inStock: boolean }[] };
    const rows = await api<Row[]>(`/stores/${storeId}/products?q=${encodeURIComponent(q)}`);
    return rows.flatMap((p) => p.variants.map((v) => ({
      variant_id: v.id, name: p.name, label: v.label, price: v.discountPrice ?? v.price, stock_quantity: v.inStock ? null : 0, score: 1,
    }))).slice(0, 8);
  },
  accept: (storeId: string, id: string): Promise<{ ok: true; quoteBy?: string }> =>
    DEMO ? Promise.resolve({ ok: true }) : api(`/pharmacy/${storeId}/rx-requests/${id}/accept`, { method: 'POST' }),
  priceMemory: (storeId: string, q: string): Promise<PriceMemory[]> =>
    DEMO ? Promise.resolve([]) : api(`/pharmacy/${storeId}/price-memory?q=${encodeURIComponent(q)}`),
  chat: (storeId: string, id: string): Promise<ChatMessage[]> =>
    DEMO ? Promise.resolve([]) : api(`/pharmacy/${storeId}/rx-requests/${id}/chat`),
  say: (storeId: string, id: string, msg: { body?: string; audio?: Blob; audioSec?: number; photo?: File }): Promise<ChatMessage> => {
    const fd = new FormData();
    if (msg.body) fd.append('body', msg.body);
    if (msg.photo) fd.append('photo', msg.photo);
    if (msg.audio) { fd.append('audio', msg.audio, 'voice.webm'); fd.append('audioSec', String(msg.audioSec ?? 0)); }
    return api(`/pharmacy/${storeId}/rx-requests/${id}/chat`, { method: 'POST', body: fd });
  },
  decline: (storeId: string, id: string, reason: string): Promise<{ ok: true }> =>
    DEMO ? demo.decline(id) : api(`/pharmacy/${storeId}/rx-requests/${id}/decline`, { method: 'POST', body: JSON.stringify({ reason }) }),
};

/** Short, readable name for a request (UUIDs are too long to say on the phone). */
export const rxName = (id: string, kind?: RxKind) =>
  (id.length > 20 ? (kind === 'medicine_list' ? tx('List #', 'فہرست #') : kind === 'medicine_photo' ? tx('Pack #', 'ڈبہ #') : tx('Rx #', 'نسخہ #')) + id.slice(0, 6).toUpperCase() : id);

/** What the customer sent, in plain words. */
export const kindLabel = (k?: RxKind) =>
  k === 'medicine_list' ? tx('Medicines typed by the customer', 'کسٹمر نے دوائیاں خود لکھیں') : k === 'medicine_photo' ? tx('Photo of a medicine pack/strip', 'دوائی کے ڈبے/پتے کی تصویر') : tx('Doctor\'s prescription', 'ڈاکٹر کا نسخہ');

/** "3 din ki dawai" / "1 mahine ki dawai" / "Nuskhay ke mutabiq poori dawai" (same words as the API). */
export const supplyLabel = (days?: number | null) =>
  !days ? tx('Full course as prescribed', 'نسخے کے مطابق پوری دوائی')
    : days % 30 === 0 ? (days === 30 ? tx('1 month of medicine', '1 مہینے کی دوائی') : tx(`${days / 30} months of medicine`, `${days / 30} مہینے کی دوائی`))
    : tx(`${days} days of medicine`, `${days} دن کی دوائی`);

/** Most units for the chosen days (same formula as the API): ceil(days x per day / per unit), at least 1. */
export const maxUnits = (days: number, perDay: number, perUnit: number) =>
  Math.max(1, Math.ceil((days * perDay) / perUnit - 1e-6));

/** Doses a day from the AI's reading: "1+0+1" -> 2, "BD" -> 2, "TDS" -> 3 (times "2 tab" if written). Null if unclear. */
export function perDayFromAi(frequency?: string | null, dose?: string | null): number | null {
  const f = (frequency ?? '').trim().toLowerCase();
  if (!f) return null;
  const plus = f.match(/^(\d+(?:\.\d+)?)(?:\s*[+-]\s*(\d+(?:\.\d+)?)){1,4}$/);
  if (plus) return f.split(/[+-]/).reduce((a, x) => a + (Number(x.trim()) || 0), 0) || null;
  const times = /\b(qid|4\s*times)\b/.test(f) ? 4 : /\b(tds|tid|thrice|3\s*times)\b/.test(f) ? 3
    : /\b(bd|bid|twice|2\s*times)\b/.test(f) ? 2 : /\b(od|qd|once|daily|hs|at night|1\s*time)\b/.test(f) ? 1 : null;
  if (times == null) return null;
  const n = Number((dose ?? '').match(/^\s*(\d+(?:\.\d+)?)/)?.[1] ?? 1);
  return n > 0 ? times * n : times;
}

/** Doses in one unit from its name: "strip of 10" / "patta (10)" -> 10, "goli" / "tablet" -> 1. Null if unclear. */
export function perUnitFromLabel(label?: string | null): number | null {
  const l = (label ?? '').toLowerCase();
  const n = l.match(/(\d+)/)?.[1];
  if (n && Number(n) >= 1) return Number(n);
  return /\b(goli|tablet|tab|capsule|cap|adad|piece|injection|sachet|drip)\b/.test(l) ? 1 : null;
}

export const rupees = (n: number) => 'Rs ' + Math.round(n).toLocaleString('en-PK');
export const num = (v: unknown) => (v == null ? 0 : Number(v) || 0);
