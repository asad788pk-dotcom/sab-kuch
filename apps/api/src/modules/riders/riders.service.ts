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
       WHERE o.rider_id = upd.id AND o.status IN ('rider_assigned','picked_up') AND ($4::uuid IS NULL OR o.id = $4)
       ORDER BY o.updated_at DESC LIMIT 1`, [riderId, lng, lat, orderId ?? null]);
    if (r) {
      await this.db.query(
        `INSERT INTO rider_location_log (rider_id, order_id, location) VALUES ($1,$2,ST_SetSRID(ST_MakePoint($3,$4),4326)::geography)`,
        [riderId, r.id, lng, lat]);
    }
    return r?.id ?? null;
  }

  async setOnline(riderId: string, online: boolean) {
    await this.db.query(`UPDATE riders SET is_online = $2 WHERE id = $1 AND is_verified`, [riderId, online]);
  }

  async activeJobs(riderId: string) {
    const r = await this.db.query(
      `SELECT o.id, o.order_number, o.status, o.payment_method, o.total_amount, o.rider_fee, o.delivery_address,
              ST_Y(o.delivery_location::geometry) AS drop_lat, ST_X(o.delivery_location::geometry) AS drop_lng,
              s.store_name, s.address AS store_address, s.phone AS store_phone,
              ST_Y(s.location::geometry) AS store_lat, ST_X(s.location::geometry) AS store_lng
       FROM orders o JOIN stores s ON s.id = o.store_id
       WHERE o.rider_id = $1 AND o.status IN ('rider_assigned','picked_up') ORDER BY o.updated_at`, [riderId]);
    return r.rows;
  }
}
