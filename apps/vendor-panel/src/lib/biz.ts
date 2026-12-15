'use client';
import { api } from './api';
import { tx } from '@/lib/lang';

/** Partner panel for shops and services (not pharmacy): bookings, catalog, website connection. */
export interface Booking {
  id: string; booking_number: string; status: string; preferred_date: string; time_slot: string; description: string | null;
  address_text: string | null; area?: string | null; lat: number | null; lng: number | null; visit_fee: string | number; estimate: string | number | null;
  final_amount: string | number | null; commission_amount: string | number | null; category: string | null; type_name: string;
  suggested_visit_fee?: string | number | null; customer_name?: string | null; customer_phone?: string | null; distance_m?: number | null; asked_for_you?: boolean; created_at: string; expires_at: string | null;
}
export interface Variant { id: string; label: string; unitType: string; unitValue: number; price: string | number; discountPrice: string | number | null; stock: number; isAvailable: boolean }
export interface Product { id: string; name: string; description: string | null; category_id: number | null; category_name: string | null; is_available: boolean; variants: Variant[]; image_urls?: string[] | null }
export interface Category { id: number; name: string; name_ur: string | null }
export interface ApiKey { id: string; label: string; key_prefix: string; webhook_url: string | null; created_at: string; last_used_at: string | null; revoked_at: string | null }
export interface Connection {
  publicCode: string; orderPagePath: string; websiteUrl: string | null; keys: ApiKey[];
  recentOrders: { id: string; order_number: string; external_ref: string | null; status: string; total_amount: string; webhook_status: string | null }[];
}
export const UNIT_TYPES = ['piece', 'pack', 'kg', 'gram', 'liter', 'ml', 'dozen', 'box', 'bottle', 'tube', 'strip'] as const;
export const STATUS: Record<string, string> = {
  requested: tx('New job', 'نیا کام'), accepted: tx('Taken by you', 'آپ نے لیا'), on_the_way: tx('On the way', 'راستے میں'), started: tx('Work in progress', 'کام جاری'), completed: tx('Completed', 'مکمل'), cancelled: tx('Cancelled', 'کینسل'), expired: tx('Expired', 'وقت ختم'),
};
export const SLOT: Record<string, string> = { asap: tx('As soon as possible', 'جلدی'), morning: tx('Morning', 'صبح'), afternoon: tx('Afternoon', 'دوپہر'), evening: tx('Evening', 'شام') };

const post = <T,>(p: string, b: unknown = {}) => api<T>(p, { method: 'POST', body: JSON.stringify(b) });
const patch = <T,>(p: string, b: unknown) => api<T>(p, { method: 'PATCH', body: JSON.stringify(b) });

export const bookingsApi = {
  open: (store: string) => api<Booking[]>(`/provider/${store}/bookings/open`),
  mine: (store: string) => api<Booking[]>(`/provider/${store}/bookings?all=1`),
  accept: (store: string, id: string, b: { visitFee?: number; estimate?: number; note?: string }) => post(`/provider/${store}/bookings/${id}/accept`, b),
  decline: (store: string, id: string) => post(`/provider/${store}/bookings/${id}/decline`, {}),
  status: (store: string, id: string, status: 'on_the_way' | 'started') => post(`/provider/${store}/bookings/${id}/status`, { status }),
  release: (store: string, id: string, reason?: string) => post(`/provider/${store}/bookings/${id}/release`, { reason }),
  complete: (store: string, id: string, finalAmount: number, code: string) => post(`/provider/${store}/bookings/${id}/complete`, { finalAmount, code }),
};

export const catalogApi = {
  list: (store: string, q?: string) => api<{ products: Product[]; categories: Category[] }>(`/my/businesses/${store}/products${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  add: (store: string, b: { name: string; categoryId?: number; description?: string; imageUrls?: string[]; variants?: { label: string; unitType: string; unitValue: number; price: number; stockQuantity: number }[] }) =>
    post(`/stores/${store}/products`, b),
  product: (id: string, b: { name?: string; categoryId?: number | null; isAvailable?: boolean; imageUrls?: string[] }) => patch(`/my/products/${id}`, b),
  /** Uploads one product photo (camera, gallery or a picture saved from the internet); returns its address. */
  uploadPhoto: (store: string, photo: File) => {
    const f = new FormData();
    f.append('photo', photo);
    return api<{ url: string }>(`/my/businesses/${store}/product-photos`, { method: 'POST', body: f });
  },
  variant: (id: string, b: { price?: number; stockDelta?: number; isAvailable?: boolean }) => patch(`/variants/${id}`, b),
  /** Reads a price list (Excel/CSV here on the server, PDF or list photos by AI) or one product photo (mode 'photo').
   *  Nothing is saved: the shop checks the rows first. */
  readList: (store: string, files: File[], mode: 'list' | 'photo' = 'list') => {
    const f = new FormData();
    f.append('mode', mode);
    files.forEach((x) => f.append('files', x));
    return api<{ rows: DraftRow[]; ai: boolean }>(`/my/businesses/${store}/products/read`, { method: 'POST', body: f });
  },
  /** Saves the checked rows. A name the shop already has is updated (rate, extra photo), not added twice. No rate = "qeemat poochein". */
  bulk: (store: string, rows: { name: string; size?: string | null; price?: number | null; imageUrl?: string | null }[], categoryId?: number) =>
    post<{ added: number; updated: number }>(`/my/businesses/${store}/products/bulk`, { rows, ...(categoryId ? { categoryId } : {}) }),
};
export interface DraftRow { name: string; size: string | null; price: number | null; exists?: boolean }

export const connectionApi = {
  get: (store: string) => api<Connection>(`/my/businesses/${store}/connection`),
  newKey: (store: string, b: { label?: string; webhookUrl?: string }) => post<ApiKey & { apiKey: string; webhookSecret: string }>(`/my/businesses/${store}/api-keys`, b),
  editKey: (store: string, id: string, webhookUrl: string | null) => patch(`/my/businesses/${store}/api-keys/${id}`, { webhookUrl }),
  revoke: (store: string, id: string) => api(`/my/businesses/${store}/api-keys/${id}`, { method: 'DELETE' }),
  setWebsite: (store: string, websiteUrl: string | null) => patch(`/my/businesses/${store}`, { websiteUrl }),
};

/** Public link of this API (works when the panel and API share one address, as on the online test and the server). */
export function publicLink(path: string): string {
  const base = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/v1';
  if (/^https?:\/\//.test(base)) return base.replace(/\/v1\/?$/, '') + path;
  return (typeof window !== 'undefined' ? window.location.origin : '') + base.replace(/\/v1\/?$/, '') + path;
}
export const rs = (n: string | number | null | undefined) => 'Rs ' + Math.round(Number(n) || 0).toLocaleString('en-PK');
