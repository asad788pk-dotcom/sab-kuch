import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import type { PoolClient } from 'pg';
import type { BookingStatus } from '@sab/shared';
import type { AuthUser } from '../../common/auth/auth.types';
import { piiSearchSql } from '../../common/security/pii';
import { DatabaseService } from '../../database/database.service';
import { applyCommission, commissionTerms, round2 } from '../orders/pricing';
import { RealtimeService } from '../realtime/realtime.service';
import { LedgerService } from '../wallet/ledger.service';
import { t as tt } from '../../common/i18n';

export interface NewBooking {
  typeSlug: string; categoryId?: number; storeId?: string;
  addressText: string; lat: number; lng: number;
  preferredDate: string; timeSlot: 'asap' | 'morning' | 'afternoon' | 'evening'; description: string;
}

const NEXT: Record<string, BookingStatus[]> = {
  accepted: ['on_the_way', 'started'],
  on_the_way: ['started'],
};

/**
 * Services (plumber, electrician, mechanic ...): the customer describes the job, nearby providers of that
 * kind see the request, the first one to accept gets it. He goes, does the work, and the customer gives him
 * a 4-digit code when it is done (proof of the visit). Payment is cash to the provider; our commission is
 * booked against his wallet (he owes it, like a shop with its own riders).
 */
@Injectable()
export class BookingsService {
  constructor(private db: DatabaseService, private rt: RealtimeService, private ledger: LedgerService) {}

  // ------------------------------------------------------------------ customer
  async create(customerId: string, b: NewBooking, cityId?: number) {
    const today = new Date(Date.now() + 5 * 3600_000).toISOString().slice(0, 10); // Pakistan date
    const max = new Date(Date.now() + 5 * 3600_000 + 30 * 86400_000).toISOString().slice(0, 10);
    if (b.preferredDate < today || b.preferredDate > max) throw new BadRequestException({ message: tt('Choose a date within the next 30 days', 'آج سے 30 دن تک کی تاریخ چنیں'), field: 'preferredDate' });
    const out = await this.db.tx(async (c) => {
      const t = await this.db.one(
        `SELECT v.id, v.kind, v.visit_fee, cv.city_id, cv.search_radius_m, ci.slug AS city_slug
         FROM verticals v JOIN city_verticals cv ON cv.vertical_id = v.id AND cv.is_active
         JOIN cities ci ON ci.id = cv.city_id
         WHERE v.slug = $1 AND v.is_active AND ($2::int IS NULL OR cv.city_id = $2)
         ORDER BY cv.city_id LIMIT 1`, [b.typeSlug, cityId ?? null], c);
      if (!t) throw new BadRequestException(tt('This service is not in your city yet.', 'یہ سروس ابھی آپ کے شہر میں نہیں۔'));
      if (t.kind !== 'service') throw new BadRequestException(tt('This is not a service business.', 'یہ سروس والا کاروبار نہیں۔'));
      if (b.categoryId && !(await this.db.one(`SELECT 1 FROM categories WHERE id = $1 AND vertical_id = $2 AND is_active`, [b.categoryId, t.id], c))) {
        throw new BadRequestException({ message: tt('Job type is not valid', 'کام کی قسم درست نہیں'), field: 'categoryId' });
      }
      if (b.storeId) {
        const s = await this.db.one(`SELECT 1 FROM stores WHERE id = $1 AND vertical_id = $2 AND is_verified`, [b.storeId, t.id], c);
        if (!s) throw new BadRequestException(tt('This provider was not found', 'یہ پرووائیڈر نہیں ملا'));
      }
      const open = await this.db.one(
        `SELECT count(*)::int AS n FROM service_bookings WHERE customer_id = $1 AND status IN ('requested','accepted','on_the_way','started')`,
        [customerId], c);
      if (open.n >= 5) throw new BadRequestException(tt('You already have 5 bookings in progress. Complete or cancel them first.', 'آپ کی 5 بکنگز پہلے سے چل رہی ہیں۔ پہلے انہیں مکمل یا کینسل کریں۔'));
      const bk = await this.db.one(
        `INSERT INTO service_bookings (booking_number, customer_id, vertical_id, category_id, city_id, requested_store_id,
            address_text, location, preferred_date, time_slot, description, search_radius_m, expires_at)
         VALUES (next_booking_number($1), $2, $3, $4, $5, $6, $7, ST_SetSRID(ST_MakePoint($8,$9),4326)::geography,
            $10, $11, $12, $13, LEAST(($10::date + 1)::timestamptz + INTERVAL '5 hours', NOW() + INTERVAL '24 hours'))
         RETURNING id, booking_number, status, completion_code, created_at, expires_at`,
        [t.city_slug, customerId, t.id, b.categoryId ?? null, t.city_id, b.storeId ?? null, b.addressText, b.lng, b.lat,
         b.preferredDate, b.timeSlot, b.description, Math.max(Number(t.search_radius_m ?? 10000), 3000)], c);
      await this.event(c, bk.id, 'requested', customerId);
      return bk;
    });
    const sent = await this.offer(out.id);
    return { ...out, providersNotified: sent };
  }

