/* Sample data for demo mode (NEXT_PUBLIC_DEMO=true). Built from a fixed seed so numbers agree across screens. */
import type { AuditFilter, AuditPage, AuditRow, LngLat, OrderRow, Overview, PayoutRow, RiderRow, StoreRow, VerticalRow, ZoneInput, ZoneRow } from './admin';
import { tx } from '@/lib/lang';

let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const pick = <T,>(a: T[]) => a[Math.floor(rnd() * a.length)];
const wait = (ms = 250) => new Promise((r) => setTimeout(r, ms));

const STORES: StoreRow[] = [
  ['Ali Medical Store', 'Nishtar Road', true, true, 2, 4.7], ['Shifa Pharmacy', 'Gulgasht Colony', true, true, 1, 4.9],
  ['Fazal Din Pharmacy', 'Cantt', true, true, 1, 4.6], ['Multan Medicos', 'Bosan Road', true, false, 1, 4.4],
  ['Al-Noor Chemist', 'Shah Rukn-e-Alam', false, false, 0, null], ['City Care Pharmacy', 'Hussain Agahi', false, false, 1, null],
].map(([n, a, v, o, ph, r], i) => ({
  id: `s${i}`, store_name: n as string, vertical: 'Pharmacy', phone: `0300 11${i}2233`, address: `${a}, Multan`,
  license_or_reg_no: `DL-MUL-${2400 + i * 37}`, license_expiry: `2027-0${(i % 8) + 1}-15`, is_verified: v as boolean, is_open: o as boolean,
  commission_rate: null, rating_avg: r as number | null, pharmacists: ph as number,
  lat: [30.1985, 30.2148, 30.1902, 30.2352, 30.1755, 30.2003][i], lng: [71.4702, 71.4768, 71.4405, 71.4921, 71.4949, 71.4592][i],
}));

const RIDERS: RiderRow[] = ['Bilal Ahmed', 'Usman Ali', 'Hamza Khan', 'Zeeshan Raza', 'Kashif Iqbal', 'Adeel Shah', 'Waqas Javed', 'Imran Saeed'].map((n, i) => ({
  id: `r${i}`, full_name: n, phone: `0301 44${i}5566`, rider_type: i === 6 ? 'store' : 'platform', vehicle_type: i % 3 ? 'bike' : 'scooter',
  is_verified: i !== 7, is_online: i < 5, is_busy: i < 2, cash_in_hand: [8420, 2600, 1340, 0, 4100, 0, 650, 0][i], cod_limit: 10000,
  rating_avg: i === 7 ? null : 4.5 + (i % 4) / 10, location_updated_at: new Date(Date.now() - i * 40_000).toISOString(), delivered_today: [9, 7, 6, 0, 5, 0, 2, 0][i],
}));

const now = new Date();
const at = (h: number, m: number) => { const d = new Date(now); d.setHours(h, m, 0, 0); return d; };
const lastHour = Math.max(9, now.getHours());
const ORDERS: OrderRow[] = Array.from({ length: 41 }, (_, i) => {
  const h = 9 + Math.floor((i / 41) * (lastHour - 9 + 1));
  const created = at(Math.min(h, lastHour), Math.floor(rnd() * 59));
  const recent = i >= 35;
  const status = recent ? pick(['placed', 'accepted', 'ready_for_pickup', 'rider_assigned', 'picked_up']) : rnd() < 0.08 ? pick(['cancelled', 'rejected']) : 'delivered';
  const rider = ['rider_assigned', 'picked_up', 'delivered'].includes(status) ? RIDERS[Math.floor(rnd() * 5)].full_name : null;
  return {
    id: `o${i}`, order_number: `SK-${2250 + i}`, status, order_flow: 'prescription_quote', total_amount: Math.round(400 + rnd() * 2600),
    payment_method: rnd() < 0.7 ? 'COD' : pick(['JAZZCASH', 'EASYPAISA']), created_at: created.toISOString(),
    delivered_at: status === 'delivered' ? new Date(created.getTime() + (28 + rnd() * 30) * 60_000).toISOString() : null,
    store_name: STORES[Math.floor(rnd() * 4)].store_name, rider_name: rider, customer_phone: `0333 ${String(1000000 + Math.floor(rnd() * 8999999)).slice(0, 7)}`,
  };
}).reverse();

