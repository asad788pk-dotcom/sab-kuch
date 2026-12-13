import type { PoolClient } from 'pg';
import { env } from '../../config/env';
import { DatabaseService } from '../../database/database.service';

export const round2 = (n: number) => Math.round(n * 100) / 100;

/** A platform rider's earning from a delivery fee (RIDER_FEE_SHARE_PCT, default 80%). */
export const riderShare = (deliveryFee: number) => round2((deliveryFee * env.RIDER_FEE_SHARE_PCT) / 100);

/** Commission precedence: store override -> city+vertical -> vertical default. */
export async function resolveCommissionRate(db: DatabaseService, storeId: string, c?: PoolClient): Promise<number> {
  const r = await db.one<{ rate: string }>(
    `SELECT COALESCE(s.commission_rate, cv.commission_rate, v.default_commission_rate) AS rate
     FROM stores s JOIN verticals v ON v.id = s.vertical_id
     LEFT JOIN city_verticals cv ON cv.city_id = s.city_id AND cv.vertical_id = s.vertical_id
     WHERE s.id = $1`, [storeId], c);
  return Number(r?.rate ?? 10);
}

/**
 * Commission on one order or job. Percent (the old way) unless the business type is set to a fixed amount
 * per order and no store / city percent overrides it. A fixed amount is never more than the bill.
 * Returns the rate stored on the order (for a fixed amount: the share of the bill it comes to).
 */
export async function resolveCommission(db: DatabaseService, storeId: string, subtotal: number, c?: PoolClient) {
  const r = await db.one<{ override: string | null; rate: string; type: string; fixed: string }>(
    `SELECT COALESCE(s.commission_rate, cv.commission_rate) AS override, v.default_commission_rate AS rate,
            v.commission_type AS type, v.commission_fixed AS fixed
     FROM stores s JOIN verticals v ON v.id = s.vertical_id
     LEFT JOIN city_verticals cv ON cv.city_id = s.city_id AND cv.vertical_id = s.vertical_id
     WHERE s.id = $1`, [storeId], c);
  if (r && r.override == null && r.type === 'fixed') {
    const amount = round2(Math.min(Number(r.fixed), Math.max(0, subtotal)));
    return { rate: subtotal > 0 ? Math.min(99.99, round2((amount / subtotal) * 100)) : 0, amount };
  }
  const rate = Number(r?.override ?? r?.rate ?? 10);
  return { rate, amount: round2((subtotal * rate) / 100) };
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
  const fee = mode === 'self_pickup' ? 0 : round2(Number(r.base) + Math.max(0, km - 2) * Number(r.per_km));
  // A platform rider keeps RIDER_FEE_SHARE_PCT of the delivery fee (80% unless set); store riders are paid by the store.
  const riderFee = mode === 'platform_rider' ? riderShare(fee) : 0;
  return { distanceM: r.distance_m as number, zoneId: r.zone_id as number | null, deliveryFee: fee, riderFee };
}
