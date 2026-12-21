import { api, DEMO } from './api';
import * as demo from './demo-data';
import { tx } from '@/lib/lang';

export interface Overview {
  orders: { orders_today: number; delivered_today: number; live_orders: number; cancelled_today: number; gmv_today: number; commission_today: number; avg_delivery_min: number };
  prescriptions: { rx_today: number; ocr_failed: number; ocr_confident: number; rx_converted: number; rx_expired: number };
  riders: { online: number; busy: number; awaiting_verification: number };
  stores: { open: number; awaiting_verification: number };
  hourly: { hour: number; orders: number }[];
}
export interface OrderRow {
  id: string; order_number: string; status: string; order_flow: string; total_amount: number; payment_method: string;
  created_at: string; delivered_at: string | null; store_name: string; rider_name: string | null; customer_phone: string;
  /** Pharmacies this order left before reaching store_name ('Ali Medical (mana kiya) → ...'). */
  handover_trail?: string | null; change_status?: string | null;
}
export interface RiderRow {
  id: string; full_name: string | null; phone: string; rider_type: string; vehicle_type: string; is_verified: boolean; is_online: boolean;
  is_busy: boolean; cash_in_hand: number; cod_limit: number; rating_avg: number | null; location_updated_at: string | null; delivered_today: number;
  /** credit = holds company cash up to cod_limit; advance = prepaid balance, needs min_balance. Missing on older servers. */
  money_mode?: 'credit' | 'advance'; min_balance?: number; balance?: number | null;
  lat?: number | null; lng?: number | null;
}
export interface StoreRow {
  id: string; store_name: string; vertical: string; phone: string; address: string; license_or_reg_no: string | null;
  license_expiry: string | null; is_verified: boolean; is_open: boolean; commission_rate: number | null; rating_avg: number | null; pharmacists: number;
  lat?: number; lng?: number;
}
/** [lng, lat] like GeoJSON. */
export type LngLat = [number, number];
export interface ZoneRow {
  id: number; city_id: number; name: string; base_delivery_fee: number; per_km_fee: number; is_active: boolean; area_km2: number;
  boundary: { type: 'MultiPolygon'; coordinates: LngLat[][][] }; stores: number; orders_today: number;
}
export interface ZoneInput { name?: string; polygon?: LngLat[]; baseDeliveryFee?: number; perKmFee?: number; isActive?: boolean }
export interface AuditRow {
  id: string; action: string; entity_type: string; entity_id: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null;
  created_at: string; actor_name: string | null; actor_phone: string | null; actor_role: string | null;
}
/** A tester's problem report (test start page). */
export interface FeedbackRow {
  id: number; tester_name: string; contact: string | null; app: string; severity: 'stop' | 'wrong' | 'small'; device: string | null;
  what_did: string; what_happened: string; status: 'new' | 'seen' | 'fixed' | 'not_a_bug'; owner_note: string | null; created_at: string;
}
export interface FeedbackList { rows: FeedbackRow[]; counts: Partial<Record<FeedbackRow['status'], number>> }
export interface AuditPage { rows: AuditRow[]; nextBeforeId: string | null }
export interface AuditFilter { entityType?: string; actor?: string; beforeId?: string }
export interface VerticalRow {
  id: number; name: string; slug: string; is_active: boolean; city_active: boolean | null; search_radius_m: number | null;
  commission_rate: string | number | null; default_commission_rate: string | number; min_order_amount: string | number | null; launched_at: string | null;
}
export interface PayoutRow {
  id: string; owner_type: 'store' | 'rider'; payee: string; period_start: string; period_end: string; gross_sales: string | number;
  commission: string | number; net_amount: string | number; status: string; method: string | null; account_number: string | null; transfer_ref: string | null;
}

/** A payout / refund account as the panel gets it: number masked; the whole number only via adminApi.revealBank. */
export interface BankMasked { method: 'bank' | 'jazzcash' | 'easypaisa' | 'raast'; bank_name: string | null; account_title: string; number_masked: string; checked: boolean; updated_at: string }
export type BankKind = 'customer' | 'store' | 'rider';
/** Fields every self-registration form adds (father name, all numbers, where the sign-up came from). */
export interface RegExtra { father_name?: string | null; cnic_expiry?: string | null; whatsapp_phone?: string | null; is_phone_verified?: boolean; signup_source?: string | null; bank?: BankMasked | null }