const VERTICALS: VerticalRow[] = [
  [1, 'Pharmacy', 'pharmacy', true, 8], [2, 'Grocery', 'grocery', false, 10], [3, 'Cosmetics', 'cosmetics', false, 15], [4, 'Fresh Produce', 'fresh-produce', false, 12],
].map(([id, name, slug, on, com]) => ({
  id: id as number, name: name as string, slug: slug as string, is_active: true, city_active: on as boolean, search_radius_m: on ? 3000 : null,
  commission_rate: null, default_commission_rate: com as number, min_order_amount: 0, launched_at: on ? '2026-12-01T09:00:00Z' : null,
}));

const PAYOUTS: PayoutRow[] = [
  ...STORES.filter((s) => s.is_verified).map((s, i) => ({ owner_type: 'store' as const, payee: s.store_name, gross: [148200, 121900, 96400, 51200][i] })),
  ...RIDERS.slice(0, 5).map((r, i) => ({ owner_type: 'rider' as const, payee: r.full_name!, gross: [6720, 5510, 4890, 3010, 4200][i] })),
].map((p, i) => {
  const commission = p.owner_type === 'store' ? Math.round(p.gross * 0.08) : 0;
  return {
    id: `p${i}`, owner_type: p.owner_type, payee: p.payee, period_start: '2026-11-23', period_end: '2026-11-29', gross_sales: p.gross,
    commission, net_amount: p.gross - commission, status: i < 2 ? 'paid' : 'draft', method: p.owner_type === 'store' ? 'Bank (IBFT)' : 'JazzCash',
    account_number: p.owner_type === 'store' ? `PK36 MEZN ••••${4100 + i}` : `0301 ••••${560 + i}`, transfer_ref: i < 2 ? `IBFT-88${i}31` : null,
  };
});

export async function overview(): Promise<Overview> {
  await wait();
  const today = ORDERS;
  const del = today.filter((o) => o.status === 'delivered');
  const hours: Record<number, number> = {};
  for (const o of today) { const h = new Date(o.created_at).getHours(); hours[h] = (hours[h] ?? 0) + 1; }
  const gmv = del.reduce((a, o) => a + o.total_amount, 0);
  return {
    orders: {
      orders_today: today.length, delivered_today: del.length,
      live_orders: today.filter((o) => !['delivered', 'cancelled', 'rejected'].includes(o.status)).length,
      cancelled_today: today.filter((o) => ['cancelled', 'rejected'].includes(o.status)).length,
      gmv_today: gmv, commission_today: Math.round(gmv * 0.08),
      avg_delivery_min: del.reduce((a, o) => a + (new Date(o.delivered_at!).getTime() - new Date(o.created_at).getTime()) / 60_000, 0) / Math.max(1, del.length),
    },
    prescriptions: { rx_today: 58, ocr_failed: 4, ocr_confident: 47, rx_converted: today.length, rx_expired: 6 },
    riders: { online: RIDERS.filter((r) => r.is_online).length, busy: RIDERS.filter((r) => r.is_busy).length, awaiting_verification: RIDERS.filter((r) => !r.is_verified).length },
    stores: { open: STORES.filter((s) => s.is_open && s.is_verified).length, awaiting_verification: STORES.filter((s) => !s.is_verified).length },
    hourly: Object.entries(hours).map(([h, n]) => ({ hour: Number(h), orders: n })).sort((a, b) => a.hour - b.hour),
  };
}
export async function orders(status?: string) { await wait(); return ORDERS.filter((o) => !status || o.status === status); }
export async function riders() { await wait(); return RIDERS.map((r) => ({ ...r })); }
export async function stores() { await wait(); return STORES.map((s) => ({ ...s })); }
export async function verticals() { await wait(); return VERTICALS.map((v) => ({ ...v })); }
export async function toggleVertical(id: number, on: boolean) {
  await wait(400);
  const v = VERTICALS.find((x) => x.id === id)!;
  const before = { is_active: !!v.city_active };
  v.city_active = on; v.search_radius_m = v.search_radius_m ?? 3000; if (on && !v.launched_at) v.launched_at = new Date().toISOString();
  log('city_vertical.update', 'city_vertical', `1:${id}`, before, { is_active: on, search_radius_m: v.search_radius_m });
  return v;
}
export async function setVerticalCommission(id: number, rate: number | null) {
  await wait(300);
  const v = VERTICALS.find((x) => x.id === id)!;
  const before = { commission_rate: v.commission_rate ?? null };
  v.commission_rate = rate;
  log('city_vertical.update', 'city_vertical', `1:${id}`, before, { commission_rate: rate });
  return v;
}
export async function verify(kind: 'store' | 'rider', id: string, on: boolean) {
  await wait(400);
  const row = kind === 'store' ? STORES.find((s) => s.id === id) : RIDERS.find((r) => r.id === id);
  if (row) row.is_verified = on;
  log(`${kind}.verify`, kind, id, { is_verified: !on }, { is_verified: on });
  return { id, is_verified: on };
}
export async function payouts() { await wait(); return PAYOUTS.map((p) => ({ ...p })); }
export async function payoutStatus(id: string, status: string, ref?: string) {
  await wait(400);
  const p = PAYOUTS.find((x) => x.id === id)!;
  const before = { status: p.status };
  p.status = status; if (ref) p.transfer_ref = ref;
  log(status === 'paid' ? 'payout.paid' : 'payout.approve', 'payout', id, before, { status, net_amount: p.net_amount, ...(ref ? { transfer_ref: ref } : {}) });
  return p;
}

