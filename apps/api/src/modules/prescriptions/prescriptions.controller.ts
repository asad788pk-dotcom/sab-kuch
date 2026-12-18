import {
  BadRequestException, Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, UploadedFile, UploadedFiles, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor, FilesInterceptor } from '@nestjs/platform-express';
import { z } from 'zod';
import { RX_DISCOUNT_MAX_PCT } from '@sab/shared';
import { assertPharmacist, assertStoreAccess } from '../../common/auth/auth.guard';
import { assertStoreKind } from '../../common/auth/store-kind';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Roles } from '../../common/auth/decorators';
import { DatabaseService } from '../../database/database.service';
import { rxAcceptBy, rxQuoteBy } from '../orders/timers';
import { PrescriptionsService } from './prescriptions.service';
import { SUPPLY_MAX_DAYS } from './supply';
import { enabledPaymentMethods, ONLY_COD_MESSAGE } from '../payments/payments.controller';

const CreateRx = z.object({
  lat: z.coerce.number().min(23).max(38),
  lng: z.coerce.number().min(60).max(78),
  addressText: z.string().min(5),
  addressId: z.string().uuid().optional(),
  note: z.string().max(300).optional(),
  /** prescription (doctor's slip photo) | medicine_list (typed names) | medicine_photo (photos of packs/strips) */
  kind: z.enum(['prescription', 'medicine_list', 'medicine_photo']).default('prescription'),
  /** Typed medicines. In multipart forms this arrives as a JSON string. */
  items: z.preprocess((v) => { if (typeof v !== 'string' || !v.trim()) return v; try { return JSON.parse(v); } catch { return 'bad'; } }, z.array(z.object({
    name: z.string().trim().min(2).max(120),
    quantity: z.coerce.number().int().min(1).max(500),
    unit: z.string().trim().max(30).optional(),
  })).max(30).optional()),
  /** How many days of medicine the customer wants (1-365). Empty / 'full' = the full course on the prescription. */
  supplyDays: z.preprocess((v) => (v === '' || v === null || v === 'full' ? undefined : v),
    z.coerce.number().int().min(1).max(SUPPLY_MAX_DAYS).optional()),
  /** Photos already checked with POST /prescriptions/check (JSON array of their ids, in order). */
  checkIds: z.preprocess((v) => { if (typeof v !== 'string' || !v.trim()) return v; try { return JSON.parse(v); } catch { return 'bad'; } },
    z.array(z.string().uuid()).max(5).optional()),
});

const CheckPhoto = z.object({
  kind: z.enum(['prescription', 'medicine_photo']).default('prescription'),
});

const VerifiedLineSchema = z.object({
  ai_line_index: z.number().int().nullable(),
  action: z.enum(['confirmed', 'edited', 'rejected', 'added']),
  medicine_name: z.string().min(2).max(200),
  strength: z.string().max(50).nullable().optional(),
  dosage_form: z.string().max(50).nullable().optional(),
  variant_id: z.string().uuid().nullable().optional(),
  quantity: z.number().int().min(1).max(500),
  unit_label: z.string().max(60),
  unit_price: z.number().nonnegative(),
  is_substitute: z.boolean().optional(),
  is_available: z.boolean().optional(),
  note: z.string().max(200).optional(),
  /** Limited-days prescriptions: doses per day (2 = twice a day) and doses in one unit (strip of 10 = 10). */
  per_day: z.number().positive().max(100).nullable().optional(),
  per_unit: z.number().int().min(1).max(1000).nullable().optional(),
}).refine((l) => (l.action === 'added') === (l.ai_line_index === null), 'added lines have no ai_line_index');

const SubmitQuote = z.object({
  lines: z.array(VerifiedLineSchema).min(1).max(40),
  deliveryMode: z.enum(['store_rider', 'platform_rider']),
  etaMinutes: z.number().int().min(5).max(240).optional(),
  note: z.string().max(300).optional(),
  /** Percent off the full medicine rate (its own line on the bill). Left out: the pharmacy's agreed minimum. */
  discountPct: z.number().min(0).max(RX_DISCOUNT_MAX_PCT).optional(),
});