export interface RiderApplication extends RegExtra {
  id: string; kind: 'rider'; full_name: string | null; phone: string; cnic: string | null; emergency_phone: string | null; vehicle_type: string;
  vehicle_reg_no: string | null; driving_license_no: string | null; doc_urls: string[]; kyc_status: string; kyc_note: string | null; applied_at: string | null;
}
export interface StoreApplication {
  owner_father_name?: string | null; owner_alt_phone?: string | null; owner_cnic_expiry?: string | null; owner_phone_verified?: boolean; signup_source?: string | null;
  whatsapp_phone?: string | null; ntn_no?: string | null; timings_text?: string | null; bank?: BankMasked | null;
  id: string; kind: 'store'; store_name: string; address: string; store_phone: string | null; license_or_reg_no: string | null; license_expiry: string | null;
  is_24_hours: boolean; has_own_riders: boolean; doc_urls: string[]; kyc_status: string; kyc_note: string | null; applied_at: string | null;
  lat: number; lng: number; owner_name: string | null; owner_phone: string; owner_cnic: string | null; vertical: string;
  pharmacists: { name: string | null; phone: string; reg_no: string }[] | null;
}
export interface Applications { riders: RiderApplication[]; stores: StoreApplication[] }
export interface CustomerRow {
  signup_source?: string | null; is_phone_verified?: boolean;
  id: string; full_name: string | null; phone: string; email: string | null; registered_at: string | null; created_at: string; last_login_at: string | null;
  address: string | null; orders: number; delivered: number; requests: number;
}

export interface PersonRow {
  id: string; full_name: string | null; phone: string; cnic: string | null; role: string; is_active: boolean; registered_at: string | null;
  created_at: string; rider_status: string | null; stores: string | null;
}
export interface AddressRow { id: string; label: string; address_line: string; landmark: string | null; is_default: boolean; lat: number; lng: number }
export interface PersonRider {
  bank?: BankMasked | null;
  id: string; vehicle_type: string; vehicle_reg_no: string | null; driving_license_no: string | null; doc_urls: string[]; is_verified: boolean;
  kyc_status: string; kyc_note: string | null; cod_limit: number;
}
export interface PersonStore {
  bank?: BankMasked | null; whatsapp_phone?: string | null; ntn_no?: string | null; timings_text?: string | null;
  id: string; store_name: string; license_or_reg_no: string | null; license_expiry: string | null; store_phone: string | null; address: string;
  is_24_hours: boolean; has_own_riders: boolean; is_open: boolean; is_verified: boolean; kyc_status: string; kyc_note: string | null;
  doc_urls: string[]; service_radius_m: number; lat: number; lng: number;
}
export interface Person extends RegExtra {
  id: string; phone: string; full_name: string | null; email: string | null; role: string; cnic: string | null; alt_phone: string | null;
  gender: string | null; is_active: boolean; registered_at: string | null; created_at: string; last_login_at: string | null;
  addresses: AddressRow[]; rider: PersonRider | null; stores: PersonStore[];
  /** App login password (number + password login). Missing on older servers. */
  login?: { hasPassword: boolean; setAt: string | null; lockedUntil: string | null };
}

const c = (cityId: number) => `/admin/cities/${cityId}`;

const qs = (o: Record<string, string | undefined>) => {
  const e = Object.entries(o).filter(([, v]) => v);
  return e.length ? '?' + e.map(([k, v]) => `${k}=${encodeURIComponent(v!)}`).join('&') : '';
};

const DEMO_APPS: Applications = {
  riders: [{ id: 'r-demo', kind: 'rider', full_name: 'Imran Ali', phone: '+923021234567', cnic: '36302-1234567-1', emergency_phone: '+923111234567',
    vehicle_type: 'motorbike', vehicle_reg_no: 'MNM-22-1187', driving_license_no: 'MLT-445566', doc_urls: [], kyc_status: 'pending', kyc_note: null,
    applied_at: new Date().toISOString() }],
  stores: [{ id: 's-demo', kind: 'store', store_name: 'Al-Shifa Pharmacy', address: 'Shop 7, Chowk Kumharanwala, Multan', store_phone: null,
    license_or_reg_no: 'DSL-MLT-2291', license_expiry: '2027-12-31', is_24_hours: false, has_own_riders: false, doc_urls: [], kyc_status: 'pending',
    kyc_note: null, applied_at: new Date().toISOString(), lat: 30.2235, lng: 71.479, owner_name: 'Dr. Naveed Ahmed', owner_phone: '+923031234567',
    owner_cnic: '36302-1234567-1', vertical: 'Pharmacy', pharmacists: [{ name: 'Dr. Naveed Ahmed', phone: '+923031234567', reg_no: 'PPC-55123' }] }],
};

