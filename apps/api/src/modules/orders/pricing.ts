import type { PoolClient } from 'pg';
import { env } from '../../config/env';
import { DatabaseService } from '../../database/database.service';

export const round2 = (n: number) => Math.round(n * 100) / 100;

/** A platform rider's earning from a delivery fee (RIDER_FEE_SHARE_PCT, default 80%). */
export const riderShare = (deliveryFee: number) => round2((deliveryFee * env.RIDER_FEE_SHARE_PCT) / 100);

export interface CommissionTerms {
  type: 'percent' | 'fixed';
  rate: number;            // percent of the bill (type = percent)
  fixed: number;           // rupees per order / job (type = fixed)
  min: number | null;      // never less than this (if set)
  max: number | null;      // never more than this (if set)
  /** Which rule gave it: 'plan:all:7', 'plan:store:12', 'store', 'plan:type:3', 'city', 'type'. Stored on the order. */
  source: string;
}

/**
 * The commission rule for one business right now. Precedence:
 *   0. an active plan for ALL businesses (Admin > Commission, "Sab karobar"), e.g. 0% at launch. While it runs
 *      it comes before everything below; when it ends the normal rules apply again.
 *   1. an active commission plan for this business (Admin > Commission, "Is karobar ke liye")
 *   2. the business's own percent (Karobar > commission override, the older single field)
 *   3. an active commission plan for its business type (city-specific first)
 *   4. the city's percent for the business type (city_verticals)
 *   5. the business type's default (percent or fixed, from the business type form)
 * A plan only counts between its valid_from and valid_to, so "5% for 3 months, then 8%" is two plans.
 */
export async function commissionTerms(db: DatabaseService, storeId: string, c?: PoolClient, at?: Date): Promise<CommissionTerms> {
  const when = at ?? new Date();
  const r = await db.one(
    `SELECT s.commission_rate AS store_rate, cv.commission_rate AS city_rate,
            v.commission_type AS type_kind, v.default_commission_rate AS type_rate, v.commission_fixed AS type_fixed,
            sp.id AS sp_id, sp.commission_type AS sp_type, sp.rate AS sp_rate, sp.fixed_amount AS sp_fixed, sp.min_amount AS sp_min, sp.max_amount AS sp_max,
            tp.id AS tp_id, tp.commission_type AS tp_type, tp.rate AS tp_rate, tp.fixed_amount AS tp_fixed, tp.min_amount AS tp_min, tp.max_amount AS tp_max,
            ap.id AS ap_id, ap.commission_type AS ap_type, ap.rate AS ap_rate, ap.fixed_amount AS ap_fixed, ap.min_amount AS ap_min, ap.max_amount AS ap_max
     FROM stores s JOIN verticals v ON v.id = s.vertical_id
     LEFT JOIN city_verticals cv ON cv.city_id = s.city_id AND cv.vertical_id = s.vertical_id
     LEFT JOIN LATERAL (SELECT * FROM commission_plans p WHERE p.scope = 'store' AND p.store_id = s.id AND p.is_active
                          AND p.valid_from <= $2 AND (p.valid_to IS NULL OR p.valid_to > $2)
                        ORDER BY p.valid_from DESC, p.id DESC LIMIT 1) sp ON TRUE
     LEFT JOIN LATERAL (SELECT * FROM commission_plans p WHERE p.scope = 'type' AND p.vertical_id = s.vertical_id AND p.is_active
                          AND (p.city_id IS NULL OR p.city_id = s.city_id)
                          AND p.valid_from <= $2 AND (p.valid_to IS NULL OR p.valid_to > $2)
                        ORDER BY (p.city_id IS NULL), p.valid_from DESC, p.id DESC LIMIT 1) tp ON TRUE
     LEFT JOIN LATERAL (SELECT * FROM commission_plans p WHERE p.scope = 'all' AND p.is_active
                          AND (p.city_id IS NULL OR p.city_id = s.city_id)
                          AND p.valid_from <= $2 AND (p.valid_to IS NULL OR p.valid_to > $2)
                        ORDER BY (p.city_id IS NULL), p.valid_from DESC, p.id DESC LIMIT 1) ap ON TRUE
     WHERE s.id = $1`, [storeId, when], c);
  const num = (v: unknown) => (v == null ? null : Number(v));
  const plan = (pre: 'ap' | 'sp' | 'tp', scope: string): CommissionTerms => ({
    type: r[`${pre}_type`], rate: Number(r[`${pre}_rate`]), fixed: Number(r[`${pre}_fixed`]),
    min: num(r[`${pre}_min`]), max: num(r[`${pre}_max`]), source: `plan:${scope}:${r[`${pre}_id`]}`,
  });
  const pct = (rate: unknown, source: string): CommissionTerms => ({ type: 'percent', rate: Number(rate), fixed: 0, min: null, max: null, source });
  if (!r) return pct(10, 'default');
  if (r.ap_id) return plan('ap', 'all');
  if (r.sp_id) return plan('sp', 'store');
  if (r.store_rate != null) return pct(r.store_rate, 'store');
  if (r.tp_id) return plan('tp', 'type');
  if (r.city_rate != null) return pct(r.city_rate, 'city');
  if (r.type_kind === 'fixed') return { type: 'fixed', rate: 0, fixed: Number(r.type_fixed), min: null, max: null, source: 'type' };
  return pct(r.type_rate ?? 10, 'type');
}