@Controller()
export class PrescriptionsController {
  constructor(private rx: PrescriptionsService, private db: DatabaseService) {}

  // ---------------- Customer ----------------
  /**
   * multipart/form-data: images[] (0-5) + lat, lng, addressText, note, kind, items (JSON).
   * prescription / medicine_photo need 1-5 photos; medicine_list needs 1-30 typed items.
   */
  @Roles('customer') @Post('prescriptions')
  @UseInterceptors(FilesInterceptor('images', 5, { limits: { fileSize: 8 * 1024 * 1024 } }))
  create(@UploadedFiles() files: Express.Multer.File[], @Body() body: unknown, @CurrentUser() u: AuthUser) {
    return this.rx.create(u.sub, files ?? [], CreateRx.parse(body));
  }

  /**
   * multipart/form-data: image (one photo) + kind. The AI reads it at once and says whether it can be read;
   * a bad photo comes back with simple advice to take it again. Send its checkId with the request.
   */
  @Roles('customer') @Post('prescriptions/check')
  @UseInterceptors(FileInterceptor('image', { limits: { fileSize: 8 * 1024 * 1024 } }))
  checkPhoto(@UploadedFile() file: Express.Multer.File | undefined, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    return this.rx.checkPhoto(u.sub, file, CheckPhoto.parse(body ?? {}).kind);
  }

  /** The customer's recent prescriptions (last 7 days), so an unanswered or quoted one can be reopened later. */
  @Roles('customer') @Get('prescriptions')
  mine(@CurrentUser() u: AuthUser) {
    return this.rx.customerList(u.sub);
  }