  async mine(customerId: string) {
    const r = await this.db.query(
      `${this.select()} WHERE b.customer_id = $1 ORDER BY b.created_at DESC LIMIT 50`, [customerId]);
    return r.rows.map(forCustomer);
  }

  async cancelByCustomer(customerId: string, id: string, reason?: string) {
    const row = await this.db.tx(async (c) => {
      const b = await this.db.one(`SELECT * FROM service_bookings WHERE id = $1 AND customer_id = $2 FOR UPDATE`, [id, customerId], c);
      if (!b) throw new NotFoundException();
      if (!['requested', 'accepted', 'on_the_way'].includes(b.status)) throw new BadRequestException(tt('The job has started and cannot be cancelled now. Talk to the provider.', 'کام شروع ہو چکا ہے، اب کینسل نہیں ہو سکتا۔ پرووائیڈر سے بات کریں۔'));
      await this.db.query(
        `UPDATE service_bookings SET status = 'cancelled', cancel_reason = $2, cancelled_by = $3, updated_at = NOW() WHERE id = $1`,
        [id, reason ?? 'Customer ne cancel kiya', customerId], c);
      await this.event(c, id, 'cancelled', customerId, reason);
      return b;
    });
    this.closed(row, 'cancelled');
    this.status(row, 'cancelled', reason);
    return { ok: true };
  }

  // ------------------------------------------------------------------ provider
  /** Requests a provider can take: his type, his kinds of work, within reach, not declined, still open. */
  async openFor(storeId: string) {
    const r = await this.db.query(
      // Before a provider accepts he sees only the area, not the house address or the customer's number.
      `SELECT b.id, b.booking_number, b.preferred_date::text AS preferred_date, b.time_slot, b.description, b.created_at, b.expires_at,
              (SELECT z.name FROM zones z WHERE z.city_id = b.city_id AND ST_Covers(z.boundary, b.location) LIMIT 1) AS area,
              c.name AS category, c.name_ur AS category_ur, ST_Distance(b.location, s.location)::int AS distance_m,
              COALESCE(b.requested_store_id = s.id, FALSE) AS asked_for_you,
              COALESCE(s.visit_fee, c.visit_fee, v.visit_fee) AS suggested_visit_fee
       FROM stores s JOIN service_bookings b ON b.vertical_id = s.vertical_id AND b.status = 'requested' AND b.expires_at > NOW()
       JOIN verticals v ON v.id = b.vertical_id LEFT JOIN categories c ON c.id = b.category_id
       WHERE s.id = $1 AND s.is_verified
         AND (b.requested_store_id IS NULL OR b.requested_store_id = s.id)
         AND (b.category_id IS NULL OR s.category_ids = '{}' OR b.category_id = ANY (s.category_ids))
         AND ST_DWithin(b.location, s.location, GREATEST(s.service_radius_m, b.search_radius_m))
         AND NOT EXISTS (SELECT 1 FROM service_booking_declines d WHERE d.booking_id = b.id AND d.store_id = s.id)
       ORDER BY asked_for_you DESC, b.created_at LIMIT 50`, [storeId]);
    return r.rows;
  }