// ---------------- Zones (rough Multan neighbourhoods) ----------------
const area = (ring: LngLat[]) => {
  // Shoelace on a local km grid; good enough for a demo label.
  const k = 111.32, kx = k * Math.cos((30.2 * Math.PI) / 180);
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const [x1, y1] = ring[i], [x2, y2] = ring[(i + 1) % ring.length];
    a += x1 * kx * y2 * k - x2 * kx * y1 * k;
  }
  return Math.round(Math.abs(a / 2) * 100) / 100;
};
const inside = ([x, y]: LngLat, ring: LngLat[]) => {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const closed = (r: LngLat[]) => (r[0][0] === r[r.length - 1][0] && r[0][1] === r[r.length - 1][1] ? r : [...r, r[0]]);
const mkZone = (id: number, name: string, ring: LngLat[], base = 100, perKm = 20, active = true, ordersToday = 0): ZoneRow => ({
  id, city_id: 1, name, base_delivery_fee: base, per_km_fee: perKm, is_active: active, area_km2: area(ring),
  boundary: { type: 'MultiPolygon', coordinates: [[closed(ring)]] },
  stores: STORES.filter((s) => s.lat && inside([s.lng!, s.lat], ring)).length, orders_today: ordersToday,
});
let ZONES: ZoneRow[] = [
  mkZone(1, 'Gulgasht', [[71.462, 30.206], [71.492, 30.206], [71.494, 30.228], [71.466, 30.230]], 100, 20, true, 14),
  mkZone(2, 'Andaroon Shehar / Nishtar', [[71.452, 30.188], [71.482, 30.186], [71.484, 30.205], [71.460, 30.206], [71.450, 30.198]], 90, 20, true, 12),
  mkZone(3, 'Cantt', [[71.418, 30.176], [71.450, 30.176], [71.452, 30.200], [71.420, 30.204]], 120, 25, true, 6),
  mkZone(4, 'Bosan Road', [[71.476, 30.229], [71.512, 30.226], [71.516, 30.252], [71.480, 30.256]], 110, 20, true, 5),
  mkZone(5, 'Shah Rukn-e-Alam', [[71.482, 30.160], [71.512, 30.162], [71.510, 30.186], [71.484, 30.186]], 100, 22, false, 0),
];
let nextZone = 6;
const zoneOut = (z: ZoneRow) => ({ ...z, boundary: { ...z.boundary, coordinates: z.boundary.coordinates.map((p) => p.map((r) => r.map((c) => [...c] as LngLat))) } });
export async function zones() { await wait(); return ZONES.map(zoneOut); }
export async function createZone(z: ZoneInput) {
  await wait(400);
  if (!z.name || !z.polygon || z.polygon.length < 3) throw new Error(tx('Name and at least 3 points are needed', 'نام اور کم از کم 3 پوائنٹس چاہیئں'));
  if (ZONES.some((x) => x.name.toLowerCase() === z.name!.toLowerCase())) throw new Error(tx('A zone with this name already exists', 'اس نام کا زون پہلے سے موجود ہے'));
  const row = mkZone(nextZone++, z.name, z.polygon, z.baseDeliveryFee ?? 100, z.perKmFee ?? 20);
  ZONES = [...ZONES, row];
  log('zone.create', 'zone', String(row.id), null, slim(row));
  return zoneOut(row);
}
export async function updateZone(id: number, z: ZoneInput) {
  await wait(400);
  const i = ZONES.findIndex((x) => x.id === id);
  if (i < 0) throw new Error(tx('Zone not found', 'زون نہیں ملا'));
  const before = ZONES[i];
  const ring = z.polygon ?? before.boundary.coordinates[0][0].slice(0, -1);
  const row = mkZone(id, z.name ?? before.name, ring, z.baseDeliveryFee ?? before.base_delivery_fee, z.perKmFee ?? before.per_km_fee,
    z.isActive ?? before.is_active, before.orders_today);
  ZONES = ZONES.map((x) => (x.id === id ? row : x));
  log(z.isActive !== undefined && Object.keys(z).length === 1 ? 'zone.toggle' : 'zone.update', 'zone', String(id), slim(before), slim(row));
  return zoneOut(row);
}
const slim = (z: ZoneRow) => ({ name: z.name, base_delivery_fee: z.base_delivery_fee, per_km_fee: z.per_km_fee, is_active: z.is_active, area_km2: z.area_km2 });

// ---------------- Audit log ----------------
const ME = { actor_name: 'Asad (Admin)', actor_phone: '+923005555555', actor_role: 'admin' };
let auditId = 1000;
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const AUDIT: AuditRow[] = [
  ['payout.paid', 'payout', 'p1', { status: 'approved' }, { status: 'paid', net_amount: 112148, transfer_ref: 'IBFT-88131' }, 2900],
  ['payout.paid', 'payout', 'p0', { status: 'approved' }, { status: 'paid', net_amount: 136344, transfer_ref: 'IBFT-88031' }, 2920],
  ['payout.approve', 'payout', 'p1', { status: 'draft' }, { status: 'approved', net_amount: 112148 }, 3000],
  ['payout.approve', 'payout', 'p0', { status: 'draft' }, { status: 'approved', net_amount: 136344 }, 3010],
  ['zone.toggle', 'zone', '5', { is_active: true }, { is_active: false }, 1500, { actor_name: 'Hina (Ops)', actor_phone: '+923007777777', actor_role: 'admin' }],
  ['zone.update', 'zone', '3', { per_km_fee: 20 }, { per_km_fee: 25 }, 4200],
  ['rider.verify', 'rider', 'r6', { is_verified: false }, { is_verified: true }, 5200, { actor_name: 'Hina (Ops)', actor_phone: '+923007777777', actor_role: 'admin' }],
  ['store.verify', 'store', 's3', { is_verified: false }, { is_verified: true }, 6100],
  ['city_vertical.update', 'city_vertical', '1:1', { is_active: false }, { is_active: true, search_radius_m: 3000 }, 6 * 24 * 60],
  ['zone.create', 'zone', '1', null, { name: 'Gulgasht', base_delivery_fee: 100, per_km_fee: 20 }, 7 * 24 * 60],
].sort((a, b) => (b[5] as number) - (a[5] as number)).map(([action, et, eid, before, after, min, who]) => ({
  id: String(auditId++), action: action as string, entity_type: et as string, entity_id: eid as string,
  before: before as AuditRow['before'], after: after as AuditRow['after'], created_at: ago(min as number), ...((who as typeof ME) ?? ME),
}));

function log(action: string, entityType: string, entityId: string, before: AuditRow['before'], after: AuditRow['after']) {
  AUDIT.push({ id: String(auditId++), action, entity_type: entityType, entity_id: entityId, before, after, created_at: new Date().toISOString(), ...ME });
}

/** Names for ids in the log (the real panel resolves these from its own lists). */
export function entityName(type: string, id: string) {
  if (type === 'store') return STORES.find((s) => s.id === id)?.store_name;
  if (type === 'rider') return RIDERS.find((r) => r.id === id)?.full_name ?? undefined;
  if (type === 'zone') return ZONES.find((z) => String(z.id) === id)?.name;
  if (type === 'payout') return PAYOUTS.find((p) => p.id === id)?.payee;
  if (type === 'city_vertical') return VERTICALS.find((v) => String(v.id) === id.split(':')[1])?.name;
  return undefined;
}

export async function audit(f: AuditFilter): Promise<AuditPage> {
  await wait();
  const q = f.actor?.toLowerCase();
  const all = [...AUDIT].reverse().filter((r) =>
    (!f.entityType || r.entity_type === f.entityType) &&
    (!q || r.actor_phone?.includes(q) || r.actor_name?.toLowerCase().includes(q)) &&
    (!f.beforeId || Number(r.id) < Number(f.beforeId)));
  const rows = all.slice(0, 50);
  return { rows, nextBeforeId: all.length > 50 ? rows[rows.length - 1].id : null };
}
