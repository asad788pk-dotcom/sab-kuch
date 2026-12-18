import { api, DEMO } from './api';
import { tx } from '@/lib/lang';

/** Business types (Pharmacy, Grocery, Plumber, Wholesale ...), their categories, businesses and service bookings. */
export type Kind = 'rx' | 'shop' | 'service';
export interface CategoryRow {
  id: number; name: string; name_ur: string | null; slug: string; icon: string | null; description: string | null;
  keywords: string | null; visit_fee: string | number | null; is_active: boolean; display_order: number;
  /** Boxes inside this box (sub-categories), e.g. Lipstick inside Makeup. */
  children?: CategoryRow[]; parent_id?: number | null;
}
export interface TypeRow {
  id: number; name: string; slug: string; kind: Kind; name_ur: string | null; tagline: string | null; tagline_ur?: string | null; description: string | null;
  icon: string; color: string | null; keywords: string | null; provider_label: string | null; is_active: boolean; display_order: number;
  commission_type: 'percent' | 'fixed'; default_commission_rate: string | number; commission_fixed: string | number; visit_fee: string | number;
  city_active: boolean | null; search_radius_m: number | null; city_commission_rate: string | number | null; min_order_amount: string | number | null;
  launched_at: string | null; businesses: number; pending: number; categories: CategoryRow[];
}
export interface CategoryInput {
  name: string; nameUr?: string; icon?: string; description?: string; keywords?: string; visitFee?: number | ''; isActive?: boolean;
  parentId?: number;
}
export interface TypeInput {
  name: string; nameUr?: string; kind: 'shop' | 'service'; tagline?: string; taglineUr?: string; description?: string; icon?: string; color?: string;
  keywords?: string; providerLabel?: string; commissionType: 'percent' | 'fixed'; commissionRate: number; commissionFixed: number;
  visitFee: number; minOrderAmount: number; searchRadiusM: number; cityId: number; activeInCity: boolean; categories: CategoryInput[];
}
export interface BusinessRow {
  id: string; store_name: string; address: string; business_phone: string | null; is_verified: boolean; is_open: boolean; kyc_status: string;
  description: string | null; visit_fee: string | number | null; website_url: string | null; public_code: string | null; category_ids: number[] | null;
  commission_rate: string | number | null; rx_discount_pct?: number | null; terms_version?: number | null; terms_accepted_at?: string | null; service_radius_m: number; type_id: number; type_slug: string; type_name: string; kind: Kind;
  color: string | null; icon: string; owner_name: string | null; owner_phone: string; category_names: string[] | null;
  website_keys: number; website_orders: number; created_at: string;
}
export interface BusinessInput {
  typeId: number; businessName: string; ownerName: string; ownerPhone: string; ownerCnic: string; businessPhone?: string; regNo?: string;
  address: string; lat: number; lng: number; categoryIds: number[]; description?: string; visitFee?: number | ''; websiteUrl?: string;
  serviceRadiusM: number; hasOwnRiders: boolean; makePassword: boolean;
}
export interface ApiKeyRow { id: string; label: string; key_prefix: string; webhook_url: string | null; created_at: string; last_used_at: string | null; revoked_at: string | null }
export interface Connection {
  storeId: string; storeName: string; publicCode: string; websiteUrl: string | null; orderPagePath: string; keys: ApiKeyRow[];
  recentOrders: { id: string; order_number: string; external_ref: string | null; source: string; status: string; total_amount: string; webhook_status: string | null; created_at: string }[];
}
export interface NewKey extends ApiKeyRow { apiKey: string; webhookSecret: string }
export interface BookingRow {
  id: string; booking_number: string; status: string; type_name: string; category: string | null; provider_name: string | null;
  customer_name: string | null; customer_phone: string | null; provider_phone: string | null; address_text: string; preferred_date: string;
  time_slot: string; description: string | null; visit_fee: string | number; final_amount: string | number | null;
  commission_amount: string | number | null; created_at: string; cancel_reason: string | null;
}

export const ICONS = [
  'store', 'pharmacy', 'grocery', 'cosmetics', 'fresh', 'home_repair', 'build', 'warehouse', 'plumbing', 'electric', 'paint',
  'ac', 'carpenter', 'cleaning', 'phone', 'bike', 'power', 'plastic', 'package', 'cup', 'rice', 'milk', 'oil', 'spice',
  'snack', 'makeup', 'skin', 'hair', 'perfume', 'vegetable', 'fruit', 'leaf', 'restaurant', 'bakery', 'meat', 'book',
  'school', 'car', 'truck', 'laundry', 'tailor', 'salon', 'pets', 'gift', 'sports', 'computer', 'tools', 'medical',
] as const;

