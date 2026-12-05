import type { ExtractedMedicine, PrescriptionExtraction, VerifiedLine } from '@sab/shared';
import { api, DEMO } from './api';
import * as demo from './demo-data';

/** Row of GET /pharmacy/:storeId/rx-requests */
export interface InboxRow {
  id: string;
  status: string;
  ai_flags: string[] | null;
  ai_overall_confidence: string | number | null;
  expires_at: string;
  distance_m: number;
  seen_at: string | null;
  my_quotation_id: string | null;
  my_quotation_status: string | null;
  ai_line_count: number;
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
  image_urls: string[];
  ai_extracted_data: PrescriptionExtraction | null;
  ai_flags: string[] | null;
  customer_note: string | null;
  expires_at: string;
  distance_m: number;
  suggestions: Record<string, CatalogSuggestion[]>;
}

export interface QuoteInput {
  lines: VerifiedLine[];
  deliveryMode: 'store_rider' | 'platform_rider';
  etaMinutes?: number;
  note?: string;
}

export type { ExtractedMedicine, VerifiedLine };

export const rxApi = {
  inbox: (storeId: string): Promise<InboxRow[]> =>
    DEMO ? demo.inbox() : api(`/pharmacy/${storeId}/rx-requests`),
  view: (storeId: string, id: string): Promise<RxDetail> =>
    DEMO ? demo.view(id) : api(`/pharmacy/${storeId}/rx-requests/${id}`),
  quote: (storeId: string, id: string, q: QuoteInput): Promise<{ quotationId: string; total: number }> =>
    DEMO ? demo.quote(id, q) : api(`/pharmacy/${storeId}/rx-requests/${id}/quotation`, { method: 'POST', body: JSON.stringify(q) }),
  decline: (storeId: string, id: string, reason: string): Promise<{ ok: true }> =>
    DEMO ? demo.decline(id) : api(`/pharmacy/${storeId}/rx-requests/${id}/decline`, { method: 'POST', body: JSON.stringify({ reason }) }),
};

export const rupees = (n: number) => 'Rs ' + Math.round(n).toLocaleString('en-PK');
export const num = (v: unknown) => (v == null ? 0 : Number(v) || 0);
