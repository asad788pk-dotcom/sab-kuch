import { InjectQueue, Processor, WorkerHost } from '@nestjs/bullmq';
import {
  BadRequestException, ConflictException, ForbiddenException, HttpException, Injectable, Logger, NotFoundException, ServiceUnavailableException,
  OnModuleDestroy, OnModuleInit,
} from '@nestjs/common';
import type { Job, Queue } from 'bullmq';
import type { PoolClient } from 'pg';
import { rxBill, rxDiscount, rxIsOtherMedicine, type PaymentMethod, type RxRequestStatus, type PrescriptionExtraction, type VerifiedLine } from '@sab/shared';
import { DatabaseService } from '../../database/database.service';
import { OrdersService, type GroupPart } from '../orders/orders.service';
import { quoteDelivery, round2 } from '../orders/pricing';
import { rxAcceptBy, rxHolding, rxQuoteBy } from '../orders/timers';
import { env } from '../../config/env';
import { RealtimeService } from '../realtime/realtime.service';
import { StorageService } from '../storage/storage.service';
import { GeminiOcrService } from './gemini-ocr.service';
import { supplyMessage, supplyProblems, maxUnits } from './supply';
import { t as tt } from '../../common/i18n';

/**
 * FLOW 1 - AI prescription flow
 *
 *  customer upload ──> [uploaded] ──queue──> Gemini OCR ──> [ocr_done | ocr_failed]
 *        ──> sent to ONE open pharmacy nearby (nearest first) ──> [broadcasted]
 *        ──> pharmacist accepts within RX_ACCEPT_SEC (1 min), reviews the AI draft line by line + prices
 *        ──> quotation sent ──> [quoted]
 *        ──> customer accepts the bill + COD/online ──> order created ──> [accepted]
 *
 * One pharmacy at a time: a prescription is with one pharmacy only. If it says no, lets its accept
 * or price timer run out, or the customer rejects its bill, the next nearest pharmacy gets it
 * (offerNext). Two pharmacies can never hold or accept the same prescription together: the server
 * refuses a second one (the request row is locked while a pharmacy is chosen or accepts).
 *
 * OCR failure never blocks the flow: the request is still sent with the images,
 * and the pharmacist reads it manually.
 */
const LATE_OFFER_EVERY_MS = 5_000;
const MAX_STORES_PER_REQUEST = 25;
/** "Nuskha dobara parhein": AI re-reads per pharmacy per request. */
const REREAD_LIMIT = 3;
/** Requests one customer may send per hour, and may have open at once (each one pages pharmacies and may start an AI reading). */
const RX_REQUESTS_PER_HOUR = 20;
const RX_OPEN_MAX = 8;
const RX_OPEN_STATUSES = `('uploaded','ocr_processing','ocr_done','ocr_failed','broadcasted','quoted')`;

/** Customer photo checks per hour (each one is an AI call). */
const PHOTO_CHECKS_PER_HOUR = 40;

/** What to tell the customer when a photo can't be read well, so they can take it again. */
function photoAdvice(problem: string): string {
  switch (problem) {
    case 'blurry': return tt('The photo is blurred. Hold the phone still and take it again.', 'تصویر دھندلی ہے۔ فون کو ہلائے بغیر دوبارہ تصویر لیں۔');
    case 'dark': return tt('The photo is too dark. Take it again in good light, without your shadow on the paper.', 'تصویر بہت اندھیری ہے۔ اچھی روشنی میں دوبارہ لیں، کاغذ پر اپنا سایہ نہ پڑنے دیں۔');
    case 'glare': return tt('A light reflection hides the writing. Tilt the phone a little and take it again.', 'روشنی کی چمک سے لکھائی چھپ گئی ہے۔ فون تھوڑا ترچھا کر کے دوبارہ لیں۔');
    case 'cut_off': return tt('Part of the page is cut off. Keep the whole page inside the photo.', 'کاغذ کا کچھ حصہ تصویر سے باہر ہے۔ پورا کاغذ تصویر کے اندر رکھیں۔');
    case 'too_far': return tt('The writing is too small. Bring the phone closer so the page fills the photo.', 'لکھائی بہت چھوٹی ہے۔ فون قریب کریں تاکہ کاغذ پوری تصویر میں آئے۔');
    case 'no_medicine': return tt('No medicine names could be read in this photo. Take a clear photo of the prescription.', 'اس تصویر میں دوا کے نام نہیں پڑھے جا سکے۔ نسخے کی صاف تصویر لیں۔');
    case 'no_pack': return tt('No medicine name could be read. Take the photo of the side where the name is printed.', 'دوا کا نام نہیں پڑھا جا سکا۔ ڈبے کی وہ طرف دکھائیں جہاں نام چھپا ہے۔');
    default: return tt('The writing can\'t be read. Take the photo again in good light, straight from above.', 'لکھائی نہیں پڑھی جا سکی۔ اچھی روشنی میں اوپر سے سیدھی دوبارہ تصویر لیں۔');
  }
}

