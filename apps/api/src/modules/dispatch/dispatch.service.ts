import { env } from '../../config/env';
import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import { ConflictException, forwardRef, Inject, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../../database/database.service';
import { RealtimeService } from '../realtime/realtime.service';
import { OrdersService } from '../orders/orders.service';
import { t as tt } from '../../common/i18n';
import { platformRidersOn } from '../orders/delivery-switch';

const OFFER_TTL_SEC = 30;
const RADIUS_STEPS_M = [3000, 5000, 8000]; // widen the search if nobody accepts
const MAX_ATTEMPTS = 8; // per round: after this many misses in a row the store is told (it can use its own rider)
const RE_OFFER_AFTER_SEC = 90; // a rider who missed/declined this order can be offered it again after this
const SWEEP_EVERY_MS = 20_000; // orders still waiting for a rider are re-tried this often

/**
 * Hybrid delivery.
 *  - store_rider:    vendor picks one of its own riders (assignStoreRider)
 *  - platform_rider: sequential offers to the nearest free platform rider (PostGIS riders_near),
 *                    30 s to accept, then the next rider; radius widens 3 -> 5 -> 8 km.
 *                    If nobody accepts, the store is told (dispatch.no_rider) and can use its own rider.
 */
@Injectable()
export class DispatchService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger(DispatchService.name);
  private sweeper?: NodeJS.Timeout;

  constructor(
    private db: DatabaseService,
    private rt: RealtimeService,
    @InjectQueue('dispatch') private queue: Queue,
    @Inject(forwardRef(() => OrdersService)) private orders: OrdersService,
  ) {}

  /**
   * Safety net: a packed order must never get stuck. Every 20 s, every platform-rider order that is
   * ready for pickup, has no rider and no live offer is offered again (e.g. the only rider missed the
   * offer, or came online later).
   */
  onModuleInit() {
    this.sweeper = setInterval(() => this.sweep().catch((e) => this.log.warn(`dispatch sweep: ${e}`)), SWEEP_EVERY_MS);
  }

  onModuleDestroy() {
    if (this.sweeper) clearInterval(this.sweeper);
  }

  async sweep() {
    // SAB KUCH riders switched off (pilot): packed orders still waiting for one go back to their shop's own rider.
    if (!(await platformRidersOn(this.db))) {
      const back = await this.db.query(
        `UPDATE orders SET delivery_mode = 'store_rider', rider_fee = 0, updated_at = NOW()
         WHERE status IN ('accepted', 'ready_for_pickup') AND rider_id IS NULL AND delivery_mode = 'platform_rider'
         RETURNING id, store_id`);
      for (const o of back.rows) {
        await this.db.query(`UPDATE dispatch_offers SET status = 'cancelled' WHERE order_id = $1 AND status = 'offered'`, [o.id]);
        this.rt.toStore(o.store_id, 'dispatch.no_rider', { orderId: o.id });
      }
      return;
    }
    const r = await this.db.query(
      `SELECT o.id FROM orders o
       WHERE o.status = 'ready_for_pickup' AND o.rider_id IS NULL AND o.delivery_mode = 'platform_rider'
         AND NOT EXISTS (SELECT 1 FROM dispatch_offers d WHERE d.order_id = o.id AND d.status = 'offered' AND d.expires_at > NOW())
       ORDER BY o.created_at LIMIT 50`);
    for (const row of r.rows) await this.requestPlatformRider(row.id, true);
  }

  /**
   * Offer the order to ONE rider. A packed order (ready_for_pickup) is offered by itself; the pharmacy can also
   * call a rider while it is still packing (accepted), so the rider travels while it packs.
   * Only one live offer per order at a time: callers (the sweeper, an
   * expired or declined offer, the store's button) are serialised per order, so two riders are never
   * offered the same order together.
   */
  async requestPlatformRider(orderId: string, quiet = false) {
    if (!(await platformRidersOn(this.db))) return; // riders off: the sweep hands the order back to the shop
    const res = await this.db.tx(async (c) => {
      await this.db.query(`SELECT pg_advisory_xact_lock(hashtext('dispatch:' || $1::text))`, [orderId], c);
      return this.offerOneRider(c, orderId, quiet);
    });
    if (!res) return;
    this.rt.toRider(res.riderId, 'dispatch.offer', res.payload);
    // + FCM push with the same payload so a backgrounded rider app still rings.
    await this.queue.add('offer-timeout', { offerId: res.offerId, orderId }, { delay: OFFER_TTL_SEC * 1000, jobId: `ot-${res.offerId}` });
  }

  private async offerOneRider(c: PoolClient, orderId: string, quiet: boolean) {
    const o = await this.db.one(
      `SELECT o.id, o.status, o.store_id, o.rider_id, o.payment_method, o.total_amount, o.rider_fee, o.rider_fee_solo, o.group_id,
              (o.subtotal - o.discount_amount - o.commission_amount)::float AS store_share,
              ST_X(s.location::geometry) AS s_lng, ST_Y(s.location::geometry) AS s_lat, s.store_name,
              ST_X(o.delivery_location::geometry) AS d_lng, ST_Y(o.delivery_location::geometry) AS d_lat,
              (SELECT count(*) FROM dispatch_offers d WHERE d.order_id = o.id)::int AS attempts,
              EXISTS (SELECT 1 FROM dispatch_offers d WHERE d.order_id = o.id AND d.status = 'offered' AND d.expires_at > NOW()) AS live_offer
       FROM orders o JOIN stores s ON s.id = o.store_id WHERE o.id = $1`, [orderId], c);
    if (!o || !['accepted', 'ready_for_pickup'].includes(o.status) || o.rider_id || o.live_offer) return null;
    if (o.attempts > 0 && o.attempts % MAX_ATTEMPTS === 0 && !quiet) this.noRider(o);

    const cod = o.payment_method === 'COD' ? Number(o.total_amount) : 0;
    let rider: { rider_id: string; distance_m: number } | null = null;
    // One cart, several shops: the rider already holding another shop's pack of this order (not yet picked up)
    // is asked first, so one rider collects from all the shops and comes to the customer once.
    let sameTrip = false;
    if (o.group_id) {
      rider = await this.db.one(
        `SELECT x.rider_id, ST_Distance(r.current_location, s.location)::int AS distance_m
         FROM orders x JOIN riders r ON r.id = x.rider_id JOIN stores s ON s.id = $3
         WHERE x.group_id = $1 AND x.id <> $2 AND x.status = 'rider_assigned' AND x.delivery_mode = 'platform_rider'
           AND r.is_online
           AND NOT EXISTS (SELECT 1 FROM dispatch_offers d WHERE d.order_id = $2 AND d.rider_id = x.rider_id)
         ORDER BY x.created_at LIMIT 1`, [o.group_id, orderId, o.store_id], c);
      if (rider) { sameTrip = true; rider.distance_m = Number(rider.distance_m ?? 0); }
    }
    // Online test server: testers' rider phones may be in another city, so as a last step look anywhere.
    const steps = env.TEST_RIDER_ANY_DISTANCE ? [...RADIUS_STEPS_M, 3_000_000] : RADIUS_STEPS_M;
    for (const radius of sameTrip ? [] : steps) {
      rider = await this.db.one(
        `SELECT n.rider_id, n.distance_m FROM riders_near($1, $2, $3, $4, 10) n
         WHERE NOT EXISTS (SELECT 1 FROM dispatch_offers d WHERE d.order_id = $5 AND d.rider_id = n.rider_id
                             AND d.offered_at > NOW() - make_interval(secs => $6))
         LIMIT 1`, [o.s_lng, o.s_lat, radius, cod, orderId, RE_OFFER_AFTER_SEC], c);
      if (rider) break;
    }
    if (!rider) { if (!quiet) this.noRider(o); return null; }

    // Advance-balance rider: he pays the shop its share in cash at pickup, so the offer tells him how much.
    const mode = await this.db.one(`SELECT money_mode FROM riders WHERE id = $1`, [rider.rider_id], c);
    const payStore = mode?.money_mode === 'advance' && o.payment_method === 'COD' ? Number(o.store_share) : 0;
    const offer = await this.db.one(
      `INSERT INTO dispatch_offers (order_id, rider_id, distance_to_store_m, attempt_no, expires_at)
       VALUES ($1, $2, $3, $4, NOW() + make_interval(secs => $5)) RETURNING id`,
      [orderId, rider.rider_id, rider.distance_m, o.attempts + 1, OFFER_TTL_SEC], c);
    return {
      offerId: offer.id as string, riderId: rider.rider_id,
      payload: {
        offerId: offer.id, orderId, storeName: o.store_name, storeLat: o.s_lat, storeLng: o.s_lng,
        dropLat: o.d_lat, dropLng: o.d_lng, distanceToStoreM: rider.distance_m, codAmount: cod,
        riderFee: Number(sameTrip || o.rider_fee_solo == null ? o.rider_fee : o.rider_fee_solo), ttlSec: OFFER_TTL_SEC,
        sameTrip, payStoreAmount: payStore,
      },
    };
  }

  async respondToOffer(riderId: string, offerId: string, accept: boolean) {
    let revoked: { id: string; rider_id: string }[] = [];
    const result = await this.db.tx(async (c) => {
      const off = await this.db.one(
        `SELECT d.*, o.status AS order_status, o.rider_id AS order_rider_id FROM dispatch_offers d JOIN orders o ON o.id = d.order_id
         WHERE d.id = $1 AND d.rider_id = $2 FOR UPDATE OF d, o`, [offerId, riderId], c);
      if (!off) throw new NotFoundException(tt('This order no longer exists.', 'یہ آرڈر اب موجود نہیں۔'));
      if (off.status !== 'offered' || new Date(off.expires_at) < new Date()) throw new ConflictException(tt('This order\'s time has passed.', 'اس آرڈر کا وقت نکل گیا۔'));

      if (!accept) {
        await this.db.query(`UPDATE dispatch_offers SET status='declined', responded_at=NOW() WHERE id=$1`, [offerId], c);
        return { orderId: off.order_id, accepted: false };
      }
      if (!['accepted', 'ready_for_pickup'].includes(off.order_status) || off.order_rider_id) throw new ConflictException(tt('Someone else got this order.', 'یہ آرڈر اب کسی اور کو مل گیا۔'));
      await this.db.query(`UPDATE dispatch_offers SET status='accepted', responded_at=NOW() WHERE id=$1`, [offerId], c);
      // Only one rider may ever have it: close any other offer of this order that is still open.
      const others = await this.db.query<{ id: string; rider_id: string }>(
        `UPDATE dispatch_offers SET status='cancelled' WHERE order_id=$1 AND id<>$2 AND status='offered' RETURNING id, rider_id`,
        [off.order_id, offerId], c);
      revoked = others.rows;
      // Multi-shop order: the small extra-stop share only when this rider also carries another shop's pack of
      // the same order; a rider who comes just for this shop earns the normal (solo) fee.
      await this.db.query(
        `UPDATE orders o SET rider_id = $2,
           rider_money_mode = (SELECT r.money_mode FROM riders r WHERE r.id = $2),
           rider_fee = CASE WHEN o.rider_fee_solo IS NULL OR EXISTS (
                              SELECT 1 FROM orders x WHERE x.group_id = o.group_id AND x.id <> o.id AND x.rider_id = $2
                                AND x.status IN ('rider_assigned','picked_up'))
                            THEN o.rider_fee ELSE o.rider_fee_solo END
         WHERE o.id = $1`, [off.order_id, riderId], c);
      await this.db.query(`UPDATE riders SET is_busy = TRUE WHERE id = $1`, [riderId], c);
      const rider = await this.db.one(`SELECT user_id FROM riders WHERE id = $1`, [riderId], c);
      if (off.order_status === 'ready_for_pickup') {
        await this.orders.transition(off.order_id, 'rider_assigned', rider.user_id, undefined, c);
      } else {
        // Still packing: the rider is on the way; the order becomes "rider_assigned" once the pharmacy marks it packed.
        await this.db.query(
          `INSERT INTO order_status_history (order_id, from_status, to_status, actor_user_id, note) VALUES ($1,'accepted','accepted',$2,$3)`,
          [off.order_id, rider.user_id, 'Rider aa raha hai, pharmacy pack kar rahi hai'], c);
      }
      return { orderId: off.order_id, accepted: true };
    });
    await this.queue.remove(`ot-${offerId}`).catch(() => undefined);
    for (const x of revoked) {
      this.rt.toRider(x.rider_id, 'dispatch.offer_revoked', { offerId: x.id, reason: 'taken' });
      await this.queue.remove(`ot-${x.id}`).catch(() => undefined);
    }
    if (!result.accepted) await this.requestPlatformRider(result.orderId);
    return result;
  }

  /** Called by the BullMQ worker when an offer's 30 s run out. */
  async expireOffer(offerId: string, orderId: string) {
    const r = await this.db.one(
      `UPDATE dispatch_offers SET status = 'expired' WHERE id = $1 AND status = 'offered' RETURNING rider_id`, [offerId]);
    if (!r) return; // already answered
    this.rt.toRider(r.rider_id, 'dispatch.offer_revoked', { offerId, reason: 'expired' });
    await this.requestPlatformRider(orderId);
  }

  /** Vendor assigns one of its own riders (or any rider, for has_own_riders = false fallbacks). */
  async assignStoreRider(orderId: string, riderId: string, actorUserId: string) {
    return this.db.tx(async (c) => {
      const ok = await this.db.one(
        `SELECT o.rider_id FROM orders o JOIN riders r ON r.id = $2
         WHERE o.id = $1 AND r.rider_type = 'store' AND r.store_id = o.store_id FOR UPDATE OF o`, [orderId, riderId], c);
      if (!ok) throw new ConflictException('Rider does not belong to this store');
      // A platform rider accepted it a moment ago: the order already has its one rider.
      if (ok.rider_id) throw new ConflictException(tt('A rider has already taken this order.', 'یہ آرڈر پہلے ہی ایک رائیڈر لے چکا ہے۔'));
      await this.db.query(`UPDATE orders SET rider_id = $2, delivery_mode = 'store_rider', rider_fee = 0, rider_money_mode = NULL WHERE id = $1`, [orderId, riderId], c);
      await this.db.query(`UPDATE dispatch_offers SET status = 'cancelled' WHERE order_id = $1 AND status = 'offered'`, [orderId], c);
      await this.db.query(`UPDATE riders SET is_busy = TRUE WHERE id = $1`, [riderId], c);
      await this.orders.transition(orderId, 'rider_assigned', actorUserId, 'store rider', c);
      return { ok: true };
    });
  }

  private noRider(o: { id: string; store_id: string }) {
    this.log.warn(`No platform rider for order ${o.id}`);
    this.rt.toStore(o.store_id, 'dispatch.no_rider', { orderId: o.id });
  }
}

@Processor('dispatch')
export class DispatchProcessor extends WorkerHost {
  constructor(private dispatch: DispatchService) { super(); }
  async process(job: Job<{ offerId: string; orderId: string }>) {
    if (job.name === 'offer-timeout') await this.dispatch.expireOffer(job.data.offerId, job.data.orderId);
  }
}
