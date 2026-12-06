import { api, DEMO } from './api';
import * as demo from './demo-data';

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
}
export interface RiderRow {
  id: string; full_name: string | null; phone: string; rider_type: string; vehicle_type: string; is_verified: boolean; is_online: boolean;
  is_busy: boolean; cash_in_hand: number; cod_limit: number; rating_avg: number | null; location_updated_at: string | null; delivered_today: number;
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

const c = (cityId: number) => `/admin/cities/${cityId}`;

const qs = (o: Record<string, string | undefined>) => {
  const e = Object.entries(o).filter(([, v]) => v);
  return e.length ? '?' + e.map(([k, v]) => `${k}=${encodeURIComponent(v!)}`).join('&') : '';
};

export const adminApi = {
  zones: (city: number): Promise<ZoneRow[]> => (DEMO ? demo.zones() : api(`${c(city)}/zones`)),
  createZone: (city: number, z: ZoneInput): Promise<ZoneRow> => (DEMO ? demo.createZone(z) : api(`${c(city)}/zones`, { method: 'POST', body: JSON.stringify(z) })),
  updateZone: (id: number, z: ZoneInput): Promise<ZoneRow> => (DEMO ? demo.updateZone(id, z) : api(`/admin/zones/${id}`, { method: 'PATCH', body: JSON.stringify(z) })),
  audit: (f: AuditFilter = {}): Promise<AuditPage> => (DEMO ? demo.audit(f) : api(`/admin/audit${qs({ ...f, limit: '50' })}`)),
  overview: (city: number): Promise<Overview> => (DEMO ? demo.overview() : api(`${c(city)}/overview`)),
  orders: (city: number, status?: string): Promise<OrderRow[]> => (DEMO ? demo.orders(status) : api(`${c(city)}/orders${status ? `?status=${status}` : ''}`)),
  riders: (city: number): Promise<RiderRow[]> => (DEMO ? demo.riders() : api(`${c(city)}/riders`)),
  stores: (city: number): Promise<StoreRow[]> => (DEMO ? demo.stores() : api(`${c(city)}/stores`)),
  verticals: (city: number): Promise<VerticalRow[]> => (DEMO ? demo.verticals() : api(`${c(city)}/verticals`)),
  toggleVertical: (city: number, id: number, isActive: boolean) =>
    DEMO ? demo.toggleVertical(id, isActive) : api(`${c(city)}/verticals/${id}`, { method: 'PATCH', body: JSON.stringify({ isActive }) }),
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
  pending_payment: 'Payment baqi', placed: 'Naya', accepted: 'Pack ho raha', ready_for_pickup: 'Rider ka intezar',
  rider_assigned: 'Rider ja raha', picked_up: 'Raastay mein', delivered: 'Delivered', cancelled: 'Cancel', rejected: 'Store ne mana kiya', returned: 'Wapas',
};