/**
 * The next time this business's commission changes, if one is planned: a plan that starts later, or a plan
 * running now that has an end date. Looks at up to 6 coming dates and returns the first one where the rule
 * really differs (a later type rule does not change anything for a business that has its own rule).
 */
export async function nextCommissionChange(db: DatabaseService, storeId: string, now = new Date()) {
  const dates = await db.query(
    `SELECT DISTINCT d.t FROM commission_plans p JOIN stores s ON s.id = $1,
            LATERAL (VALUES (p.valid_from), (p.valid_to)) d(t)
     WHERE p.is_active AND (p.city_id IS NULL OR p.city_id = s.city_id)
       AND (p.scope = 'all' OR (p.scope = 'type' AND p.vertical_id = s.vertical_id) OR (p.scope = 'store' AND p.store_id = s.id))
       AND d.t IS NOT NULL AND d.t > $2
     ORDER BY d.t LIMIT 6`, [storeId, now]);
  const current = await commissionTerms(db, storeId, undefined, now);
  const same = (a: CommissionTerms, b: CommissionTerms) =>
    a.type === b.type && Number(a.rate) === Number(b.rate) && Number(a.fixed) === Number(b.fixed) && a.min === b.min && a.max === b.max;
  for (const row of dates.rows) {
    const at = new Date(row.t);
    const terms = await commissionTerms(db, storeId, undefined, at);
    if (!same(terms, current)) return { from: at.toISOString(), terms };
  }
  return null;
}

/**
 * Commission on a bill. `base` is the bill AFTER any discount (never the delivery fee).
 * Percent or fixed, then the plan's minimum / maximum, and never more than the bill itself.
 * Returns the amount and the percent stored on the order (for a fixed amount: the share of the bill it comes to).
 */
export function applyCommission(t: Pick<CommissionTerms, 'type' | 'rate' | 'fixed' | 'min' | 'max'>, base: number) {
  const b = Math.max(0, round2(base));
  let amount = t.type === 'fixed' ? Number(t.fixed) : (b * Number(t.rate)) / 100;
  if (t.min != null) amount = Math.max(amount, Number(t.min));
  if (t.max != null) amount = Math.min(amount, Number(t.max));
  amount = round2(Math.min(Math.max(0, amount), b));
  const rate = t.type === 'percent' && t.min == null && t.max == null
    ? Number(t.rate)
    : b > 0 ? Math.min(99.99, round2((amount / b) * 100)) : 0;
  return { amount, rate };
}

/** Commission for an order of this business: rule + amount on (subtotal - discount). */
export async function resolveCommission(db: DatabaseService, storeId: string, subtotal: number, c?: PoolClient, discount = 0) {
  const terms = await commissionTerms(db, storeId, c);
  const base = round2(Math.max(0, subtotal - discount));
  return { ...applyCommission(terms, base), base, source: terms.source, terms };
}

/**
 * Delivery fee from the drop-off zone: base fee covers the first 2 km, then per-km.
 * Returns distance too so it can be stored on the order.
 */
export async function quoteDelivery(
  db: DatabaseService, storeId: string, lng: number, lat: number, mode: string, c?: PoolClient,
) {
  const r = await db.one(
    `SELECT ST_Distance(s.location, ST_SetSRID(ST_MakePoint($2,$3),4326)::geography)::int AS distance_m,
            z.id AS zone_id, COALESCE(z.base_delivery_fee, 100) AS base, COALESCE(z.per_km_fee, 20) AS per_km
     FROM stores s
     LEFT JOIN zones z ON z.city_id = s.city_id AND ST_Covers(z.boundary, ST_SetSRID(ST_MakePoint($2,$3),4326)::geography)
     WHERE s.id = $1`, [storeId, lng, lat], c);
  const km = r.distance_m / 1000;
  // Whole rupees: cash on delivery can't collect paisa (Rs 151.86 became Rs 152).
  const fee = mode === 'self_pickup' ? 0 : Math.ceil(Number(r.base) + Math.max(0, km - 2) * Number(r.per_km) - 1e-9);
  // A platform rider keeps RIDER_FEE_SHARE_PCT of the delivery fee (80% unless set); store riders are paid by the store.
  const riderFee = mode === 'platform_rider' ? riderShare(fee) : 0;
  return { distanceM: r.distance_m as number, zoneId: r.zone_id as number | null, deliveryFee: fee, riderFee };
}