export interface RxRow {
  id: string; status: string; kind: string; created_at: string; expires_at: string; delivery_address: string | null; broadcast_radius_m: number;
  customer_name: string | null; customer_phone: string; lines: number; sent_to: number; sent_to_names: string | null; quotes: number; order_number: string | null;
}
export interface RxReachStore {
  id: string; store_name: string; vertical: string; kyc_status: string; is_verified: boolean; is_open: boolean; service_radius_m: number;
  distance_m: number; reach_m: number; got: boolean; reason: string;
}
export const RX_STATUS: Record<string, string> = {
  uploaded: tx('Photo received', 'تصویر آئی'), ocr_processing: tx('AI reading', 'AI پڑھ رہا'), ocr_done: tx('AI read it', 'AI نے پڑھ لیا'), ocr_failed: tx('AI couldn\'t read', 'AI پڑھ نہیں سکا'),
  broadcasted: tx('Sent to pharmacies', 'فارمیسیوں کو گیا'), quoted: tx('Price received', 'قیمت آ گئی'), accepted: tx('Order placed', 'آرڈر بن گیا'), expired: tx('Closed (time up)', 'بند (وقت ختم)'), cancelled: tx('Cancelled', 'منسوخ'),
};

export interface StaffRow {
  id: string; full_name: string | null; phone: string; role: string; is_active: boolean; has_password: boolean; has_2fa: boolean;
  locked: boolean | null; locked_until: string | null; last_login_at: string | null; last_login_ip: string | null;
}
export interface OrderNote { id: string; kind: 'note' | 'escalation' | 'cancel'; body: string; created_at: string; resolved_at: string | null; author: string | null; author_role: string | null }
export interface Escalation { id: string; body: string; created_at: string; order_id: string; order_number: string; status: string; author: string | null }

const DEMO_STAFF: StaffRow[] = [
  { id: 's1', full_name: 'Owner', phone: '+923005555555', role: 'super_admin', is_active: true, has_password: true, has_2fa: true, locked: false, locked_until: null, last_login_at: new Date().toISOString(), last_login_ip: '127.0.0.1' },
  { id: 's2', full_name: 'Ayesha (office)', phone: '+923006660001', role: 'ops', is_active: true, has_password: true, has_2fa: true, locked: false, locked_until: null, last_login_at: null, last_login_ip: null },
  { id: 's3', full_name: 'Bilal (call center)', phone: '+923006660002', role: 'support', is_active: true, has_password: false, has_2fa: false, locked: false, locked_until: null, last_login_at: null, last_login_ip: null },
];
const post = (path: string, b: unknown) => api(path, { method: 'POST', body: JSON.stringify(b) });