  async forStore(storeId: string, all = false) {
    const r = await this.db.query(
      `${this.select(true)} WHERE b.store_id = $1 ${all ? '' : "AND b.status IN ('accepted','on_the_way','started')"}
       ORDER BY b.updated_at DESC LIMIT 100`, [storeId]);
    return r.rows.map(forProvider);
  }

  async accept(storeId: string, actor: string, id: string, a: { visitFee?: number; estimate?: number; note?: string }) {
    const row = await this.db.tx(async (c) => {
      const s = await this.db.one(
        `SELECT s.id, s.store_name, s.visit_fee FROM stores s WHERE s.id = $1 AND s.is_verified`, [storeId], c);
      if (!s) throw new ForbiddenException(tt('Your account has not been approved yet.', 'آپ کا اکاؤنٹ ابھی منظور نہیں ہوا۔'));
      const open = (await this.openFor(storeId)).some((x) => x.id === id);
      if (!open) throw new ConflictException(tt('This job is no longer available (someone else took it or it closed).', 'یہ کام اب دستیاب نہیں (کسی اور نے لے لیا یا بند ہو گیا)۔'));
      // The commission rule is frozen when the job is taken (Admin > Commission), and applied to the final bill.
      const t = await commissionTerms(this.db, storeId, c);
      const b = await this.db.one(
        `UPDATE service_bookings SET status = 'accepted', store_id = $2, accepted_at = NOW(), updated_at = NOW(),
            visit_fee = $3, estimate = $4, provider_note = $5,
            commission_type = $6, commission_rate = $7, commission_fixed = $8, commission_min = $9, commission_max = $10,
            commission_source = $11
         WHERE id = $1 AND status = 'requested' AND store_id IS NULL RETURNING *`,
        [id, storeId, a.visitFee ?? s.visit_fee ?? null, a.estimate ?? null, a.note ?? null,
         t.type, t.type === 'percent' ? t.rate : 0, t.type === 'fixed' ? t.fixed : 0, t.min, t.max, t.source], c);
      if (!b) throw new ConflictException(tt('Someone else took this job.', 'یہ کام کسی اور نے لے لیا۔'));
      await this.event(c, id, 'accepted', actor, 'Job accepted');
      return b;
    });
    this.closed(row, 'taken', storeId);
    this.status(row, 'accepted');
    return { ok: true, bookingId: id };
  }