@Injectable()
export class PrescriptionsService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger(PrescriptionsService.name);
  private sweeper?: NodeJS.Timeout;

  onModuleInit() {
    this.sweeper = setInterval(
      () => this.offerLiveRequests().catch((e) => this.log.warn(`rx late offer: ${e}`)), LATE_OFFER_EVERY_MS);
  }

  onModuleDestroy() {
    if (this.sweeper) clearInterval(this.sweeper);
  }

  constructor(
    private db: DatabaseService,
    private storage: StorageService,
    private rt: RealtimeService,
    private orders: OrdersService,
    private ocr: GeminiOcrService,
    @InjectQueue('ocr') private ocrQueue: Queue,
  ) {}

  /**
   * The customer added a photo: read it with the AI now. A blurred, dark or cut-off photo comes back with
   * simple advice to take it again; a good one is kept with its reading, so Send needs no second AI wait.
   * If the AI can't be reached the photo is accepted unchecked (the customer is never stuck).
   */
  async checkPhoto(customerId: string, file: { buffer: Buffer; mimetype: string } | undefined,
                   kind: 'prescription' | 'medicine_photo') {
    if (!file) throw new BadRequestException(tt('Add a photo.', 'تصویر لگائیں۔'));
    this.assertPhoto(file);
    const recent = await this.db.one(
      `SELECT COUNT(*)::int AS n FROM rx_photo_checks WHERE customer_id=$1 AND created_at > NOW() - INTERVAL '1 hour'`, [customerId]);
    const key = await this.storage.put(`rx/${customerId}`, file.buffer, file.mimetype);
    let ok = true;
    let problem: string | null = null;
    let model: string | null = null;
    let extraction: PrescriptionExtraction | null = null;
    if (recent.n < PHOTO_CHECKS_PER_HOUR) {
      try {
        // The customer waits on this screen: past 45 s the photo is accepted unchecked (pharmacies read it later).
        let timer: NodeJS.Timeout | undefined;
        const tooSlow = new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('photo check took too long')), 45_000); });
        try {
          ({ model, extraction } = await Promise.race([this.ocr.extract([key], kind === 'prescription' ? 'prescription' : 'pack'), tooSlow]));
        } finally { clearTimeout(timer); }
        const photo = extraction.flags.find((f) => f.startsWith('photo_'))?.slice(6) ?? null;
        if (photo) problem = photo;
        else if (extraction.legibility === 'illegible') problem = 'illegible';
        else if (!extraction.medicines.length) problem = kind === 'prescription' ? 'no_medicine' : 'no_pack';
        ok = !problem;
      } catch (e: any) {
        this.log.warn(`photo check failed for ${customerId}: ${e.message}`);
      }
    }
    const row = await this.db.one(
      `INSERT INTO rx_photo_checks (customer_id, image_key, kind, ok, problem, model, extraction)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`, [customerId, key, kind, ok, problem, model, extraction]);
    return {
      checkId: row.id, ok, checked: !!model, problem,
      message: ok ? null : photoAdvice(problem!),
      medicines: extraction?.medicines.length ?? 0,
    };
  }

  private assertPhoto(f: { buffer: Buffer; mimetype: string }) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(f.mimetype)) throw new BadRequestException(tt('Only photos (JPG/PNG).', 'صرف تصویر (JPG/PNG) لگائیں۔'));
    if (f.buffer.length > 8 * 1024 * 1024) throw new BadRequestException(tt('Photo is too large (must be under 8 MB).', 'تصویر بہت بڑی ہے (8 MB سے کم ہونی چاہیے)۔'));
  }

  async create(customerId: string, files: { buffer: Buffer; mimetype: string }[],
               inp: { lat: number; lng: number; addressText: string; addressId?: string; note?: string;
                      kind: 'prescription' | 'medicine_list' | 'medicine_photo';
                      items?: { name: string; quantity: number; unit?: string }[]; supplyDays?: number;
                      checkIds?: string[] }) {
    const items = inp.items ?? [];
    // Photos the customer already sent for checking come by id (their reading is ready), new ones as files.
    const checkIds = [...new Set(inp.checkIds ?? [])];
    const photoCount = files.length + checkIds.length;
    // A typed list already says how many of each: the days choice is for photos (prescription / packs).
    const supplyDays = inp.kind === 'medicine_list' ? null : inp.supplyDays ?? null;
    if (photoCount > 5) throw new BadRequestException(tt('Add at most 5 photos.', 'زیادہ سے زیادہ 5 تصویریں لگائیں۔'));
    if (inp.kind === 'medicine_list') {
      if (!items.length) throw new BadRequestException(tt('Write at least one medicine name and quantity.', 'کم از کم ایک دوا کا نام اور تعداد لکھیں۔'));
    } else if (!photoCount) {
      throw new BadRequestException(inp.kind === 'medicine_photo' ? tt('Add a photo of the medicine box or strip.', 'دوا کے ڈبے یا پتّے کی تصویر لگائیں۔') : tt('Add 1 to 5 photos.', '1 سے 5 تصویریں لگائیں۔'));
    }
    for (const f of files) this.assertPhoto(f);
    await this.assertRequestRoom(customerId); // cheap early refusal, before photos are stored
    const city = await this.db.one(
      `SELECT c.id, cv.search_radius_m FROM cities c
       JOIN verticals v ON v.slug = 'pharmacy' AND v.is_active
       JOIN city_verticals cv ON cv.city_id = c.id AND cv.vertical_id = v.id AND cv.is_active
       WHERE c.is_active AND (c.boundary IS NULL OR ST_Covers(c.boundary, ST_SetSRID(ST_MakePoint($1,$2),4326)::geography))
       ORDER BY c.center <-> ST_SetSRID(ST_MakePoint($1,$2),4326)::geography LIMIT 1`, [inp.lng, inp.lat]);
    if (!city) throw new BadRequestException(tt('Medicine delivery has not started in your area yet.', 'آپ کے علاقے میں دوا کی ڈیلیوری ابھی شروع نہیں ہوئی۔'));

    // Claim the checked photos (once only), in the order the customer added them.
    const claimed = checkIds.length ? (await this.db.query(
      `UPDATE rx_photo_checks SET used_at=NOW()
       WHERE customer_id=$1 AND id = ANY($2::uuid[]) AND used_at IS NULL AND created_at > NOW() - INTERVAL '2 hours'
       RETURNING id, image_key, model, extraction`, [customerId, checkIds])).rows : [];
    if (claimed.length !== checkIds.length) {
      if (claimed.length) await this.db.query(`UPDATE rx_photo_checks SET used_at=NULL WHERE id = ANY($1::uuid[])`, [claimed.map((c) => c.id)]);
      throw new BadRequestException(tt('A photo has expired. Remove it and add it again.', 'ایک تصویر پرانی ہو گئی ہے۔ اسے ہٹا کر دوبارہ لگائیں۔'));
    }
    const byId = new Map(claimed.map((c) => [c.id, c]));
    const checked = checkIds.map((id) => byId.get(id)!);
    const keys: string[] = [...checked.map((c) => c.image_key as string),
      ...await Promise.all(files.map((f) => this.storage.put(`rx/${customerId}`, f.buffer, f.mimetype)))];
    // Count and insert under one per-customer lock, so parallel sends can't slip past the limit.
    const req = await this.db.tx(async (c) => {
      await this.db.query(`SELECT pg_advisory_xact_lock(hashtext('rx_create:' || $1))`, [customerId], c);
      await this.assertRequestRoom(customerId, c).catch(async (e) => {
        if (checked.length) await this.db.query(`UPDATE rx_photo_checks SET used_at=NULL WHERE id = ANY($1::uuid[])`, [checked.map((x) => x.id)]);
        throw e;
      });
      return this.db.one(
        `INSERT INTO prescription_requests (customer_id, city_id, address_id, delivery_address, delivery_location,
            image_urls, customer_note, broadcast_radius_m, kind, customer_items, supply_days)
         VALUES ($1,$2,$3,$4,ST_SetSRID(ST_MakePoint($5,$6),4326)::geography,$7,$8,$9,$10,$11,$12) RETURNING id, status, kind, supply_days, expires_at`,
        [customerId, city.id, inp.addressId ?? null, inp.addressText, inp.lng, inp.lat, keys, inp.note ?? null, city.search_radius_m,
         inp.kind, items.length ? JSON.stringify(items) : null, supplyDays], c);
    });

    if (inp.kind === 'medicine_list' && !keys.length) {
      // Nothing to read: the typed list goes straight to nearby pharmacies.
      const extraction = this.typedExtraction(items);
      await this.db.query(
        `UPDATE prescription_requests SET ai_model='customer_typed', ai_extracted_data=$2, ai_overall_confidence=1, ai_flags=$3,
           status='ocr_done', updated_at=NOW() WHERE id=$1`, [req.id, extraction, extraction.flags]);
      await this.broadcast(req.id, extraction);
      return { ...req, status: 'broadcasted' };
    }
    // One photo, already read while the customer was on the send screen: pharmacies get the reading at once.
    const ready = !files.length && checked.length === 1 && checked[0].model && checked[0].extraction ? checked[0] : null;
    if (ready) {
      const extraction: PrescriptionExtraction = ready.extraction;
      if (items.length) extraction.medicines.push(...this.typedExtraction(items, extraction.medicines.length).medicines);
      if (inp.kind === 'prescription' && !extraction.is_prescription && !extraction.flags.includes('not_a_prescription')) {
        extraction.flags.push('not_a_prescription');
      }
      await this.db.query(
        `UPDATE prescription_requests SET ai_model=$2, ai_extracted_data=$3, ai_overall_confidence=$4, ai_flags=$5, ai_error=$6,
           status='ocr_done', updated_at=NOW() WHERE id=$1`,
        [req.id, ready.model, extraction, extraction.overall_confidence, extraction.flags,
         extraction.flags.includes('not_a_prescription') ? 'not_a_prescription' : null]);
      const sent = await this.broadcast(req.id, extraction);
      return { ...req, status: sent ? 'broadcasted' : 'expired' };
    }
    // Photos go to nearby pharmacies at once (they see the photo and can start), and the AI reading
    // is added to their screen a few seconds later. Nobody waits for the AI.
    // Send first, then start the AI: the AI worker must never see (and overwrite) the request before it went out.
    const sent = await this.broadcast(req.id, null);
    await this.ocrQueue.add('extract', { requestId: req.id }, {
      attempts: 3, backoff: { type: 'exponential', delay: 2000 }, removeOnComplete: true,
    });
    return { ...req, status: sent ? 'broadcasted' : 'expired' };
  }

  /** Refuses a new request when this customer sent too many in the last hour or has too many still open. */
  private async assertRequestRoom(customerId: string, c?: PoolClient) {
    const r = await this.db.one<{ hour: number; open: number }>(
      `SELECT COUNT(*) FILTER (WHERE created_at > NOW() - INTERVAL '1 hour')::int AS hour,
              COUNT(*) FILTER (WHERE status IN ${RX_OPEN_STATUSES} AND (expires_at IS NULL OR expires_at > NOW()))::int AS open
         FROM prescription_requests WHERE customer_id = $1 AND created_at > NOW() - INTERVAL '2 days'`, [customerId], c);
    if ((r?.open ?? 0) >= RX_OPEN_MAX) {
      throw new HttpException(tt(`You already have ${RX_OPEN_MAX} requests waiting. Wait for those or cancel one, then send again.`,
        `آپ کی ${RX_OPEN_MAX} درخواستیں پہلے سے انتظار میں ہیں۔ ان کا جواب آنے دیں یا ایک منسوخ کریں، پھر دوبارہ بھیجیں۔`), 429);
    }
    if ((r?.hour ?? 0) >= RX_REQUESTS_PER_HOUR) {
      throw new HttpException(tt('Too many requests in the last hour. Please try again a little later.',
        'پچھلے ایک گھنٹے میں بہت زیادہ درخواستیں بھیجی گئیں۔ تھوڑی دیر بعد دوبارہ کوشش کریں۔'), 429);
    }
  }

  /** Lines the customer typed, in the same shape as the AI draft so the pharmacist workbench treats them alike. */
  private typedExtraction(items: { name: string; quantity: number; unit?: string }[], start = 0): PrescriptionExtraction {
    return {
      kind: 'medicine_list', is_prescription: false, doctor_name: null, clinic_name: null, patient_name: null,
      prescription_date: null, legibility: 'clear', overall_confidence: 1, flags: ['no_prescription'],
      medicines: items.map((it, i) => ({
        line_index: start + i, raw_text: `${it.name} x ${it.quantity}${it.unit ? ' ' + it.unit : ''}`,
        brand_name: it.name, generic_name: null, strength: null, dosage_form: null, dose: null, frequency: null,
        duration_days: null, quantity_suggested: it.quantity, confidence: 1, is_controlled_suspected: false,
        needs_review: true, source: 'customer_typed', unit: it.unit ?? null,
      })),
    };
  }

  /**
   * Worker: run Gemini and add its reading to the request. The request was already sent to pharmacies
   * with the photos; their screens and the customer's get the AI lines as soon as they are ready.
   */
  async runOcr(requestId: string, isLastAttempt: boolean) {
    const r = await this.db.one(`SELECT * FROM prescription_requests WHERE id = $1`, [requestId]);
    if (!r || r.ai_model || ['accepted', 'expired', 'cancelled'].includes(r.status)) return;
    if (r.status === 'uploaded') await this.setStatus(r, 'ocr_processing');
    const started = Date.now();
    try {
      const { model, extraction } = await this.ocr.extract(r.image_urls, r.kind === 'prescription' ? 'prescription' : 'pack');
      // Typed lines sent together with photos are added after the AI lines.
      const typed: { name: string; quantity: number; unit?: string }[] = r.customer_items ?? [];
      if (typed.length) {
        const extra = this.typedExtraction(typed, extraction.medicines.length).medicines;
        extraction.medicines.push(...extra);
      }
      // AI can be wrong on handwritten slips: the pharmacist decides, with a clear warning on the card.
      if (r.kind === 'prescription' && !extraction.is_prescription && !extraction.flags.includes('not_a_prescription')) {
        extraction.flags.push('not_a_prescription');
      }
      const now = await this.db.one(
        `UPDATE prescription_requests SET ai_model=$2, ai_extracted_data=$3, ai_overall_confidence=$4, ai_flags=$5, ai_error=$6,
           status = CASE WHEN status IN ('uploaded','ocr_processing') THEN 'ocr_done' ELSE status END, updated_at=NOW()
         WHERE id=$1 RETURNING status`,
        [requestId, model, extraction, extraction.overall_confidence, extraction.flags,
         extraction.flags.includes('not_a_prescription') ? 'not_a_prescription' : null]);
      this.log.log(`AI read ${requestId} in ${((Date.now() - started) / 1000).toFixed(1)} s (${model})`);
      this.rt.toUser(r.customer_id, 'rx.status', { requestId, status: now.status, extraction });
      await this.afterReading(requestId, extraction);
    } catch (e: any) {
      this.log.error(`OCR failed for ${requestId}: ${e.message}`);
      if (!isLastAttempt) throw e; // let BullMQ retry
      // Pharmacists read the image themselves; anything the customer typed still shows as lines.
      const typed = r.customer_items?.length ? this.typedExtraction(r.customer_items) : null;
      if (typed) typed.kind = r.kind;
      const now = await this.db.one(
        `UPDATE prescription_requests SET ai_model='failed', ai_error=$2, ai_extracted_data=COALESCE($3, ai_extracted_data),
           status = CASE WHEN status IN ('uploaded','ocr_processing') THEN 'ocr_failed' ELSE status END, updated_at=NOW()
         WHERE id=$1 RETURNING status`, [requestId, String(e.message).slice(0, 500), typed]);
      this.rt.toUser(r.customer_id, 'rx.status', { requestId, status: now.status, extraction: typed ?? undefined });
      await this.afterReading(requestId, typed);
    }
  }

  /** The AI reading is ready: refresh the pharmacies that already have the request (or send it now if it never went out). */
  private async afterReading(requestId: string, extraction: PrescriptionExtraction | null) {
    const r = await this.db.one(`SELECT status, expires_at, image_urls, supply_days FROM prescription_requests WHERE id=$1`, [requestId]);
    if (['ocr_done', 'ocr_failed'].includes(r.status)) { await this.broadcast(requestId, extraction); return; }
    if (!['broadcasted', 'quoted'].includes(r.status)) return;
    const stores = await this.db.query(
      `SELECT b.store_id, b.distance_m FROM prescription_broadcasts b WHERE b.request_id=$1 AND ${rxHolding('b')}`, [requestId]);
    const imageUrls = await Promise.all(r.image_urls.map((k: string) => this.storage.signedUrl(k)));
    for (const s of stores.rows) {
      this.rt.toStore(s.store_id, 'rx.new_request', {
        requestId, distanceM: s.distance_m, imageUrls, extraction, expiresAt: new Date(r.expires_at).toISOString(),
        supplyDays: r.supply_days ?? null,
      });
    }
  }

  private async setStatus(r: { id: string; customer_id: string }, status: 'ocr_processing') {
    // Only a request that has not moved on yet: never pull a sent request back to "reading".
    const u = await this.db.query(
      `UPDATE prescription_requests SET status = $2, updated_at = NOW() WHERE id = $1 AND status = 'uploaded'`, [r.id, status]);
    if (!u.rowCount) return;
    this.rt.toUser(r.customer_id, 'rx.status', { requestId: r.id, status });
  }

  /**
   * Start sending: find the delivery area that has an open, verified pharmacy (widen once to 5 km if none),
   * then offer the request to the nearest one only. The others get it one by one later (offerNext).
   */
  async broadcast(requestId: string, _extraction?: PrescriptionExtraction | null) {
    const r = await this.db.one(
      `SELECT r.*, ST_X(delivery_location::geometry) AS lng, ST_Y(delivery_location::geometry) AS lat
       FROM prescription_requests r WHERE id = $1`, [requestId]);
    let radius = r.broadcast_radius_m;
    let stores = await this.nearbyPharmacies(r.lng, r.lat, radius);
    if (!stores.length) { radius = Math.max(radius, 5000); stores = await this.nearbyPharmacies(r.lng, r.lat, radius); }

    if (!stores.length) {
      await this.db.query(`UPDATE prescription_requests SET status='expired', updated_at=NOW() WHERE id=$1`, [requestId]);
      this.rt.toUser(r.customer_id, 'rx.status', { requestId, status: 'expired' });
      return 0;
    }
    await this.db.query(
      `UPDATE prescription_requests SET status='broadcasted', broadcast_radius_m=$2, updated_at=NOW()
       WHERE id=$1 AND status IN ('uploaded','ocr_processing','ocr_done','ocr_failed','broadcasted')`, [requestId, radius]);
    this.rt.toUser(r.customer_id, 'rx.status', { requestId, status: 'broadcasted' });
    await this.offerNext(requestId);
    return stores.length;
  }

  /**
   * Give the request to the next pharmacy, but only when no pharmacy holds it now (see rxHolding):
   * the nearest open, verified pharmacy in reach that has not had it yet. The request row is locked
   * meanwhile, so two callers (the sweeper, a "no", a rejected bill) can never send it to two shops.
   *
   * Pharmacies whose panel or app is open right now come first (nearest of them first), then the rest
   * (nearest first). A shop marked open whose screen nobody has open can't answer, and each one would hold
   * the request for its full accept time (1 min) before the next got it: with a few such shops nearer than a
   * working one, the customer and the working pharmacy waited minutes for nothing.
   * Returns the pharmacy it went to, or null.
   */
  async offerNext(requestId: string): Promise<string | null> {
    const online = this.rt.onlineStoreIds();
    const out = await this.db.tx(async (c) => {
      const r = await this.db.one(
        `SELECT r.id, r.status, r.expires_at, r.broadcast_radius_m, r.image_urls, r.ai_extracted_data, r.supply_days,
                ST_X(r.delivery_location::geometry) AS lng, ST_Y(r.delivery_location::geometry) AS lat
         FROM prescription_requests r WHERE r.id = $1 FOR UPDATE`, [requestId], c);
      if (!r || !['broadcasted', 'quoted'].includes(r.status) || new Date(r.expires_at) <= new Date()) return null;
      const held = await this.db.one(
        `SELECT 1 FROM prescription_broadcasts b WHERE b.request_id = $1 AND ${rxHolding('b')}`, [requestId], c);
      if (held) return null;
      const next = await this.db.one<{ store_id: string; distance_m: number }>(
        `SELECT n.store_id, n.distance_m
         FROM verticals v CROSS JOIN LATERAL stores_near($1, $2, v.id, $3) n
         WHERE v.slug = 'pharmacy'
           AND NOT EXISTS (SELECT 1 FROM prescription_broadcasts b WHERE b.request_id = $4 AND b.store_id = n.store_id)
           AND (SELECT count(*) FROM prescription_broadcasts b WHERE b.request_id = $4) < ${MAX_STORES_PER_REQUEST}
         ORDER BY (n.store_id = ANY($5::uuid[])) DESC, n.distance_m LIMIT 1`, [r.lng, r.lat, r.broadcast_radius_m, requestId, online], c);
      if (!next) return null;
      await this.db.query(
        `INSERT INTO prescription_broadcasts (request_id, store_id, distance_m, notified_at) VALUES ($1,$2,$3,NOW())`,
        [requestId, next.store_id, next.distance_m], c);
      await this.db.query(
        `UPDATE prescription_requests SET broadcast_count = broadcast_count + 1, updated_at = NOW() WHERE id = $1`, [requestId], c);
      return { r, next };
    });
    if (!out) return null;
    const imageUrls = await Promise.all((out.r.image_urls ?? []).map((k: string) => this.storage.signedUrl(k)));
    this.rt.toStore(out.next.store_id, 'rx.new_request', {
      requestId, distanceM: out.next.distance_m, imageUrls, extraction: out.r.ai_extracted_data ?? null,
      expiresAt: new Date(out.r.expires_at).toISOString(), supplyDays: out.r.supply_days ?? null,
    });
    this.log.log(`rx ${requestId} offered to pharmacy ${out.next.store_id} (${out.next.distance_m} m, ${online.includes(out.next.store_id) ? 'screen open' : 'screen not open'})`);
    return out.next.store_id;
  }

  /**
   * Every few seconds: each live prescription that no pharmacy holds any more (it said no, or its timer
   * ran out) goes to the next pharmacy. With storeId (a shop just opened), only prescriptions that shop
   * can reach are tried; it gets one if it is the nearest that has not had it. Returns how many went to
   * that shop (or how many were sent in all).
   */
  async offerLiveRequests(storeId?: string) {
    const live = await this.db.query<{ id: string }>(
      `SELECT r.id FROM prescription_requests r
       WHERE r.status IN ('broadcasted', 'quoted') AND r.expires_at > NOW()
         AND NOT EXISTS (SELECT 1 FROM prescription_broadcasts b WHERE b.request_id = r.id AND ${rxHolding('b')})
         AND ($1::uuid IS NULL OR EXISTS (
               SELECT 1 FROM verticals v CROSS JOIN LATERAL stores_near(ST_X(r.delivery_location::geometry),
                 ST_Y(r.delivery_location::geometry), v.id, r.broadcast_radius_m) n
               WHERE v.slug = 'pharmacy' AND n.store_id = $1
                 AND NOT EXISTS (SELECT 1 FROM prescription_broadcasts b WHERE b.request_id = r.id AND b.store_id = $1)))
       ORDER BY r.created_at LIMIT 100`, [storeId ?? null]);
    let sent = 0;
    for (const x of live.rows) {
      const to = await this.offerNext(x.id).catch((e) => { this.log.warn(`rx offer ${x.id}: ${e}`); return null; });
      if (to && (!storeId || to === storeId)) sent++;
    }
    if (!storeId) await this.closeUnanswered();
    return sent;
  }

  /**
   * No pharmacy holds the request, none is left to try, and no bill waits for the customer: tell the
   * customer now instead of leaving them waiting until the 45 minutes run out.
   */
  private async closeUnanswered() {
    const r = await this.db.query<{ id: string; customer_id: string }>(
      `UPDATE prescription_requests r SET status='expired', updated_at=NOW()
       WHERE r.status IN ('broadcasted', 'quoted') AND r.expires_at > NOW()
         AND EXISTS (SELECT 1 FROM prescription_broadcasts b WHERE b.request_id = r.id)
         AND NOT EXISTS (SELECT 1 FROM prescription_broadcasts b WHERE b.request_id = r.id AND ${rxHolding('b')})
         AND NOT EXISTS (SELECT 1 FROM quotations q WHERE q.request_id = r.id AND q.status IN ('sent','accepted') AND q.valid_until > NOW())
       RETURNING r.id, r.customer_id`);
    if (!r.rows.length) return;
    for (const x of r.rows) this.rt.toUser(x.customer_id, 'rx.status', { requestId: x.id, status: 'expired' });
    // Every pharmacy that saw any of these requests, in one query.
    const stores = await this.db.query<{ request_id: string; store_id: string }>(
      `SELECT request_id, store_id FROM prescription_broadcasts WHERE request_id = ANY($1::uuid[])`, [r.rows.map((x) => x.id)]);
    for (const s of stores.rows) this.rt.toStore(s.store_id, 'rx.request_closed', { requestId: s.request_id, reason: 'expired' });
  }

  /**
   * Pharmacy pressed "Qubool karein" on the popup, inside the accept timer. Only the pharmacy that holds
   * the request now may accept it: the request row is locked, so two shops can never both accept.
   */
  async acceptRequest(storeId: string, requestId: string) {
    const res = await this.db.tx(async (c) => {
      const r = await this.db.one(
        `SELECT status, expires_at < NOW() AS expired, customer_id FROM prescription_requests WHERE id = $1 FOR UPDATE`, [requestId], c);
      const b = r && await this.db.one(
        `SELECT b.accepted_at, b.declined_at, ${rxAcceptBy('b')} < NOW() AS late
         FROM prescription_broadcasts b WHERE b.request_id=$1 AND b.store_id=$2`, [requestId, storeId], c);
      if (!r || !b) throw new NotFoundException();
      if (b.accepted_at) return null;
      if (b.declined_at || b.late || r.expired || !['broadcasted', 'quoted'].includes(r.status)) {
        throw new ConflictException(tt('The time to accept has run out.', 'قبول کرنے کا وقت ختم ہو گیا۔'));
      }
      await this.assertNoOtherHolder(c, requestId, storeId);
      const a = await this.db.one(
        `UPDATE prescription_broadcasts SET accepted_at = NOW(), seen_at = COALESCE(seen_at, NOW())
         WHERE request_id=$1 AND store_id=$2 RETURNING ${rxQuoteBy('prescription_broadcasts')} AS quote_by`, [requestId, storeId], c);
      return { quoteBy: a?.quote_by, customerId: r.customer_id as string, status: r.status as RxRequestStatus };
    });
    if (!res) return { ok: true };
    this.rt.toUser(res.customerId, 'rx.status', { requestId, status: res.status });
    return { ok: true, quoteBy: res.quoteBy };
  }

  /** Inside a transaction that locked the request: refuse when another pharmacy holds it (it went on to the next one). */
  private async assertNoOtherHolder(c: PoolClient, requestId: string, storeId: string) {
    const other = await this.db.one(
      `SELECT 1 FROM prescription_broadcasts b WHERE b.request_id = $1 AND b.store_id <> $2 AND ${rxHolding('b')}`,
      [requestId, storeId], c);
    if (other) throw new ConflictException(tt('Another pharmacy has this prescription now.', 'یہ نسخہ اب کسی اور فارمیسی کے پاس ہے۔'));
  }

  private async nearbyPharmacies(lng: number, lat: number, radius: number) {
    const q = await this.db.query<{ store_id: string; distance_m: number }>(
      `SELECT n.store_id, n.distance_m FROM verticals v, LATERAL stores_near($1,$2,v.id,$3) n WHERE v.slug='pharmacy' LIMIT 25`,
      [lng, lat, radius]);
    return q.rows;
  }

  // ------------------------------------------------------------------
  // Pharmacist side
  // ------------------------------------------------------------------
  /** Request detail for the pharmacist: images + AI draft + catalog suggestions per AI line. */
  async pharmacistView(storeId: string, requestId: string) {
    const b = await this.db.one(`SELECT * FROM prescription_broadcasts WHERE request_id=$1 AND store_id=$2`, [requestId, storeId]);
    if (!b) throw new ForbiddenException();
    const r = await this.db.one(
      `SELECT id, status, kind, supply_days, customer_items, image_urls, ai_extracted_data, ai_flags, customer_note, expires_at,
              ST_X(delivery_location::geometry) AS lng, ST_Y(delivery_location::geometry) AS lat
       FROM prescription_requests WHERE id=$1`, [requestId]);
    // A pharmacy that pressed "Nuskha dobara parhein" works from its own new reading.
    const extraction: PrescriptionExtraction | null = b.ai_reread ?? r.ai_extracted_data;
    // Up to 5 matches from this pharmacy's own list for every AI line, in one database round trip
    // (one query per line made a long prescription slow to open).
    const suggestions: Record<number, unknown[]> = {};
    const lines = extraction?.medicines ?? [];
    for (const m of lines) suggestions[m.line_index] = [];
    if (lines.length) {
      const s = await this.db.query<{ line_index: number }>(
        `SELECT l.line_index, x.variant_id, x.name, x.label, x.price, x.stock_quantity, x.score
         FROM unnest($2::int[], $3::text[]) AS l(line_index, q)
         CROSS JOIN LATERAL (
           SELECT v.id AS variant_id, p.name, v.label, COALESCE(v.discount_price, v.price) AS price, v.stock_quantity,
                  similarity(p.search_text, lower(l.q)) AS score
           FROM products p JOIN product_variants v ON v.product_id = p.id AND v.is_available
           WHERE p.store_id = $1 AND p.vertical_id = (SELECT id FROM verticals WHERE slug='pharmacy')
             AND p.search_text % lower(l.q)
           ORDER BY score DESC LIMIT 5) x
         ORDER BY l.line_index, x.score DESC`,
        [storeId, lines.map((m) => m.line_index),
         lines.map((m) => [m.brand_name ?? m.generic_name ?? m.raw_text, m.strength].filter(Boolean).join(' '))]);
      for (const { line_index, ...row } of s.rows) suggestions[line_index].push(row);
    }
    // This pharmacy's own last price for each medicine, so a repeat medicine is priced by itself.
    const keys = (extraction?.medicines ?? []).map((m) => priceKey(m.brand_name ?? m.generic_name ?? m.raw_text, m.strength));
    const mem = keys.length ? await this.db.query(
      `SELECT name_key, unit_label, unit_price::float AS unit_price FROM store_price_memory WHERE store_id = $1 AND name_key = ANY($2)`,
      [storeId, keys]) : { rows: [] as { name_key: string; unit_label: string; unit_price: number }[] };
    const memory: Record<number, { unit_label: string; unit_price: number }> = {};
    (extraction?.medicines ?? []).forEach((m, i) => {
      const hit = mem.rows.find((x) => x.name_key === keys[i]);
      if (hit) memory[m.line_index] = { unit_label: hit.unit_label, unit_price: hit.unit_price };
    });
    const imageUrls = await Promise.all(r.image_urls.map((k: string) => this.storage.signedUrl(k)));
    // The discount box: the minimum agreed with the admin, and this customer's delivery fee (by our rider),
    // so the pharmacist can see how much discount would make the delivery about free for the customer.
    const st = await this.db.one(`SELECT rx_discount_pct::float AS min_pct FROM stores WHERE id = $1`, [storeId]);
    const fee = r.lng != null && r.lat != null
      ? (await quoteDelivery(this.db, storeId, r.lng, r.lat, 'platform_rider')).deliveryFee : null;
    const { lng: _lng, lat: _lat, ...rest } = r;
    return { ...rest, ai_extracted_data: extraction, image_urls: imageUrls, distance_m: b.distance_m, suggestions, memory,
      rereads_left: Math.max(0, REREAD_LIMIT - (b.reread_count ?? 0)),
      discount: { min_pct: Number(st?.min_pct ?? 0), delivery_fee: fee } };
  }

  /**
   * "Nuskha dobara parhein": the AI reads this request's photos again for this pharmacy only. The new
   * reading is kept on the pharmacy's own broadcast row (the customer and other pharmacies keep theirs),
   * and its bill is checked against it. A few tries per request, so a stuck button can't run up AI costs.
   * With no photo (a typed list) there is nothing to read again: the panel just starts the lines over.
   */
  async reread(storeId: string, requestId: string) {
    const r = await this.db.one(
      `SELECT r.id, r.status, r.kind, r.image_urls, r.customer_items, r.expires_at, b.declined_at, b.reread_count
       FROM prescription_requests r JOIN prescription_broadcasts b ON b.request_id = r.id AND b.store_id = $2
       WHERE r.id = $1`, [requestId, storeId]);
    if (!r || r.declined_at) throw new ForbiddenException();
    if (!['broadcasted', 'quoted', 'ocr_failed', 'ocr_done'].includes(r.status) || new Date(r.expires_at) < new Date()) {
      throw new ConflictException(tt('This prescription is closed.', 'یہ نسخہ بند ہو چکا۔'));
    }
    if (!r.image_urls?.length) return this.pharmacistView(storeId, requestId);
    if ((r.reread_count ?? 0) >= REREAD_LIMIT) {
      throw new ConflictException(tt(`The AI has already read this prescription again ${REREAD_LIMIT} times.`,
        `AI یہ نسخہ پہلے ہی ${REREAD_LIMIT} دفعہ دوبارہ پڑھ چکا ہے۔`));
    }
    // Count the try first, so two quick presses can't go past the limit.
    const ok = await this.db.query(
      `UPDATE prescription_broadcasts SET reread_count = reread_count + 1
       WHERE request_id=$1 AND store_id=$2 AND reread_count < $3`, [requestId, storeId, REREAD_LIMIT]);
    if (!ok.rowCount) throw new ConflictException(tt('Please wait, the AI is already reading it.', 'ذرا رکیں، AI پہلے ہی پڑھ رہا ہے۔'));
    let extraction: PrescriptionExtraction;
    try {
      extraction = (await this.ocr.extract(r.image_urls, r.kind === 'prescription' ? 'prescription' : 'pack')).extraction;
    } catch (e: any) {
      this.log.error(`Re-read failed for ${requestId} (${storeId}): ${e.message}`);
      // A failed read doesn't use up a try.
      await this.db.query(`UPDATE prescription_broadcasts SET reread_count = GREATEST(0, reread_count - 1)
        WHERE request_id=$1 AND store_id=$2`, [requestId, storeId]).catch(() => undefined);
      throw new ServiceUnavailableException(tt('The AI could not read it just now. Please try again in a moment.',
        'AI ابھی نہیں پڑھ سکا۔ تھوڑی دیر بعد دوبارہ دبائیں۔'));
    }
    const typed: { name: string; quantity: number; unit?: string }[] = r.customer_items ?? [];
    if (typed.length) extraction.medicines.push(...this.typedExtraction(typed, extraction.medicines.length).medicines);
    if (r.kind === 'prescription' && !extraction.is_prescription && !extraction.flags.includes('not_a_prescription')) {
      extraction.flags.push('not_a_prescription');
    }
    await this.db.query(`UPDATE prescription_broadcasts SET ai_reread = $3 WHERE request_id=$1 AND store_id=$2`,
      [requestId, storeId, extraction]);
    return this.pharmacistView(storeId, requestId);
  }

  /** Medicines this pharmacy priced before, matching what the pharmacist is typing. */
  async priceMemory(storeId: string, q: string) {
    const r = await this.db.query(
      `SELECT name_key AS name, unit_label, unit_price::float AS unit_price FROM store_price_memory
       WHERE store_id = $1 AND name_key LIKE '%' || $2 || '%' ORDER BY used_count DESC, updated_at DESC LIMIT 8`,
      [storeId, priceKey(q, null)]);
    return r.rows;
  }

  /**
   * Pharmacist submits the verified quotation (human-in-the-loop gate).
   * Rules: every AI line must be explicitly confirmed/edited/rejected; catalog prices come from the DB;
   * controlled drugs cannot be quoted for delivery.
   */
  async submitQuotation(storeId: string, pharmacistUserId: string, requestId: string,
                        lines: VerifiedLine[], opts: { deliveryMode: 'store_rider' | 'platform_rider'; etaMinutes?: number; note?: string; discountPct?: number }) {
    const out = await this.db.tx(async (c) => {
      const r = await this.db.one(
        `SELECT r.*, ST_X(delivery_location::geometry) AS lng, ST_Y(delivery_location::geometry) AS lat, b.ai_reread AS store_reading
         FROM prescription_requests r JOIN prescription_broadcasts b ON b.request_id = r.id AND b.store_id = $2
         WHERE r.id = $1 FOR UPDATE OF r`, [requestId, storeId], c);
      if (!r) throw new NotFoundException();
      // The reading this pharmacy priced from: its own re-read if it asked for one.
      const reading: PrescriptionExtraction | null = r.store_reading ?? r.ai_extracted_data;
      if (!['broadcasted', 'quoted', 'ocr_failed', 'ocr_done'].includes(r.status) || new Date(r.expires_at) < new Date()) {
        throw new ConflictException(tt('This prescription is closed.', 'یہ نسخہ بند ہو چکا۔'));
      }
      // Timers: accept (popup) then send prices. Sending prices inside the accept time counts as accepting.
      const t = await this.db.one(
        `SELECT b.accepted_at, ${rxAcceptBy('b')} < NOW() AS accept_late, ${rxQuoteBy('b')} < NOW() AS quote_late,
                EXISTS (SELECT 1 FROM quotations q WHERE q.request_id = b.request_id AND q.store_id = b.store_id) AS has_quote
         FROM prescription_broadcasts b WHERE b.request_id=$1 AND b.store_id=$2`, [requestId, storeId], c);
      if (!t.has_quote) {
        if (!t.accepted_at && t.accept_late) throw new ConflictException(tt('The time to accept has run out.', 'قبول کرنے کا وقت ختم ہو گیا۔'));
        if (t.accepted_at && t.quote_late) throw new ConflictException(tt('The time to send a price has run out.', 'قیمت بھیجنے کا وقت ختم ہو گیا۔'));
      }
      // One pharmacy at a time: once the request has moved on to another shop, this one can't send a bill.
      await this.assertNoOtherHolder(c, requestId, storeId);
      if (!t.accepted_at) {
        await this.db.query(`UPDATE prescription_broadcasts SET accepted_at = NOW() WHERE request_id=$1 AND store_id=$2`, [requestId, storeId], c);
      }

      const aiLines: number[] = (reading?.medicines ?? []).map((m: any) => m.line_index);
      const answered = new Set(lines.filter((l) => l.ai_line_index !== null).map((l) => l.ai_line_index));
      const missing = aiLines.filter((i) => !answered.has(i));
      if (missing.length) throw new BadRequestException({ code: 'UNREVIEWED_LINES', lines: missing });

      const billable = lines.filter((l) => l.action !== 'rejected');
      if (!billable.length) throw new BadRequestException('Nothing to quote');

      // "Kitne din ki dawai": the customer asked for a set number of days, so no medicine may be billed
      // beyond that many days' worth. The pharmacist's line-by-line check above stays as it is.
      const days: number | null = r.supply_days ?? null;
      if (days) {
        const problems = supplyProblems(days, billable);
        if (problems.length) {
          throw new BadRequestException({ code: 'SUPPLY_LIMIT', message: supplyMessage(days, problems), supplyDays: days, lines: problems });
        }
      }

      let subtotal = 0;
      const priced: (VerifiedLine & { unit_price: number; line_total: number })[] = [];
      for (const l of billable) {
        let unitPrice = l.unit_price;
        if (l.variant_id) {
          const v = await this.db.one(
            `SELECT COALESCE(v.discount_price, v.price) AS price, mp.is_controlled, p.name AS product_name
             FROM product_variants v JOIN products p ON p.id = v.product_id
             LEFT JOIN master_products mp ON mp.id = p.master_product_id
             WHERE v.id = $1 AND p.store_id = $2`, [l.variant_id, storeId], c);
          if (!v) throw new BadRequestException(`Variant ${l.variant_id} is not in your catalog`);
          if (v.is_controlled) throw new BadRequestException(tt(`${l.medicine_name}: this is a controlled (narcotic) medicine and cannot be delivered.`, `${l.medicine_name}: یہ کنٹرولڈ (نشہ آور) دوا ہے، ڈیلیوری نہیں ہو سکتی۔`));
          // A line linked to one catalog item but named as another medicine (a substitute typed over a
          // catalog line): the bill would carry the old item's price and its stock. Refuse it plainly.
          if (l.medicine_name && rxIsOtherMedicine([v.product_name], l.medicine_name)) {
            throw new BadRequestException({ code: 'NAME_NOT_CATALOG', message: tt(
              `${l.medicine_name}: the name does not match the catalog item (${v.product_name}). Choose it again from the catalog, or "Without catalog" and type the price.`,
              `${l.medicine_name}: نام کیٹلاگ والی دوائی (${v.product_name}) سے نہیں ملتا۔ کیٹلاگ سے دوبارہ چنیں، یا "کیٹلاگ کے بغیر" چن کر قیمت لکھیں۔`) });
          }
          unitPrice = Number(v.price);
        } else if (l.is_available !== false && l.medicine_name) {
          // A typed name is checked against the controlled-medicine list too, so typing it by hand can't skip the rule.
          const m = await this.db.one(
            `SELECT is_controlled FROM master_products WHERE is_controlled AND search_text % lower($1)
             AND similarity(search_text, lower($1)) >= 0.6 LIMIT 1`, [l.medicine_name], c);
          if (m) throw new BadRequestException(tt(`${l.medicine_name}: this is a controlled (narcotic) medicine and cannot be delivered.`, `${l.medicine_name}: یہ کنٹرولڈ (نشہ آور) دوا ہے، ڈیلیوری نہیں ہو سکتی۔`));
        }
        if (!(unitPrice >= 0) || l.quantity < 1) throw new BadRequestException(`Invalid price/qty for ${l.medicine_name}`);
        // A medicine given needs a price; one marked "not available" costs nothing and needs none.
        if (l.is_available !== false && !(unitPrice > 0)) {
          throw new BadRequestException(tt(`${l.medicine_name}: enter its price, or mark it "Not available".`, `${l.medicine_name}: قیمت لکھیں، یا "نہیں ہے" لگائیں۔`));
        }
        const lineTotal = round2(unitPrice * l.quantity);
        priced.push({ ...l, unit_price: unitPrice, line_total: lineTotal });
      }
      // Same sum as the partner panel shows (packages/shared rx-bill): not-available lines add nothing.
      subtotal = rxBill(priced).subtotal;
      const d = await quoteDelivery(this.db, storeId, r.lng, r.lat, opts.deliveryMode, c);
      // Discount off the full medicine rate, on its own bill line. The pharmacy's form starts at the minimum
      // agreed with the admin; the pharmacy may give more, never less.
      const st = await this.db.one(`SELECT rx_discount_pct::float AS min_pct FROM stores WHERE id = $1`, [storeId], c);
      const minPct = Number(st?.min_pct ?? 0);
      const discountPct = opts.discountPct ?? minPct;
      if (discountPct + 1e-9 < minPct) {
        throw new BadRequestException({ code: 'DISCOUNT_BELOW_AGREED', message: tt(
          `The discount agreed for your pharmacy is at least ${minPct}%.`,
          `آپ کی فارمیسی کا طے شدہ ڈسکاؤنٹ کم از کم ${minPct}% ہے۔`) });
      }
      const discount = rxDiscount(subtotal, discountPct);

      const verified = { lines, reviewed_at: new Date().toISOString(), pharmacist_user_id: pharmacistUserId };
      const q = await this.db.one(
        `INSERT INTO quotations (request_id, store_id, pharmacist_user_id, status, verified_extraction, subtotal, delivery_fee,
            total_amount, delivery_mode, eta_minutes, pharmacist_note, discount_pct, discount_amount, sent_at)
         VALUES ($1,$2,$3,'sent',$4,$5,$6,$7,$8,$9,$10,$11,$12,NOW())
         ON CONFLICT (request_id, store_id) DO UPDATE SET
           pharmacist_user_id=EXCLUDED.pharmacist_user_id, status='sent', verified_extraction=EXCLUDED.verified_extraction,
           subtotal=EXCLUDED.subtotal, delivery_fee=EXCLUDED.delivery_fee, total_amount=EXCLUDED.total_amount,
           delivery_mode=EXCLUDED.delivery_mode, eta_minutes=EXCLUDED.eta_minutes, pharmacist_note=EXCLUDED.pharmacist_note,
           discount_pct=EXCLUDED.discount_pct, discount_amount=EXCLUDED.discount_amount, sent_at=NOW(), valid_until=NOW() + INTERVAL '30 minutes'
         RETURNING id, total_amount, valid_until`,
        [requestId, storeId, pharmacistUserId, verified, subtotal, d.deliveryFee, round2(subtotal - discount + d.deliveryFee),
         opts.deliveryMode, opts.etaMinutes ?? null, opts.note ?? null, discountPct, discount], c);

      await this.db.query(`DELETE FROM quotation_items WHERE quotation_id = $1`, [q.id], c);
      for (const l of priced) {
        await this.db.query(
          `INSERT INTO quotation_items (quotation_id, ai_line_index, variant_id, medicine_name, strength, dosage_form, quantity,
              unit_label, unit_price, line_total, is_substitute, is_available, note, per_day, per_unit, max_quantity)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
          [q.id, l.ai_line_index, l.variant_id ?? null, l.medicine_name, l.strength ?? null, l.dosage_form ?? null, l.quantity,
           l.unit_label, l.unit_price, l.line_total, !!l.is_substitute, l.is_available !== false, l.note ?? null,
           days && l.per_day ? l.per_day : null, days && l.per_unit ? l.per_unit : null,
           days && l.per_day && l.per_unit ? maxUnits(days, l.per_day, l.per_unit) : null], c);
      }
      // Correction log: AI accuracy dashboard + prompt tuning data
      const aiByIndex = new Map((reading?.medicines ?? []).map((m: any) => [m.line_index, m]));
      for (const l of lines) {
        await this.db.query(
          `INSERT INTO ocr_corrections (request_id, quotation_id, pharmacist_user_id, ai_line_index, action, ai_value, corrected_value)
           VALUES ($1,$2,$3,$4,$5,$6,$7)`,
          [requestId, q.id, pharmacistUserId, l.ai_line_index, l.action,
           l.ai_line_index !== null ? aiByIndex.get(l.ai_line_index) ?? null : null,
           { medicine_name: l.medicine_name, strength: l.strength, dosage_form: l.dosage_form, quantity: l.quantity }], c);
      }
      for (const l of priced) {
        if (!(l.unit_price > 0) || l.is_available === false) continue;
        await this.db.query(
          `INSERT INTO store_price_memory (store_id, name_key, unit_label, unit_price) VALUES ($1,$2,$3,$4)
           ON CONFLICT (store_id, name_key) DO UPDATE SET unit_label = EXCLUDED.unit_label, unit_price = EXCLUDED.unit_price,
             used_count = store_price_memory.used_count + 1, updated_at = NOW()`,
          [storeId, priceKey(l.medicine_name, l.strength ?? null), l.unit_label, l.unit_price], c);
      }
      await this.db.query(`UPDATE prescription_requests SET status='quoted', updated_at=NOW() WHERE id=$1`, [requestId], c);
      const b = await this.db.one(
        `SELECT b.distance_m, partner_alias(s.id) AS store_name FROM prescription_broadcasts b JOIN stores s ON s.id=b.store_id
         WHERE b.request_id=$1 AND b.store_id=$2`, [requestId, storeId], c);
      return { q, r, b };
    });

    this.rt.toUser(out.r.customer_id, 'rx.quotation_received', {
      requestId, quotationId: out.q.id, storeId, storeName: out.b.store_name, distanceM: out.b.distance_m,
      total: Number(out.q.total_amount), etaMinutes: opts.etaMinutes ?? null, validUntil: new Date(out.q.valid_until).toISOString(),
    });
    return { quotationId: out.q.id, total: Number(out.q.total_amount) };
  }

  async decline(storeId: string, requestId: string, reason: string) {
    const d = await this.db.query(
      `UPDATE prescription_broadcasts SET declined_at = NOW(), decline_reason = $3
       WHERE request_id=$1 AND store_id=$2 AND declined_at IS NULL`, [requestId, storeId, reason]);
    // Said no: the next pharmacy gets it at once.
    if (d.rowCount) await this.offerNext(requestId).catch((e) => this.log.warn(`rx offer after no ${requestId}: ${e}`));
    return { ok: true };
  }

  // ------------------------------------------------------------------
  // Customer side
  // ------------------------------------------------------------------
  async customerList(customerId: string) {
    const r = await this.db.query(
      `SELECT r.id, r.status, r.kind, r.supply_days, r.created_at, r.expires_at, r.delivery_address AS address_text,
              (SELECT COUNT(*)::int FROM quotations q WHERE q.request_id = r.id AND q.status IN ('sent','accepted')) AS quote_count,
              (SELECT MIN(q.total_amount) FROM quotations q WHERE q.request_id = r.id AND q.status IN ('sent','accepted')) AS lowest_total
       FROM prescription_requests r
       WHERE r.customer_id = $1 AND r.created_at > NOW() - INTERVAL '7 days'
       ORDER BY r.created_at DESC LIMIT 20`, [customerId]);
    return r.rows;
  }

  async customerView(customerId: string, requestId: string) {
    const r = await this.db.one(
      `SELECT id, status, kind, supply_days, customer_items, ai_extracted_data, ai_flags, ai_error, broadcast_count, created_at, expires_at,
              ai_model IS NULL AND kind <> 'medicine_list' AS ai_reading
       FROM prescription_requests WHERE id=$1 AND customer_id=$2`,
      [requestId, customerId]);
    if (!r) throw new NotFoundException();
    const q = await this.db.query(
      `SELECT q.id, q.store_id, partner_alias(s.id) AS store_name, s.rating_avg, b.distance_m, q.subtotal, q.discount_pct, q.discount_amount, q.delivery_fee, q.total_amount,
              q.eta_minutes, q.pharmacist_note, q.valid_until, q.status, q.created_at, $2::int AS supply_days,
              (SELECT json_agg(qi ORDER BY qi.ai_line_index NULLS LAST) FROM quotation_items qi WHERE qi.quotation_id = q.id) AS items
       FROM quotations q JOIN stores s ON s.id=q.store_id
       JOIN prescription_broadcasts b ON b.request_id=q.request_id AND b.store_id=q.store_id
       WHERE q.request_id=$1 AND q.status IN ('sent','accepted') ORDER BY q.total_amount`, [requestId, r.supply_days ?? null]);
    // What each pharmacy is doing right now, with its own deadline, so the customer sees live progress.
    const p = await this.db.query(
      `SELECT b.store_id, partner_alias(s.id) AS store_name, b.distance_m, b.accepted_at IS NOT NULL AS can_chat,
              (SELECT count(*)::int FROM rx_messages m WHERE m.request_id = b.request_id AND m.store_id = b.store_id
                 AND m.sender = 'store' AND m.read_at IS NULL) AS unread,
              CASE WHEN q.status = 'rejected' THEN 'rejected' WHEN q.id IS NOT NULL THEN 'quoted' WHEN b.declined_at IS NOT NULL THEN 'declined'
                   WHEN b.accepted_at IS NOT NULL AND ${rxQuoteBy('b')} > NOW() THEN 'pricing'
                   WHEN b.accepted_at IS NULL AND ${rxAcceptBy('b')} > NOW() THEN 'waiting'
                   ELSE 'missed' END AS state,
              CASE WHEN b.accepted_at IS NULL THEN ${rxAcceptBy('b')} ELSE ${rxQuoteBy('b')} END AS due_at
       FROM prescription_broadcasts b JOIN stores s ON s.id = b.store_id
       LEFT JOIN quotations q ON q.request_id = b.request_id AND q.store_id = b.store_id AND q.status IN ('sent','accepted','rejected')
       WHERE b.request_id = $1 ORDER BY b.distance_m`, [requestId]);
    const live = p.rows.filter((x) => x.state === 'waiting' || x.state === 'pricing');
    // started_at lets the apps draw how much of the time is used (a filling bar), not only "m:ss".
    let timer: { label: string; due_at: string; started_at?: string } | null = null;
    if (r.status === 'quoted' && q.rows.length) {
      const due = q.rows.map((x) => new Date(x.valid_until).toISOString()).sort()[0];
      const first = q.rows.map((x) => new Date(x.created_at ?? x.valid_until).toISOString()).sort()[0];
      timer = { label: tt('Choose a price, or it will expire', 'قیمت چنیں، ورنہ یہ ختم ہو جائے گی'), due_at: due, started_at: first };
    } else if (['broadcasted', 'quoted'].includes(r.status) && live.length) {
      const pricing = live.some((x) => x.state === 'pricing');
      const due = live.map((x) => new Date(x.due_at).getTime()).reduce((m, v) => Math.max(m, v), 0);
      const span = pricing ? env.RX_QUOTE_MIN * 60_000 : env.RX_ACCEPT_SEC * 1000;
      timer = { label: pricing ? tt('Pharmacy is preparing the price', 'فارمیسی قیمت لگا رہی ہے') : tt('Waiting for a pharmacy to accept', 'فارمیسی کے قبول کرنے کا انتظار'),
        due_at: new Date(due).toISOString(), started_at: new Date(due - span).toISOString() };
    }
    return { ...r, quotations: q.rows, pharmacies: p.rows, timer };
  }

  /**
   * Customer says no to one pharmacy's bill ("Rad karein"). Only that bill closes, and the prescription goes on
   * to the next pharmacy until its time ends. The pharmacy's screen refreshes and drops it.
   */
  async rejectQuotation(customerId: string, quotationId: string) {
    const q = await this.db.tx(async (c) => {
      const row = await this.db.one(
        `SELECT q.id, q.status, q.store_id, q.request_id, r.customer_id FROM quotations q
         JOIN prescription_requests r ON r.id = q.request_id WHERE q.id = $1 FOR UPDATE OF q`, [quotationId], c);
      if (!row || row.customer_id !== customerId) throw new NotFoundException();
      if (row.status !== 'sent') throw new ConflictException(tt('This bill has already been decided.', 'اس بل کا فیصلہ پہلے ہی ہو چکا۔'));
      await this.db.query(`UPDATE quotations SET status = 'rejected' WHERE id = $1`, [quotationId], c);
      return row;
    });
    this.rt.toStore(q.store_id, 'rx.request_closed', { requestId: q.request_id, reason: 'rejected_by_customer' });
    // The customer said no to this bill: the next pharmacy gets the prescription.
    await this.offerNext(q.request_id).catch((e) => this.log.warn(`rx offer after rejected bill ${q.request_id}: ${e}`));
    return { ok: true };
  }

  /**
   * Everything a pharmacy sent this customer that still waits for their yes or no: price bills (quotations)
   * and changed bills on an order (change requests). The customer app rings until this list is empty.
   * `open` counts what can still bring a new answer (a prescription still with pharmacies, an order still
   * at the pharmacy), so the app checks often only while something is open.
   */
  async waitingAnswers(customerId: string) {
    const quotes = await this.db.query(
      `SELECT q.id AS quotation_id, q.request_id, partner_alias(q.store_id) AS store_name, q.total_amount AS total,
              q.valid_until, q.created_at
       FROM quotations q JOIN prescription_requests r ON r.id = q.request_id
       WHERE r.customer_id = $1 AND r.status = 'quoted' AND q.status = 'sent' AND q.valid_until > NOW()
         AND NOT EXISTS (SELECT 1 FROM basket_quotations bq WHERE bq.customer_id = $1 AND bq.request_id = r.id)
       ORDER BY q.created_at`, [customerId]);
    const changes = await this.db.query(
      `SELECT cr.id AS change_id, cr.order_id, o.order_number, partner_alias(COALESCE(o.original_store_id, o.store_id)) AS store_name,
              cr.new_total AS total, cr.created_at
       FROM order_change_requests cr JOIN orders o ON o.id = cr.order_id
       WHERE o.customer_id = $1 AND cr.status = 'pending' AND o.status = 'placed'
       ORDER BY cr.created_at`, [customerId]);
    const open = await this.db.one<{ n: number }>(
      `SELECT (SELECT count(*) FROM prescription_requests WHERE customer_id = $1 AND expires_at > NOW()
                 AND status IN ('uploaded','ocr_processing','ocr_done','ocr_failed','broadcasted','quoted'))::int
            + (SELECT count(*) FROM orders WHERE customer_id = $1 AND status = 'placed')::int AS n`, [customerId]);
    return {
      quotes: quotes.rows.map((x) => ({ ...x, total: Number(x.total) })),
      changes: changes.rows.map((x) => ({ ...x, total: Number(x.total) })),
      open: open?.n ?? 0,
    };
  }

  /** Customer accepts one quotation: others are closed, order is created atomically. */
  async acceptQuotation(customerId: string, quotationId: string, paymentMethod: PaymentMethod, edits?: { id: string; quantity: number }[]) {
    const res = await this.db.tx((c) => this.acceptQuotationTx(c, customerId, quotationId, paymentMethod, edits));
    this.afterQuotationAccepted(res);
    return { orderId: res.order.id, orderNumber: res.order.order_number, status: res.order.status };
  }

  /**
   * The accept itself, inside the caller's transaction. Also used by the one-cart checkout, which passes
   * `group` so the medicine bill becomes one sub-order of the customer's multi-shop order (same rules).
   */
  async acceptQuotationTx(c: PoolClient, customerId: string, quotationId: string, paymentMethod: PaymentMethod,
                          edits?: { id: string; quantity: number }[], group?: GroupPart) {
    const q = await this.db.one(
      `SELECT q.*, r.customer_id, r.status AS r_status FROM quotations q JOIN prescription_requests r ON r.id=q.request_id
       WHERE q.id=$1 FOR UPDATE OF q, r`, [quotationId], c);
    if (!q || q.customer_id !== customerId) throw new NotFoundException();
    if (q.status === 'rejected') throw new ConflictException(tt('You have already rejected this bill.', 'آپ یہ بل رد کر چکے ہیں۔'));
    if (q.status !== 'sent' || new Date(q.valid_until) < new Date()) throw new ConflictException(tt('This price has expired. Send the prescription again.', 'اس قیمت کا وقت ختم ہو گیا۔ دوبارہ نسخہ بھیجیں۔'));
    if (q.r_status !== 'quoted') throw new ConflictException(tt('This prescription is already closed.', 'یہ نسخہ پہلے ہی بند ہو چکا۔'));

    await this.db.query(`UPDATE quotations SET status='accepted' WHERE id=$1`, [quotationId], c);
    await this.db.query(
      `UPDATE quotations SET status='rejected' WHERE request_id=$1 AND id<>$2 AND status='sent' RETURNING store_id`,
      [q.request_id, quotationId], c);
    await this.db.query(
      `UPDATE prescription_requests SET status='accepted', accepted_quotation_id=$2, updated_at=NOW() WHERE id=$1`,
      [q.request_id, quotationId], c);
    await this.db.query(`DELETE FROM basket_quotations WHERE customer_id=$1 AND request_id=$2`, [customerId, q.request_id], c);
    const order = await this.orders.createFromQuotation(c, customerId, quotationId, paymentMethod, edits, group);
    // The pharmacy already agreed to this bill: no second accept, packing starts now (cash orders; online ones once paid).
    order.status = await this.orders.startPackingIfAgreed(c, order.id);
    const notQuoted = await this.db.query(
      `SELECT store_id FROM prescription_broadcasts WHERE request_id=$1 AND store_id<>$2`, [q.request_id, q.store_id], c);
    return { order, q, quotationId, closedStores: notQuoted.rows.map((x) => x.store_id as string) };
  }

  /** Call after COMMIT of acceptQuotationTx: tell the pharmacy, close the others, ring the store if payable. */
  afterQuotationAccepted(res: Awaited<ReturnType<PrescriptionsService['acceptQuotationTx']>>) {
    this.rt.toStore(res.q.store_id, 'rx.quotation_accepted', { quotationId: res.quotationId, orderId: res.order.id, updated: !!res.order.customer_changed });
    for (const s of res.closedStores) this.rt.toStore(s, 'rx.request_closed', { requestId: res.q.request_id, reason: 'accepted_elsewhere' });
    this.orders.afterPlaced(res.order);
  }
}

@Processor('ocr', { concurrency: 4 })
export class OcrProcessor extends WorkerHost {
  constructor(private rx: PrescriptionsService) { super(); }
  async process(job: Job<{ requestId: string }>) {
    const last = job.attemptsMade + 1 >= (job.opts.attempts ?? 1);
    await this.rx.runOcr(job.data.requestId, last);
  }
}

/** "Panadol  500mg" + null -> "panadol 500mg": one key per medicine for the price memory. */
export function priceKey(name: string | null | undefined, strength: string | null | undefined) {
  const n = `${name ?? ''} ${strength && !(name ?? '').toLowerCase().includes(strength.toLowerCase()) ? strength : ''}`;
  return n.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 260);
}