export const KIND_LABEL: Record<Kind, string> = { rx: tx('Prescription (pharmacy)', 'نسخہ (فارمیسی)'), shop: tx('Shop (goods)', 'دکان (سامان)'), service: tx('Service (work at home)', 'سروس (گھر پر کام)') };
export const BOOKING_STATUS: Record<string, string> = {
  requested: tx('Finding a provider', 'فراہم کنندہ ڈھونڈ رہے'), accepted: tx('Provider accepted', 'فراہم کنندہ نے مان لیا'), on_the_way: tx('On the way', 'راستے میں'), started: tx('Work in progress', 'کام جاری'),
  completed: tx('Completed', 'مکمل'), cancelled: tx('Cancelled', 'منسوخ'), expired: tx('No one found', 'کوئی نہیں ملا'),
};
export const SLOT_LABEL: Record<string, string> = { asap: tx('As soon as possible', 'جلدی'), morning: tx('Morning', 'صبح'), afternoon: tx('Afternoon', 'دوپہر'), evening: tx('Evening', 'شام') };

const post = <T,>(p: string, b: unknown) => api<T>(p, { method: 'POST', body: JSON.stringify(b) });
const patch = <T,>(p: string, b: unknown) => api<T>(p, { method: 'PATCH', body: JSON.stringify(b) });

/* ---------- demo mode (no API): a few sample rows so every screen can be seen ---------- */
let demoTypes: TypeRow[] = [
  { id: 1, name: tx('Pharmacy', 'فارمیسی'), slug: 'pharmacy', kind: 'rx', name_ur: 'فارمیسی', tagline: 'Send a prescription, medicine at home', tagline_ur: 'نسخہ بھیجیں، دوا گھر پر', description: null, icon: 'pharmacy', color: '#E4572E',
    keywords: null, provider_label: tx('Pharmacy', 'فارمیسی'), is_active: true, display_order: 1, commission_type: 'percent', default_commission_rate: 8, commission_fixed: 0, visit_fee: 0,
    city_active: true, search_radius_m: 5000, city_commission_rate: null, min_order_amount: 0, launched_at: '2026-12-01', businesses: 4, pending: 0, categories: [] },
  { id: 5, name: 'Home Services', slug: 'home-services', kind: 'service', name_ur: 'گھریلو سروس', tagline: 'Plumber, electrician, painter at home', tagline_ur: 'پلمبر، الیکٹریشن، پینٹر گھر پر', description: null, icon: 'home_repair', color: '#2E86AB',
    keywords: null, provider_label: tx('Technician', 'مستری'), is_active: true, display_order: 5, commission_type: 'percent', default_commission_rate: 10, commission_fixed: 0, visit_fee: 300,
    city_active: true, search_radius_m: 15000, city_commission_rate: null, min_order_amount: 0, launched_at: '2026-12-13', businesses: 2, pending: 0,
    categories: [
      { id: 14, name: 'Plumber', name_ur: 'پلمبر', slug: 'plumber', icon: 'plumbing', description: null, keywords: null, visit_fee: null, is_active: true, display_order: 1 },
      { id: 15, name: 'Electrician', name_ur: 'الیکٹریشن', slug: 'electrician', icon: 'electric', description: null, keywords: null, visit_fee: null, is_active: true, display_order: 2 },
    ] },
];
const demoBiz: BusinessRow[] = [
  { id: 'demo-31', store_name: 'Akram Plumbing Services', address: 'Gulgasht, Multan', business_phone: null, is_verified: true, is_open: true, kyc_status: 'approved',
    description: null, visit_fee: 300, website_url: null, public_code: 'akram31', category_ids: [14], commission_rate: null, service_radius_m: 15000,
    type_id: 5, type_slug: 'home-services', type_name: 'Home Services', kind: 'service', color: '#2E86AB', icon: 'home_repair', owner_name: 'Akram', owner_phone: '+923000000031',
    category_names: ['Plumber'], website_keys: 0, website_orders: 0, created_at: '2026-12-13' },
];
const wait = () => new Promise((r) => setTimeout(r, 200));

