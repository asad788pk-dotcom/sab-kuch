/* Sample data for demo mode (NEXT_PUBLIC_DEMO=true). Built from a fixed seed so numbers agree across screens. */
import type { OrderRow, Overview, PayoutRow, RiderRow, StoreRow, VerticalRow } from './admin';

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
  v.city_active = on; v.search_radius_m = v.search_radius_m ?? 3000; if (on && !v.launched_at) v.launched_at = new Date().toISOString();
  return v;
}
export async function verify(kind: 'store' | 'rider', id: string, on: boolean) {
  await wait(400);
  const row = kind === 'store' ? STORES.find((s) => s.id === id) : RIDERS.find((r) => r.id === id);
  if (row) row.is_verified = on;
  return { id, is_verified: on };
}
export async function payouts() { await wait(); return PAYOUTS.map((p) => ({ ...p })); }
export async function payoutStatus(id: string, status: string, ref?: string) {
  await wait(400);
  const p = PAYOUTS.find((x) => x.id === id)!; p.status = status; if (ref) p.transfer_ref = ref;
  return p;
}