export const adminApi = {
  staff: (): Promise<{ staff: StaffRow[]; matrix?: Record<string, string[]> }> => (DEMO ? Promise.resolve({ staff: DEMO_STAFF }) : api('/admin/staff')),
  addStaff: (b: { phone: string; fullName: string; role: string }) => (DEMO ? Promise.resolve({ id: 'demo' }) : post('/admin/staff', b)),
  editStaff: (id: string, b: { role?: string; isActive?: boolean; remove?: true }) =>
    (DEMO ? Promise.resolve({ ok: true }) : api(`/admin/staff/${id}`, { method: 'PATCH', body: JSON.stringify(b) })),
  logout: (refreshToken: string) => (DEMO ? Promise.resolve({ ok: true }) : post('/staff/logout', { refreshToken })),
  /** Owner gives a staff member a one-time password (shown once). */
  oneTimePassword: (id: string): Promise<{ oneTimePassword: string; note: string }> =>
    (DEMO ? Promise.resolve({ oneTimePassword: 'Demo-Abcd-2345', note: '' }) : api<{ oneTimePassword: string; note: string }>(`/admin/staff/${id}/one-time-password`, { method: 'POST', body: '{}' })),
  resetStaff: (id: string) => (DEMO ? Promise.resolve({ ok: true }) : post(`/admin/staff/${id}/reset`, {})),
  changePassword: (oldPassword: string, newPassword: string) => (DEMO ? Promise.resolve({ ok: true }) : post('/staff/password', { oldPassword, newPassword })),
  orderNotes: (id: string): Promise<OrderNote[]> => (DEMO ? Promise.resolve([]) : api(`/admin/orders/${id}/notes`)),
  addOrderNote: (id: string, body: string, escalate: boolean) => (DEMO ? Promise.resolve({}) : post(`/admin/orders/${id}/notes`, { body, escalate })),
  cancelOrder: (id: string, reason: string) => (DEMO ? Promise.resolve({ ok: true }) : post(`/admin/orders/${id}/cancel`, { reason })),
  escalations: (city: number): Promise<Escalation[]> => (DEMO ? Promise.resolve([]) : api(`/admin/cities/${city}/escalations`)),
  resolveEscalation: (noteId: string) => (DEMO ? Promise.resolve({ ok: true }) : post(`/admin/escalations/${noteId}/resolve`, {})),
  prescriptions: (city: number): Promise<RxRow[]> => (DEMO ? Promise.resolve([]) : api(`/admin/cities/${city}/prescriptions`)),
  rxReach: (id: string): Promise<{ stores: RxReachStore[] }> => (DEMO ? Promise.resolve({ stores: [] }) : api(`/admin/prescriptions/${id}/reach`)),
  applications: (status = 'pending'): Promise<Applications> =>
    DEMO ? Promise.resolve(status === 'pending' ? DEMO_APPS : { riders: [], stores: [] }) : api(`/admin/applications?status=${status}`),
  decide: (kind: 'rider' | 'store', id: string, approve: boolean, note?: string) =>
    DEMO ? Promise.resolve(DEMO_APPS[kind === 'rider' ? 'riders' : 'stores'].splice(0)) :
      api(`/admin/applications/${kind}/${id}/decision`, { method: 'POST', body: JSON.stringify({ approve, note }) }),
  customers: (city: number, q?: string): Promise<CustomerRow[]> =>
    DEMO ? Promise.resolve([]) : api(`${c(city)}/customers${q ? `?q=${encodeURIComponent(q)}` : ''}`),
  addRider: (b: Record<string, unknown>): Promise<{ riderId: string; userId: string }> => (DEMO ? Promise.resolve({ riderId: 'demo', userId: 'demo' }) : api('/admin/riders', { method: 'POST', body: JSON.stringify(b) })),
  addStore: (b: Record<string, unknown>): Promise<{ storeId: string; ownerUserId: string }> => (DEMO ? Promise.resolve({ storeId: 'demo', ownerUserId: 'demo' }) : api('/admin/stores', { method: 'POST', body: JSON.stringify(b) })),
  addCustomer: (b: Record<string, unknown>): Promise<{ userId: string }> =>
    DEMO ? Promise.resolve({ userId: 'demo' }) : api('/admin/customers', { method: 'POST', body: JSON.stringify(b) }),
  people: (q?: string, role?: string): Promise<PersonRow[]> => (DEMO ? Promise.resolve([]) : api(`/admin/people${qs({ q, role })}`)),
  person: (id: string): Promise<Person> => api(`/admin/users/${id}`),
  /** Whole account number (owner / admin / accounts). Every look is written in the audit log. */
  revealBank: (kind: BankKind, id: string): Promise<{ account_number: string }> => api(`/admin/bank/${kind}/${id}`),
  bankChecked: (kind: BankKind, id: string): Promise<BankMasked> => api(`/admin/bank/${kind}/${id}/checked`, { method: 'POST', body: '{}' }),
  setBank: (kind: BankKind, id: string, b: Record<string, unknown>): Promise<BankMasked> =>
    api(`/admin/bank/${kind}/${id}`, { method: 'PUT', body: JSON.stringify(b) }),
  editPerson: (id: string, b: Record<string, unknown>): Promise<Person> => api(`/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify(b) }),
  /** New app login password for this person; empty = the server makes one. Shown once. */
  setPassword: (id: string, password?: string): Promise<{ password: string }> =>
    api(`/admin/users/${id}/password`, { method: 'POST', body: JSON.stringify(password ? { password } : {}) }),
  editRider: (id: string, b: Record<string, unknown>): Promise<Person> => api(`/admin/riders/${id}`, { method: 'PATCH', body: JSON.stringify(b) }),
  editStore: (id: string, b: Record<string, unknown>): Promise<Person> => api(`/admin/stores/${id}`, { method: 'PATCH', body: JSON.stringify(b) }),
  uploadDocs: (kind: 'riders' | 'stores', id: string, files: File[]): Promise<Person> => {
    const fd = new FormData();
    files.forEach((f) => fd.append('docs', f));
    return api(`/admin/${kind}/${id}/docs`, { method: 'POST', body: fd });
  },
  zones: (city: number): Promise<ZoneRow[]> => (DEMO ? demo.zones() : api(`${c(city)}/zones`)),
  createZone: (city: number, z: ZoneInput): Promise<ZoneRow> => (DEMO ? demo.createZone(z) : api(`${c(city)}/zones`, { method: 'POST', body: JSON.stringify(z) })),
  updateZone: (id: number, z: ZoneInput): Promise<ZoneRow> => (DEMO ? demo.updateZone(id, z) : api(`/admin/zones/${id}`, { method: 'PATCH', body: JSON.stringify(z) })),
  feedback: (status?: string): Promise<FeedbackList> =>
    (DEMO ? Promise.resolve({ rows: [], counts: {} }) : api(`/admin/feedback${status ? `?status=${status}` : ''}`)),
  updateFeedback: (id: number, b: { status?: FeedbackRow['status']; note?: string }) =>
    api<FeedbackRow>(`/admin/feedback/${id}`, { method: 'PATCH', body: JSON.stringify(b) }),
  audit: (f: AuditFilter = {}): Promise<AuditPage> => (DEMO ? demo.audit(f) : api(`/admin/audit${qs({ ...f, limit: '50' })}`)),
  overview: (city: number): Promise<Overview> => (DEMO ? demo.overview() : api(`${c(city)}/overview`)),
  orders: (city: number, status?: string): Promise<OrderRow[]> => (DEMO ? demo.orders(status) : api(`${c(city)}/orders${status ? `?status=${status}` : ''}`)),
  riders: (city: number): Promise<RiderRow[]> => (DEMO ? demo.riders() : api(`${c(city)}/riders`)),
  stores: (city: number): Promise<StoreRow[]> => (DEMO ? demo.stores() : api(`${c(city)}/stores`)),
  verticals: (city: number): Promise<VerticalRow[]> => (DEMO ? demo.verticals() : api(`${c(city)}/verticals`)),
  toggleVertical: (city: number, id: number, isActive: boolean) =>
    DEMO ? demo.toggleVertical(id, isActive) : api(`${c(city)}/verticals/${id}`, { method: 'PATCH', body: JSON.stringify({ isActive }) }),
  /** City commission % for a business line (null = back to the line's default). New orders only: placed orders keep theirs. */
  setVerticalCommission: (city: number, id: number, isActive: boolean, commissionRate: number | null) =>
    DEMO ? demo.setVerticalCommission(id, commissionRate)
      : api(`${c(city)}/verticals/${id}`, { method: 'PATCH', body: JSON.stringify({ isActive, commissionRate }) }),
  verifyStore: (id: string, v: boolean) => (DEMO ? demo.verify('store', id, v) : api(`/admin/stores/${id}/verify`, { method: 'PATCH', body: JSON.stringify({ isVerified: v }) })),
  verifyRider: (id: string, v: boolean) => (DEMO ? demo.verify('rider', id, v) : api(`/admin/riders/${id}/verify`, { method: 'PATCH', body: JSON.stringify({ isVerified: v }) })),
  payouts: (periodStart: string): Promise<PayoutRow[]> => (DEMO ? demo.payouts() : api(`/admin/payouts?periodStart=${periodStart}`)),
  generatePayouts: (): Promise<{ periodStart: string; created: number }> =>
    DEMO ? Promise.resolve({ periodStart: "", created: 0 }) : api(`/admin/payouts/generate`, { method: "POST" }),
  approvePayout: (id: string) => (DEMO ? demo.payoutStatus(id, 'approved') : api(`/admin/payouts/${id}/approve`, { method: 'POST' })),
  paidPayout: (id: string, transferRef: string) =>
    DEMO ? demo.payoutStatus(id, 'paid', transferRef) : api(`/admin/payouts/${id}/paid`, { method: 'POST', body: JSON.stringify({ transferRef }) }),
};

export const rupees = (n: number | string) => 'Rs ' + Math.round(Number(n) || 0).toLocaleString('en-PK');

export const STATUS_LABEL: Record<string, string> = {
  pending_payment: tx('Payment pending', 'ادائیگی باقی'), placed: tx('New', 'نیا'), accepted: tx('Packing', 'پیک ہو رہا'), ready_for_pickup: tx('Waiting for rider', 'رائیڈر کا انتظار'),
  rider_assigned: tx('Rider on the way to store', 'رائیڈر جا رہا'), picked_up: tx('On the way', 'راستے میں'), delivered: tx('Delivered', 'ڈیلیور ہو گیا'), cancelled: tx('Cancelled', 'منسوخ'), rejected: tx('Store declined', 'اسٹور نے منع کیا'), returned: tx('Returned', 'واپس'),
};