export const platformApi = {
  types: async (city: number): Promise<TypeRow[]> => (DEMO ? (await wait(), demoTypes.map((t) => ({ ...t }))) : api(`/admin/business-types?cityId=${city}`)),
  createType: async (b: TypeInput): Promise<{ id: number }> => {
    if (!DEMO) return post('/admin/business-types', b);
    const id = Math.max(...demoTypes.map((t) => t.id)) + 1;
    demoTypes = [...demoTypes, { ...demoTypes[1], id, name: b.name, slug: b.name.toLowerCase(), kind: b.kind, icon: b.icon ?? 'store', color: b.color ?? '#6B4E9B',
      tagline: b.tagline ?? null, city_active: b.activeInCity, businesses: 0, categories: b.categories.map((c, i) => ({ ...demoTypes[1].categories[0], id: 100 + i, name: c.name })) }];
    return { id };
  },
  editType: (id: number, b: Omit<Partial<TypeInput>, 'providerLabel'> & { isActive?: boolean; providerLabel?: string | null }) =>
    (DEMO ? Promise.resolve({ ok: true }) : patch(`/admin/business-types/${id}`, b)),
  addCategory: (typeId: number, b: CategoryInput) => (DEMO ? Promise.resolve({ ok: true }) : post(`/admin/business-types/${typeId}/categories`, b)),
  editCategory: (id: number, b: Partial<CategoryInput>) => (DEMO ? Promise.resolve({ ok: true }) : patch(`/admin/categories/${id}`, b)),
  /** Test servers only: is this the home test or the internet test? (The list is public there and 404 elsewhere.) */
  isTestServer: async (): Promise<boolean> => (DEMO ? false : api('/test/accounts').then(() => true, () => false)),
  /** Test servers only: makes 5 ready test businesses of this type (numbers 0300000GGG1-5), or tells which ones it has. */
  testAccounts: (id: number) => post<{ message: string; from: string; to: string }>(`/admin/business-types/${id}/test-accounts`, {}),
  /** City switch, radius and city commission (the older per-city screen's endpoint). */
  cityType: (city: number, id: number, b: { isActive: boolean; searchRadiusM?: number; commissionRate?: number | null; minOrderAmount?: number }) =>
    (DEMO ? Promise.resolve({ ok: true }) : patch(`/admin/cities/${city}/verticals/${id}`, b)),

  businesses: async (city: number, type?: string, q?: string): Promise<BusinessRow[]> => {
    if (DEMO) { await wait(); return demoBiz.filter((b) => !type || b.type_slug === type); }
    const p = new URLSearchParams({ cityId: String(city) });
    if (type) p.set('type', type);
    if (q) p.set('q', q);
    return api(`/admin/businesses?${p}`);
  },
  createBusiness: (b: BusinessInput): Promise<{ storeId: string; password?: string | null }> =>
    (DEMO ? Promise.resolve({ storeId: 'demo', password: 'demo-pass-1234' }) : post('/admin/businesses', b)),
  editBusiness: (id: string, b: { categoryIds?: number[]; description?: string | null; visitFee?: number | '' | null; websiteUrl?: string | null; serviceRadiusM?: number }) =>
    (DEMO ? Promise.resolve({ ok: true }) : patch(`/admin/businesses/${id}`, b)),
  businessCommission: (id: string, commissionRate: number | null) =>
    (DEMO ? Promise.resolve({ ok: true }) : patch(`/admin/businesses/${id}/commission`, { commissionRate })),
  rxDiscount: (id: string, rxDiscountPct: number) =>
    (DEMO ? Promise.resolve({ ok: true }) : patch(`/admin/businesses/${id}/rx-discount`, { rxDiscountPct })),
  connection: (id: string): Promise<Connection> =>
    (DEMO ? Promise.resolve({ storeId: id, storeName: 'Demo', publicCode: 'akram31', websiteUrl: null, orderPagePath: '/v1/w/akram31', keys: [], recentOrders: [] })
      : api(`/admin/businesses/${id}/connection`)),
  newKey: (id: string, b: { label?: string; webhookUrl?: string }): Promise<NewKey> =>
    (DEMO ? Promise.resolve({ id: 'k', label: b.label ?? tx('Website', 'ویب سائٹ'), key_prefix: 'sk_demo', webhook_url: b.webhookUrl ?? null, created_at: '', last_used_at: null, revoked_at: null,
      apiKey: 'sk_demo_key_shown_once', webhookSecret: 'whsec_demo' }) : post(`/admin/businesses/${id}/api-keys`, b)),
  editKey: (id: string, keyId: string, webhookUrl: string | null) =>
    (DEMO ? Promise.resolve({ ok: true }) : patch(`/admin/businesses/${id}/api-keys/${keyId}`, { webhookUrl })),
  revokeKey: (id: string, keyId: string) =>
    (DEMO ? Promise.resolve({ ok: true }) : api(`/admin/businesses/${id}/api-keys/${keyId}`, { method: 'DELETE' })),

  bookings: async (status?: string, q?: string): Promise<BookingRow[]> => {
    if (DEMO) { await wait(); return []; }
    const p = new URLSearchParams();
    if (status) p.set('status', status);
    if (q) p.set('q', q);
    return api(`/admin/bookings?${p}`);
  },
  cancelBooking: (id: string, reason: string) => (DEMO ? Promise.resolve({ ok: true }) : post(`/admin/bookings/${id}/cancel`, { reason })),
};

/** The address customers and websites use for this API (http://host:4000/v1 -> the order page link). */
export function publicLink(path: string): string {
  const base = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/v1';
  if (/^https?:\/\//.test(base)) return base.replace(/\/v1\/?$/, '') + path;
  return (typeof window !== 'undefined' ? window.location.origin : '') + base.replace(/\/v1\/?$/, '') + path;
}
