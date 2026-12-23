import { orderTimerSql } from '../orders/timers';
import { Injectable } from '@nestjs/common';
import { DatabaseService } from '../../database/database.service';

@Injectable()
export class RidersService {
  constructor(private db: DatabaseService) {}

  /**
   * Store the latest GPS point; while on a job also append to the breadcrumb log.
   * Returns the active order id so the gateway can fan out to the order room.
   */
  async updateLocation(riderId: string, lat: number, lng: number, orderId?: string): Promise<string | null> {
    const r = await this.db.one(
      `WITH upd AS (
         UPDATE riders SET current_location = ST_SetSRID(ST_MakePoint($2,$3),4326)::geography, location_updated_at = NOW()
         WHERE id = $1 RETURNING id)
       SELECT o.id FROM orders o, upd
       WHERE o.rider_id = upd.id AND o.status IN ('accepted','rider_assigned','picked_up') AND ($4::uuid IS NULL OR o.id = $4)
       ORDER BY o.updated_at DESC LIMIT 1`, [riderId, lng, lat, orderId ?? null]);
    if (r) {
      await this.db.query(
        `INSERT INTO rider_location_log (rider_id, order_id, location) VALUES ($1,$2,ST_SetSRID(ST_MakePoint($3,$4),4326)::geography)`,
        [riderId, r.id, lng, lat]);
    }
    return r?.id ?? null;
  }

  /**
   * Points the phone collected while the socket was down (app in background, weak signal).
   * Oldest first. Older-than-current points only go to the breadcrumb log; the newest one
   * also becomes the rider's current location. Returns the active order and newest point.
   */
  async recordBatch(riderId: string, pts: { lat: number; lng: number; at: Date; orderId?: string }[]) {
    if (!pts.length) return null;
    const sorted = [...pts].sort((a, b) => a.at.getTime() - b.at.getTime());
    const last = sorted[sorted.length - 1];
    return this.db.tx(async (c) => {
      const cur = await this.db.one(
        `UPDATE riders SET current_location = ST_SetSRID(ST_MakePoint($2,$3),4326)::geography, location_updated_at = $4
         WHERE id = $1 AND (location_updated_at IS NULL OR location_updated_at < $4) RETURNING id`,
        [riderId, last.lng, last.lat, last.at], c);
      const o = await this.db.one(
        `SELECT id FROM orders WHERE rider_id = $1 AND status IN ('accepted','rider_assigned','picked_up')
         ORDER BY updated_at DESC LIMIT 1`, [riderId], c);
      if (o) {
        await this.db.query(
          `INSERT INTO rider_location_log (rider_id, order_id, location, recorded_at)
           SELECT $1, $2, ST_SetSRID(ST_MakePoint(p.lng, p.lat),4326)::geography, p.at
           FROM jsonb_to_recordset($3::jsonb) AS p(lat float8, lng float8, at timestamptz)`,
          [riderId, o.id, JSON.stringify(sorted.map((p) => ({ lat: p.lat, lng: p.lng, at: p.at.toISOString() })))], c);
      }
      return { orderId: (o?.id as string) ?? null, latest: cur ? last : null };
    });
  }

  async setOnline(riderId: string, online: boolean) {
    await this.db.query(`UPDATE riders SET is_online = $2 WHERE id = $1 AND is_verified`, [riderId, online]);
  }

  async activeJobs(riderId: string) {
    const r = await this.db.query(
      `SELECT o.id, o.order_number, o.status, o.payment_method, o.total_amount, o.rider_fee, o.delivery_address,
              ST_Y(o.delivery_location::geometry) AS drop_lat, ST_X(o.delivery_location::geometry) AS drop_lng,
              s.store_name, s.address AS store_address,
              -- No phone numbers to riders: calls go through the company helpline.
              split_part(COALESCE(cu.full_name, ''), ' ', 1) AS customer_first_name,
              ST_Y(s.location::geometry) AS store_lat, ST_X(s.location::geometry) AS store_lng,
              o.delivery_otp_attempts, COALESCE(o.rider_money_mode, 'credit') AS money_mode,
              -- Advance-balance rider on a cash order: the shop's share he pays in cash at pickup (bill - commission).
              CASE WHEN o.rider_money_mode = 'advance' AND o.payment_method = 'COD' AND o.delivery_mode = 'platform_rider'
                   THEN (o.subtotal - o.discount_amount - o.commission_amount)::float ELSE 0 END AS pay_store_amount,
              CASE WHEN o.rider_money_mode = 'advance' AND o.payment_method = 'COD' AND o.delivery_mode = 'platform_rider'
                   THEN (o.commission_amount + o.delivery_fee - o.rider_fee)::float ELSE 0 END AS company_cut,
              -- How many medicines are in the sealed pack (the rider checks the count, never opens it).
              (SELECT COALESCE(sum(i.quantity), 0)::int FROM order_items i WHERE i.order_id = o.id) AS item_count,
              ${orderTimerSql('o')}
       FROM orders o JOIN stores s ON s.id = o.store_id JOIN users cu ON cu.id = o.customer_id
       WHERE o.rider_id = $1 AND o.status IN ('accepted','rider_assigned','picked_up') ORDER BY o.updated_at`, [riderId]);
    return r.rows;
  }
}