  async decline(storeId: string, id: string) {
    await this.db.query(
      `INSERT INTO service_booking_declines (booking_id, store_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [id, storeId]);
    return { ok: true };
  }

  async move(storeId: string, actor: string, id: string, to: BookingStatus) {
    const row = await this.db.tx(async (c) => {
      const b = await this.db.one(`SELECT * FROM service_bookings WHERE id = $1 AND store_id = $2 FOR UPDATE`, [id, storeId], c);
      if (!b) throw new NotFoundException();
      if (!(NEXT[b.status] ?? []).includes(to)) throw new BadRequestException(tt(`Cannot go from '${b.status}' to '${to}'`, `'${b.status}' کے بعد '${to}' نہیں ہو سکتا`));
      const out = await this.db.one(
        `UPDATE service_bookings SET status = $2::text, started_at = CASE WHEN $2::text = 'started' THEN NOW() ELSE started_at END, updated_at = NOW()
         WHERE id = $1 RETURNING *`, [id, to], c);
      await this.event(c, id, to, actor);
      return out;
    });
    this.status(row, to);
    return { ok: true };
  }

  /** Provider drops a job he accepted (before starting): it goes back to the other providers. */
  async release(storeId: string, actor: string, id: string, reason?: string) {
    const row = await this.db.tx(async (c) => {
      const b = await this.db.one(`SELECT * FROM service_bookings WHERE id = $1 AND store_id = $2 FOR UPDATE`, [id, storeId], c);
      if (!b) throw new NotFoundException();
      if (!['accepted', 'on_the_way'].includes(b.status)) throw new BadRequestException(tt('Once the job has started it cannot go back.', 'کام شروع ہونے کے بعد واپس نہیں ہو سکتا۔'));
      const out = await this.db.one(
        `UPDATE service_bookings SET status = 'requested', store_id = NULL, accepted_at = NULL, visit_fee = NULL, estimate = NULL,
            provider_note = NULL, requested_store_id = NULL, expires_at = GREATEST(expires_at, NOW() + INTERVAL '2 hours'), updated_at = NOW()
         WHERE id = $1 RETURNING *`, [id], c);
      await this.db.query(`INSERT INTO service_booking_declines (booking_id, store_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, [id, storeId], c);
      await this.event(c, id, 'requested', actor, `The provider dropped the job${reason ? `: ${reason}` : ''}`);
      return out;
    });
    this.status(row, 'requested', 'The provider dropped the job, we are finding another');
    await this.offer(id);
    return { ok: true };
  }

  /** Work done: provider types the final bill and the customer's 4-digit code. Commission is booked. */
  async complete(storeId: string, actor: string, id: string, finalAmount: number, code: string) {
    const res = await this.db.tx(async (c) => {
      const b = await this.db.one(`SELECT * FROM service_bookings WHERE id = $1 AND store_id = $2 FOR UPDATE`, [id, storeId], c);
      if (!b) throw new NotFoundException();
      if (!['accepted', 'on_the_way', 'started'].includes(b.status)) throw new BadRequestException(tt('This job cannot be completed right now.', 'یہ کام اس وقت مکمل نہیں ہو سکتا۔'));
      if (b.code_attempts >= 5) throw new ForbiddenException(tt('Too many wrong codes. Contact the office.', 'کوڈ بہت دفعہ غلط۔ دفتر سے رابطہ کریں۔'));
      if (code !== b.completion_code) {
        await this.db.query(`UPDATE service_bookings SET code_attempts = code_attempts + 1 WHERE id = $1`, [id], c);
        return { wrong: true as const, left: 4 - b.code_attempts };
      }
      const commission = applyCommission({
        type: b.commission_type, rate: Number(b.commission_rate), fixed: Number(b.commission_fixed),
        min: b.commission_min == null ? null : Number(b.commission_min), max: b.commission_max == null ? null : Number(b.commission_max),
      }, finalAmount).amount;
      const out = await this.db.one(
        `UPDATE service_bookings SET status = 'completed', final_amount = $2, commission_amount = $3, completed_at = NOW(),
            started_at = COALESCE(started_at, NOW()), updated_at = NOW() WHERE id = $1 RETURNING *`, [id, finalAmount, commission], c);
      await this.event(c, id, 'completed', actor, `Bill Rs ${finalAmount}`);
      if (commission > 0) {
        // Cash went to the provider; he owes our commission (his wallet goes down, our revenue up).
        await this.ledger.post(c, {
          type: 'service_settlement', key: `service:${id}`, createdBy: actor,
          description: `Service ${b.booking_number}: commission on Rs ${finalAmount}`,
          entries: [
            { walletId: await this.ledger.walletId(c, 'store', storeId), amount: -commission, entryType: 'service_commission' },
            { walletId: await this.ledger.systemWallet(c, 'platform_revenue'), amount: commission, entryType: 'service_commission' },
          ],
        });
      }
      return { wrong: false as const, row: out };
    });
    // Count the wrong try even though the answer is an error (the transaction above has committed).
    if (res.wrong) throw new BadRequestException(tt(`Wrong code. ${Math.max(0, res.left)} tries left.`, `کوڈ غلط ہے۔ ${Math.max(0, res.left)} کوششیں باقی۔`));
    this.status(res.row, 'completed');
    return { ok: true, commission: Number(res.row.commission_amount) };
  }

  // ------------------------------------------------------------------ shared
  async detail(id: string, viewer: { userId?: string; storeIds?: string[]; staff?: boolean }) {
    const b = await this.db.one(`${this.select(true)} WHERE b.id = $1`, [id]);
    if (!b) throw new NotFoundException();
    const isCustomer = viewer.userId === b.customer_id;
    const isProvider = !!b.store_id && !!viewer.storeIds?.includes(b.store_id);
    // Another provider may look at an open request only if it is one he is offered (his type, his reach, approved).
    let canSeeOpen = false;
    if (!isCustomer && !isProvider && !viewer.staff && b.status === 'requested' && viewer.storeIds?.length) {
      for (const sid of viewer.storeIds.slice(0, 10)) {
        if ((await this.openFor(sid)).some((x: any) => x.id === id)) { canSeeOpen = true; break; }
      }
    }
    if (!isCustomer && !isProvider && !viewer.staff && !canSeeOpen) throw new NotFoundException();
    const events = await this.db.query(
      `SELECT status, note, created_at FROM service_booking_events WHERE booking_id = $1 ORDER BY created_at`, [id]);
    const out: any = { ...b, events: events.rows };
    if (!isCustomer) delete out.completion_code;                 // only the customer sees his own code
    if (!isCustomer && !isProvider && !viewer.staff) {
      // Before accepting, only the area: no house address, map point, name or number.
      delete out.customer_phone; delete out.customer_name; delete out.address_text; delete out.lat; delete out.lng;
    }
    if (viewer.staff) return out;
    // Customer and provider never get each other's numbers: the company stands in between (helpline).
    return isCustomer ? forCustomer(out) : forProvider(out);
  }

  async adminList(status?: string, q?: string, me?: AuthUser) {
    const r = await this.db.query(
      `${this.select(true)} WHERE ($1::text IS NULL OR b.status = $1)
         AND ($2::text IS NULL OR b.booking_number ILIKE '%' || $2 || '%' OR ${piiSearchSql(me, 'phone', 'cu.phone', '$2')} OR s.store_name ILIKE '%' || $2 || '%')
       ORDER BY b.created_at DESC LIMIT 200`, [status || null, q ? String(q).slice(0, 60) : null]);
    return r.rows.map(({ completion_code, ...x }) => x);
  }

  async adminCancel(actor: string, id: string, reason: string) {
    const row = await this.db.tx(async (c) => {
      const b = await this.db.one(`SELECT * FROM service_bookings WHERE id = $1 FOR UPDATE`, [id], c);
      if (!b) throw new NotFoundException();
      if (['completed', 'cancelled', 'expired'].includes(b.status)) throw new BadRequestException(tt('This booking is already closed.', 'یہ بکنگ پہلے ہی بند ہے۔'));
      await this.db.query(
        `UPDATE service_bookings SET status = 'cancelled', cancel_reason = $2, cancelled_by = $3, updated_at = NOW() WHERE id = $1`,
        [id, reason, actor], c);
      await this.event(c, id, 'cancelled', actor, `Office: ${reason}`);
      await this.db.query(
        `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, before, after) VALUES ($1,'booking.cancel','service_booking',$2,$3,$4)`,
        [actor, id, { status: b.status }, { status: 'cancelled', reason }], c);
      return b;
    });
    this.closed(row, 'cancelled');
    this.status(row, 'cancelled', reason);
    return { ok: true };
  }

  /** Requests nobody took close at their time; the customer is told. */
  @Cron(CronExpression.EVERY_5_MINUTES)
  async expire() {
    const r = await this.db.query(
      `UPDATE service_bookings SET status = 'expired', updated_at = NOW()
       WHERE status = 'requested' AND expires_at < NOW() RETURNING *`);
    for (const b of r.rows) {
      await this.db.query(`INSERT INTO service_booking_events (booking_id, status, note) VALUES ($1,'expired','No provider was available')`, [b.id]);
      this.status(b, 'expired', 'No provider was available');
      this.closed(b, 'expired');
    }
  }

  // ------------------------------------------------------------------ internals
  /** Tell matching providers about a new (or released) request. Returns how many were told. */
  private async offer(id: string) {
    const r = await this.db.query(
      `SELECT s.id AS store_id, ST_Distance(b.location, s.location)::int AS distance_m, b.booking_number, b.preferred_date::text,
              b.time_slot, b.description, c.name AS category
       FROM service_bookings b JOIN stores s ON s.vertical_id = b.vertical_id AND s.is_verified AND s.is_open
       LEFT JOIN categories c ON c.id = b.category_id
       WHERE b.id = $1 AND b.status = 'requested'
         AND (b.requested_store_id IS NULL OR b.requested_store_id = s.id)
         AND (b.category_id IS NULL OR s.category_ids = '{}' OR b.category_id = ANY (s.category_ids))
         AND ST_DWithin(b.location, s.location, GREATEST(s.service_radius_m, b.search_radius_m))
         AND NOT EXISTS (SELECT 1 FROM service_booking_declines d WHERE d.booking_id = b.id AND d.store_id = s.id)
       LIMIT 100`, [id]);
    for (const x of r.rows) {
      this.rt.toStore(x.store_id, 'booking.new', {
        bookingId: id, bookingNumber: x.booking_number, category: x.category, distanceM: x.distance_m,
        preferredDate: x.preferred_date, timeSlot: x.time_slot, description: String(x.description).slice(0, 200),
      });
    }
    return r.rowCount ?? 0;
  }

  /** The request is no longer open: tell every provider of that type nearby to take it off their list. */
  private closed(b: { id: string; vertical_id: number; location?: unknown }, reason: 'taken' | 'cancelled' | 'expired', except?: string) {
    this.db.query(
      `SELECT s.id FROM service_bookings b JOIN stores s ON s.vertical_id = b.vertical_id AND s.is_verified
       WHERE b.id = $1 AND ST_DWithin(b.location, s.location, GREATEST(s.service_radius_m, b.search_radius_m)) LIMIT 200`, [b.id])
      .then((r) => r.rows.forEach((s) => { if (s.id !== except) this.rt.toStore(s.id, 'booking.closed', { bookingId: b.id, reason }); }))
      .catch(() => undefined);
  }

  private status(b: { id: string; customer_id: string; store_id?: string | null }, status: BookingStatus, note?: string) {
    const p = { bookingId: b.id, status, at: new Date().toISOString(), ...(note ? { note } : {}) };
    this.rt.toUser(b.customer_id, 'booking.status', p);
    if (b.store_id) this.rt.toStore(b.store_id, 'booking.status', p);
  }

  private event(c: PoolClient, id: string, status: string, actor: string | null, note?: string) {
    return this.db.query(
      `INSERT INTO service_booking_events (booking_id, status, actor_user_id, note) VALUES ($1,$2,$3,$4)`, [id, status, actor, note ?? null], c);
  }

  private select(withPeople = false) {
    return `SELECT b.id, b.booking_number, b.status, b.preferred_date::text AS preferred_date, b.time_slot, b.description, b.address_text,
              ST_Y(b.location::geometry) AS lat, ST_X(b.location::geometry) AS lng,
              b.visit_fee, b.estimate, b.provider_note, b.final_amount, b.commission_amount, b.payment_method, b.completion_code,
              b.customer_id, b.store_id, b.cancel_reason, b.created_at, b.accepted_at, b.started_at, b.completed_at, b.expires_at, b.updated_at,
              v.slug AS type_slug, v.name AS type_name, v.name_ur AS type_name_ur, v.color, v.icon,
              c.name AS category, c.name_ur AS category_ur,
              s.store_name AS provider_name, partner_alias(s.id) AS provider_alias, COALESCE(s.phone, (SELECT ou.phone FROM users ou WHERE ou.id = s.owner_user_id)) AS provider_phone, s.rating_avg AS provider_rating
              ${withPeople ? ', cu.full_name AS customer_name, cu.phone AS customer_phone' : ''}
       FROM service_bookings b JOIN verticals v ON v.id = b.vertical_id
       LEFT JOIN categories c ON c.id = b.category_id LEFT JOIN stores s ON s.id = b.store_id
       ${withPeople ? 'JOIN users cu ON cu.id = b.customer_id' : ''}`;
  }
}

/** What a customer may see of a job: the provider only as "Electrician #4F2A", no number, no commission. */
function forCustomer<T extends Record<string, any>>(b: T): T {
  const o: Record<string, any> = { ...b, provider_name: b.store_id ? b.provider_alias : null };
  for (const k of ['provider_alias', 'provider_phone', 'commission_amount', 'customer_phone']) delete o[k];
  return o as T;
}

/** What a provider may see: the address to visit and the customer's first name, never a phone number. */
function forProvider<T extends Record<string, any>>(b: T): T {
  const o: Record<string, any> = { ...b, customer_name: b.customer_name ? String(b.customer_name).split(' ')[0] : null };
  for (const k of ['provider_alias', 'customer_phone', 'customer_id']) delete o[k];
  return o as T;
}