  @Roles('customer') @Get('prescriptions/:id')
  get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.rx.customerView(u.sub, id);
  }

  @Roles('customer') @Post('quotations/:id/accept')
  accept(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentUser() u: AuthUser) {
    const { paymentMethod, items } = z.object({
      paymentMethod: z.enum(['COD', 'JAZZCASH', 'EASYPAISA', 'RAAST', 'CARD']),
      /** The customer's edits to the bill: quotation item id -> quantity (0 = remove). */
      items: z.array(z.object({ id: z.string().uuid(), quantity: z.number().int().min(0).max(500) })).max(40).optional(),
    }).parse(b);
    if (!enabledPaymentMethods().includes(paymentMethod)) throw new BadRequestException(ONLY_COD_MESSAGE);
    return this.rx.acceptQuotation(u.sub, id, paymentMethod, items);
  }

  /** "Rad karein": the customer says no to this one pharmacy's bill. */
  @Roles('customer') @Post('quotations/:id/reject')
  reject(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.rx.rejectQuotation(u.sub, id);
  }

  /** Bills and bill changes still waiting for this customer's yes or no (the app keeps ringing while any is here). */
  @Roles('customer') @Get('me/waiting-answers')
  waiting(@CurrentUser() u: AuthUser) {
    return this.rx.waitingAnswers(u.sub);
  }

  // ---------------- Pharmacy (vendor panel) ----------------
  /** Inbox: live prescription requests broadcast to this pharmacy. */
  @Roles('vendor') @Get('pharmacy/:storeId/rx-requests')
  async inbox(@Param('storeId', ParseUUIDPipe) storeId: string, @Query('status') status = 'open', @CurrentUser() u: AuthUser) {
    assertStoreAccess(u, storeId);
    await assertStoreKind(this.db, storeId, ['rx']);
    const r = await this.db.query(
      `SELECT r.id, r.status, r.kind, r.supply_days, r.ai_flags, r.ai_overall_confidence, r.expires_at, b.distance_m, b.seen_at,
              q.id AS my_quotation_id, q.status AS my_quotation_status,
              r.ai_model IS NULL AS ai_reading, r.ai_error,
              b.notified_at, b.accepted_at, ${rxAcceptBy('b')} AS accept_by, ${rxQuoteBy('b')} AS quote_by,
              jsonb_array_length(COALESCE(r.ai_extracted_data->'medicines','[]'::jsonb)) AS ai_line_count
       FROM prescription_broadcasts b JOIN prescription_requests r ON r.id = b.request_id
       LEFT JOIN quotations q ON q.request_id = r.id AND q.store_id = b.store_id
       WHERE b.store_id = $1 AND b.declined_at IS NULL
         AND ($2 <> 'open' OR (r.status IN ('broadcasted','quoted','ocr_failed') AND r.expires_at > NOW()
              AND (q.id IS NOT NULL OR (b.accepted_at IS NULL AND ${rxAcceptBy('b')} > NOW())
                   OR (b.accepted_at IS NOT NULL AND ${rxQuoteBy('b')} > NOW()))))
       ORDER BY r.created_at DESC LIMIT 50`, [storeId, status]);
    return r.rows;
  }

  /** This pharmacy's remembered prices for medicines matching q (for medicines added by hand). */
  @Roles('vendor') @Get('pharmacy/:storeId/price-memory')
  async priceMemory(@Param('storeId', ParseUUIDPipe) storeId: string, @Query('q') q = '', @CurrentUser() u: AuthUser) {
    assertStoreAccess(u, storeId);
    await assertStoreKind(this.db, storeId, ['rx']);
    return q.trim().length < 2 ? [] : this.rx.priceMemory(storeId, q);
  }

  @Roles('vendor') @Get('pharmacy/:storeId/rx-requests/:id')
  async view(@Param('storeId', ParseUUIDPipe) storeId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    assertStoreAccess(u, storeId);
    await assertStoreKind(this.db, storeId, ['rx']);
    return this.rx.pharmacistView(storeId, id);
  }

  /** "Nuskha dobara parhein": the AI reads the photos again for this pharmacy; returns the same view as GET. */
  @Roles('vendor') @Post('pharmacy/:storeId/rx-requests/:id/reread')
  async reread(@Param('storeId', ParseUUIDPipe) storeId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    assertStoreAccess(u, storeId);
    await assertStoreKind(this.db, storeId, ['rx']);
    return this.rx.reread(storeId, id);
  }

  /** Human-in-the-loop gate: only a registered pharmacist of the store can submit. */
  @Roles('vendor') @Post('pharmacy/:storeId/rx-requests/:id/quotation')
  async quote(@Param('storeId', ParseUUIDPipe) storeId: string, @Param('id', ParseUUIDPipe) id: string,
        @Body() body: unknown, @CurrentUser() u: AuthUser) {
    assertPharmacist(u, storeId);
    await assertStoreKind(this.db, storeId, ['rx']);
    const b = SubmitQuote.parse(body);
    return this.rx.submitQuotation(storeId, u.sub, id, b.lines, b);
  }

  /** "Qubool karein" on the new-prescription popup (inside the accept timer). Starts the price timer. */
  @Roles('vendor') @Post('pharmacy/:storeId/rx-requests/:id/accept')
  async accept2(@Param('storeId', ParseUUIDPipe) storeId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    assertStoreAccess(u, storeId);
    await assertStoreKind(this.db, storeId, ['rx']);
    return this.rx.acceptRequest(storeId, id);
  }

  @Roles('vendor') @Post('pharmacy/:storeId/rx-requests/:id/decline')
  async decline(@Param('storeId', ParseUUIDPipe) storeId: string, @Param('id', ParseUUIDPipe) id: string,
          @Body() raw: unknown, @CurrentUser() u: AuthUser) {
    const b = z.object({ reason: z.string().trim().max(200).optional() }).parse(raw ?? {});
    assertStoreAccess(u, storeId);
    await assertStoreKind(this.db, storeId, ['rx']);
    return this.rx.decline(storeId, id, b.reason ?? 'not_available');
  }
}
