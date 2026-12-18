import {
  ForbiddenException,
  BadRequestException, Body, ConflictException, Controller, Get, NotFoundException, Param, ParseIntPipe, ParseUUIDPipe,
  Patch, Post, Put, Query, UploadedFiles, UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Roles, Perm } from '../../common/auth/decorators';
import { DatabaseService } from '../../database/database.service';
import { AuthService, normalisePkPhone } from '../auth/auth.service';
import { AppPasswordService } from '../auth/app-password.service';
import { releaseUnverifiedLogin } from '../auth/release-unverified';
import { forgetUser } from '../../common/auth/active-users';
import { can, isStaffRole } from '../../common/auth/permissions';
import { RealtimeService } from '../realtime/realtime.service';
import { StorageService } from '../storage/storage.service';
import { env } from '../../config/env';
import { maskCnic, piiSearchSql, scrubPii } from '../../common/security/pii';
import { BankFields, BankService, readBank, type BankOwner } from './bank';
import { t as tt } from '../../common/i18n';
import { TermsAcceptance, acceptAtSignup } from '../platform/terms.controller';

/**
 * Sign-up forms.
 *  - Customer: name + home address (the customer app shows this once, right after the first login).
 *  - Rider / pharmacy: an application with CNIC, licence numbers and document photos. It waits as "pending"
 *    until an admin approves it (riders get jobs and pharmacies get prescriptions only after approval).
 *  - Admin can also add a rider or a pharmacy directly (approved at once), and list customers.
 * Every admin decision goes to audit_logs.
 */
const trim = (max: number) => z.string().trim().max(max);
const optional = (max: number) => z.preprocess((v) => (v === '' || v === null ? undefined : v), trim(max).optional());
const bool = z.preprocess((v) => v === true || v === 'true' || v === '1' || v === 'on', z.boolean());
const cnic = z.string().trim().regex(/^\d{5}-?\d{7}-?\d$/, tt('CNIC must have 13 digits (12345-1234567-1)', 'شناختی کارڈ نمبر 13 ہندسوں کا ہونا چاہیے (12345-1234567-1)'))
  .transform((v) => v.replace(/-/g, '').replace(/^(\d{5})(\d{7})(\d)$/, '$1-$2-$3'));
const phone = z.string().transform((v, ctx) => {
  try { return normalisePkPhone(v); } catch { ctx.addIssue({ code: 'custom', message: tt('Mobile number is not valid (03xx xxxxxxx)', 'موبائل نمبر درست نہیں (03xx xxxxxxx)') }); return z.NEVER; }
});
const optPhone = z.preprocess((v) => (v === '' || v == null ? undefined : v), phone.optional());
const optCnic = z.preprocess((v) => (v === '' || v == null ? undefined : v), cnic.optional());
const optDate = z.preprocess((v) => (v === '' || v == null ? undefined : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, tt('Date is not valid', 'تاریخ درست نہیں')).optional());
const lat = z.coerce.number().min(23).max(38);
const lng = z.coerce.number().min(60).max(78);

const Address = z.object({
  label: optional(40),
  addressLine: trim(300).min(5, tt('Write the address in a bit more detail', 'پتہ تھوڑا تفصیل سے لکھیں')),
  landmark: optional(200),
  lat, lng,
});

const CustomerProfile = z.object({
  fullName: trim(120).min(3, tt('Enter the full name', 'پورا نام لکھیں')),
  fatherName: optional(120),
  email: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().email(tt('Email is not valid', 'ای میل درست نہیں')).optional()),
  gender: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.enum(['male', 'female', 'other']).optional()),
  /** Customers: optional unless CUSTOMER_CNIC_REQUIRED. Left empty later = the saved one stays. */
  cnic: optCnic,
  cnicExpiry: optDate,
  altPhone: optPhone,
  whatsappPhone: optPhone,
  address: Address.optional(),
}).merge(BankFields);

const RiderApplication = z.object({
  fullName: trim(120).min(3, tt('Enter the full name', 'پورا نام لکھیں')),
  fatherName: optional(120),
  cnic,
  cnicExpiry: optDate,
  whatsappPhone: optPhone,
  vehicleType: z.enum(['motorbike', 'bicycle', 'car']).default('motorbike'),
  vehicleRegNo: optional(20),
  drivingLicenseNo: optional(30),
  emergencyPhone: z.preprocess((v) => (v === '' || v == null ? undefined : v), phone.optional()),
  citySlug: z.string().default('multan'),
}).merge(BankFields);

const StoreApplication = z.object({
  storeName: trim(150).min(3, tt('Enter the store name', 'اسٹور کا نام لکھیں')),
  ownerName: trim(120).min(3, tt('Enter the owner\'s name', 'مالک کا نام لکھیں')),
  ownerFatherName: optional(120),
  /** Needed, unless this account already gave its CNIC (then empty keeps it). */
  ownerCnic: optCnic,
  ownerCnicExpiry: optDate,
  ownerAltPhone: optPhone,
  whatsappPhone: optPhone,
  ntnNo: optional(30),
  timingsText: optional(120),
  licenseNo: trim(100).min(3, tt('Enter the Drug Sale License number', 'ڈرگ سیل لائسنس نمبر لکھیں')),
  licenseExpiry: z.preprocess((v) => (v === '' ? undefined : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional()),
  storePhone: z.preprocess((v) => (v === '' || v == null ? undefined : v), phone.optional()),
  address: trim(300).min(5, tt('Enter the store address', 'اسٹور کا پتہ لکھیں')),
  lat, lng,
  is24Hours: bool.default(false),
  hasOwnRiders: bool.default(false),
  /** The person filling the form is the store's registered pharmacist. */
  ownerIsPharmacist: bool.default(true),
  pharmacistName: optional(120),
  pharmacistPhone: z.preprocess((v) => (v === '' || v == null ? undefined : v), phone.optional()),
  pharmacistRegNo: trim(60).min(3, tt('Enter the pharmacist\'s registration number', 'فارماسسٹ کا رجسٹریشن نمبر لکھیں')),
  citySlug: z.string().default('multan'),
  verticalSlug: z.string().default('pharmacy'),
}).merge(BankFields);

const AdminCustomer = z.object({
  phone,
  fullName: trim(120).min(3, tt('Enter the full name', 'پورا نام لکھیں')),
  email: z.preprocess((v) => (v === '' ? undefined : v), z.string().trim().email(tt('Email is not valid', 'ای میل درست نہیں')).optional()),
  gender: z.enum(['male', 'female', 'other']).optional(),
  altPhone: z.preprocess((v) => (v === '' || v == null ? undefined : v), phone.optional()),
  address: Address.optional(),
});

/** Admin edits any person's record. Only the fields sent change. */
const UserEdit = z.object({
  fullName: trim(120).min(3).optional(),
  email: z.preprocess((v) => (v === '' ? null : v), z.string().trim().email(tt('Email is not valid', 'ای میل درست نہیں')).nullable().optional()),
  cnic: z.preprocess((v) => (v === '' ? null : v), cnic.nullable().optional()),
  altPhone: z.preprocess((v) => (v === '' ? null : v), phone.nullable().optional()),
  gender: z.enum(['male', 'female', 'other']).nullable().optional(),
  fatherName: z.preprocess((v) => (v === '' ? null : v), trim(120).nullable().optional()),
  whatsappPhone: z.preprocess((v) => (v === '' ? null : v), phone.nullable().optional()),
  cnicExpiry: z.preprocess((v) => (v === '' ? null : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/, tt('Enter the date as YYYY-MM-DD', 'تاریخ YYYY-MM-DD میں لکھیں')).nullable().optional()),
  /** false = login closed (they can't sign in; open sessions end). */
  isActive: z.boolean().optional(),
  address: Address.optional(),
});

const RiderEdit = z.object({
  vehicleType: z.enum(['motorbike', 'bicycle', 'car']).optional(),
  vehicleRegNo: z.preprocess((v) => (v === '' ? null : v), trim(20).nullable().optional()),
  drivingLicenseNo: z.preprocess((v) => (v === '' ? null : v), trim(30).nullable().optional()),
  codLimit: z.coerce.number().min(0).max(200000).optional(),
});

const StoreEdit = z.object({
  storeName: trim(150).min(3).optional(),
  licenseNo: trim(100).min(3).optional(),
  licenseExpiry: z.preprocess((v) => (v === '' ? null : v), z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional()),
  storePhone: z.preprocess((v) => (v === '' ? null : v), phone.nullable().optional()),
  address: trim(300).min(5).optional(),
  lat: lat.optional(), lng: lng.optional(),
  is24Hours: z.boolean().optional(),
  hasOwnRiders: z.boolean().optional(),
  isOpen: z.boolean().optional(),
  serviceRadiusM: z.coerce.number().int().min(500).max(15000).optional(),
});

const Decision = z.object({ approve: z.boolean(), note: optional(300) });

type Files = Express.Multer.File[] | undefined;
const docsInterceptor = FilesInterceptor('docs', 4, { limits: { fileSize: 8 * 1024 * 1024 } });

function parse<T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
  const r = schema.safeParse(body);
  if (!r.success) {
    const i = r.error.issues[0];
    throw new BadRequestException({ message: i.message, field: i.path.join('.') });
  }
  return r.data;
}

@Controller()
export class RegistrationController {
  constructor(
    private db: DatabaseService, private auth: AuthService, private storage: StorageService, private rt: RealtimeService,
    private passwords: AppPasswordService, private bank: BankService,
  ) {}

  // ------------------------------------------------------------------ everyone
  /** Who am I: profile, saved addresses, and the state of any rider / pharmacy application. */
  @Get('me')
  async me(@CurrentUser() u: AuthUser) {
    const user = await this.db.one(
      `SELECT id, phone, full_name, father_name, email, role, city_id, cnic, cnic_expiry, alt_phone, whatsapp_phone, gender,
              is_phone_verified, signup_source, registered_at, created_at FROM users WHERE id = $1`, [u.sub]);
    if (!user) throw new NotFoundException();
    const addresses = await this.addresses(u.sub);
    const rider = await this.db.one(
      `SELECT id, vehicle_type, vehicle_reg_no, driving_license_no, is_verified, kyc_status, kyc_note, applied_at
       FROM riders WHERE user_id = $1`, [u.sub]);
    const bank = await this.bank.masked('customer', u.sub);
    const stores = await this.db.query(
      `SELECT s.id, s.store_name, s.address, s.is_verified, s.is_open, s.kyc_status, s.kyc_note, s.applied_at, v.slug AS vertical,
              v.kind AS vertical_kind, v.name AS vertical_name, v.name_ur AS vertical_name_ur, s.category_ids, s.public_code
       FROM stores s JOIN verticals v ON v.id = s.vertical_id
       WHERE s.owner_user_id = $1 OR s.id IN (SELECT store_id FROM store_staff WHERE user_id = $1 AND is_active)
       ORDER BY s.created_at`, [u.sub]);
    const storesWithBank = await Promise.all(stores.rows.map(async (s) => ({ ...s, bank: await this.bank.masked('store', s.id) })));
    // The whole CNIC is never sent back to an app: a lost phone or a shared computer shows only 36302-*******-1.
    return {
      ...user, cnic: maskCnic(user.cnic), has_cnic: !!user.cnic, cnic_required: env.CUSTOMER_CNIC_REQUIRED,
      is_registered: !!user.registered_at, addresses, bank,
      rider: rider ? { ...rider, bank: await this.bank.masked('rider', rider.id) } : null,
      stores: storesWithBank,
    };
  }

  /** Customer sign-up form (also used later to edit the profile). An address, if given, becomes the default. */
  @Put('me/profile')
  async saveProfile(@Body() body: unknown, @CurrentUser() u: AuthUser) {
    const p = parse(CustomerProfile, body);
    const bank = readBank(p, false);
    await this.db.tx(async (c) => {
      const cur = await this.db.one(`SELECT role::text AS role, cnic, phone FROM users WHERE id = $1 FOR UPDATE`, [u.sub], c);
      if (env.CUSTOMER_CNIC_REQUIRED && !p.cnic && !cur?.cnic) throw new BadRequestException({ message: tt('Enter the identity card (CNIC) number', 'شناختی کارڈ (CNIC) نمبر لکھیں'), field: 'cnic' });
      // A shop owner's or rider's CNIC was checked by the office: only the office changes it.
      if (p.cnic && cur?.cnic && p.cnic !== cur.cnic && cur.role !== 'customer') {
        throw new ConflictException({ message: tt('To change the CNIC, contact the SAB KUCH office.', 'شناختی کارڈ بدلنے کے لیے SAB KUCH دفتر سے رابطہ کریں۔'), field: 'cnic' });
      }
      if (p.altPhone && p.altPhone === cur?.phone) throw new BadRequestException({ message: tt('The second number must differ from your login number', 'دوسرا نمبر اپنے لاگ ان نمبر سے الگ لکھیں'), field: 'altPhone' });
      try {
        await this.db.query(
          `UPDATE users SET full_name = $2, email = COALESCE($3, email), gender = COALESCE($4, gender), alt_phone = COALESCE($5, alt_phone),
             father_name = COALESCE($6, father_name), cnic = COALESCE($7, cnic), cnic_expiry = COALESCE($8::date, cnic_expiry),
             whatsapp_phone = COALESCE($9, whatsapp_phone),
             city_id = COALESCE(city_id, (SELECT id FROM cities WHERE slug = 'multan')),
             registered_at = COALESCE(registered_at, NOW()), updated_at = NOW() WHERE id = $1`,
          [u.sub, p.fullName, p.email ?? null, p.gender ?? null, p.altPhone ?? null, p.fatherName ?? null, p.cnic ?? null,
           p.cnicExpiry ?? null, p.whatsappPhone ?? null], c);
      } catch (e: any) {
        if (e.code === '23505') throw new ConflictException(tt('This email is already on another account.', 'یہ ای میل پہلے سے کسی اور اکاؤنٹ پر ہے۔'));
        throw e;
      }
      if (p.address) await this.insertAddress(u.sub, { ...p.address, makeDefault: true }, c);
      if (bank) await this.bank.save(c, 'customer', u.sub, bank, u.sub);
    });
    return this.me(u);
  }

  /**
   * Change one's own payout / refund account: for: 'me' (customer refunds), 'rider', or 'store' with storeId (owner only).
   * A change clears the office's "checked" mark and tells the admin panel, so a payout never goes to a new account unseen.
   */
  @Put('me/bank')
  async saveMyBank(@Body() body: unknown, @CurrentUser() u: AuthUser) {
    const b = parse(BankFields.extend({ for: z.enum(['me', 'rider', 'store']).default('me'), storeId: z.string().uuid().optional() }), body);
    const bank = readBank(b, true)!;
    let kind: BankOwner = 'customer'; let ownerId = u.sub; let city: number | null = null;
    if (b.for === 'rider') {
      const r = await this.db.one(`SELECT id, city_id FROM riders WHERE user_id = $1`, [u.sub]);
      if (!r) throw new NotFoundException(tt('You are not a rider.', 'آپ رائیڈر نہیں ہیں۔'));
      kind = 'rider'; ownerId = r.id; city = r.city_id;
    } else if (b.for === 'store') {
      const s = b.storeId ? await this.db.one(
        `SELECT id, city_id FROM stores WHERE id = $1 AND (owner_user_id = $2
           OR id IN (SELECT store_id FROM store_staff WHERE user_id = $2 AND role = 'owner' AND is_active))`, [b.storeId, u.sub]) : null;
      if (!s) throw new ForbiddenException(tt('Only the business owner can change the bank account.', 'صرف کاروبار کا مالک بینک اکاؤنٹ بدل سکتا ہے۔'));
      kind = 'store'; ownerId = s.id; city = s.city_id;
    }
    const out = await this.db.tx((c) => this.bank.save(c, kind, ownerId, bank, u.sub));
    if (out.changed && city) this.rt.emit(`admin:city:${city}`, 'admin.bank_changed', { kind, id: ownerId });
    return this.bank.masked(kind, ownerId);
  }

  @Get('me/addresses')
  listAddresses(@CurrentUser() u: AuthUser) {
    return this.addresses(u.sub);
  }

  @Post('me/addresses')
  async addAddress(@Body() body: unknown, @CurrentUser() u: AuthUser) {
    const a = parse(Address.extend({ makeDefault: bool.default(false) }), body);
    return this.db.tx((c) => this.insertAddress(u.sub, a, c));
  }

  // ------------------------------------------------------------------ rider application (rider app)
  /** multipart/form-data: the fields of RiderApplication + docs[] (CNIC front/back, licence). Re-applying after a rejection is allowed. */
  @Post('register/rider')
  @UseInterceptors(docsInterceptor)
  async applyRider(@UploadedFiles() files: Files, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    const a = parse(RiderApplication, body);
    const bank = readBank(a, false);
    if (isStaffRole(u.role) || u.role === 'vendor') {
      throw new ConflictException(tt('This number is already a store/admin account. Use a different number for the rider.', 'یہ نمبر پہلے سے اسٹور/ایڈمن اکاؤنٹ ہے۔ رائیڈر کے لیے الگ نمبر استعمال کریں۔'));
    }
    const existing = await this.db.one(`SELECT id, kyc_status FROM riders WHERE user_id = $1`, [u.sub]);
    if (existing && existing.kyc_status !== 'rejected') {
      throw new ConflictException(existing.kyc_status === 'approved' ? tt('You are already a rider.', 'آپ پہلے سے رائیڈر ہیں۔') : tt('Your application has already been submitted.', 'آپ کی درخواست پہلے سے جمع ہے۔'));
    }
    const docs = await this.saveDocs(`kyc/rider/${u.sub}`, files);
    const riderId = await this.db.tx(async (c) => {
      const city = await this.city(a.citySlug, c);
      await this.db.query(
        `UPDATE users SET full_name = $2, cnic = $3, alt_phone = COALESCE($4, alt_phone), role = 'rider', city_id = $5,
           father_name = COALESCE($6, father_name), cnic_expiry = COALESCE($7::date, cnic_expiry), whatsapp_phone = COALESCE($8, whatsapp_phone),
           registered_at = COALESCE(registered_at, NOW()), updated_at = NOW() WHERE id = $1`,
        [u.sub, a.fullName, a.cnic, a.emergencyPhone ?? null, city, a.fatherName ?? null, a.cnicExpiry ?? null, a.whatsappPhone ?? null], c);
      const r = await this.db.one(
        `INSERT INTO riders (user_id, rider_type, city_id, vehicle_type, vehicle_reg_no, driving_license_no, doc_urls,
           is_verified, kyc_status, kyc_note, applied_at)
         VALUES ($1, 'platform', $2, $3, $4, $5, $6, FALSE, 'pending', NULL, NOW())
         ON CONFLICT (user_id) DO UPDATE SET vehicle_type = EXCLUDED.vehicle_type, vehicle_reg_no = EXCLUDED.vehicle_reg_no,
           driving_license_no = EXCLUDED.driving_license_no,
           doc_urls = CASE WHEN cardinality(EXCLUDED.doc_urls) > 0 THEN EXCLUDED.doc_urls ELSE riders.doc_urls END,
           is_verified = FALSE, kyc_status = 'pending', kyc_note = NULL, applied_at = NOW()
         RETURNING id`,
        [u.sub, city, a.vehicleType, a.vehicleRegNo ?? null, a.drivingLicenseNo ?? null, docs], c);
      if (bank) await this.bank.save(c, 'rider', r.id, bank, u.sub);
      await this.audit(c, u.sub, 'rider.apply', 'rider', r.id, null, { ...a, docs: docs.length });
      return { id: r.id as string, city };
    });
    this.rt.emit(`admin:city:${riderId.city}`, 'admin.application', { kind: 'rider', id: riderId.id, name: a.fullName });
    return { riderId: riderId.id, status: 'pending', ...(await this.auth.issueTokens(u.sub)) };
  }

  // ------------------------------------------------------------------ pharmacy application (pharmacy panel)
  /** multipart/form-data: StoreApplication fields + docs[] (Drug Sale License, CNIC, shop photo). */
  @Post('register/store')
  @UseInterceptors(docsInterceptor)
  async applyStore(@UploadedFiles() files: Files, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    const a = parse(StoreApplication, body);
    const terms = parse(TermsAcceptance, body);
    if (u.role === 'rider') throw new ConflictException(tt('This number is a rider account. Use a different number for the store.', 'یہ نمبر رائیڈر اکاؤنٹ ہے۔ اسٹور کے لیے الگ نمبر استعمال کریں۔'));
    if (!a.ownerIsPharmacist && !a.pharmacistPhone) throw new BadRequestException({ message: tt('Enter the pharmacist\'s mobile number', 'فارماسسٹ کا موبائل نمبر لکھیں'), field: 'pharmacistPhone' });
    await this.needCnic(u.sub, a.ownerCnic, 'ownerCnic');
    const bank = readBank(a, true);
    const pending = await this.db.one(
      `SELECT id FROM stores WHERE owner_user_id = $1 AND kyc_status = 'pending'`, [u.sub]);
    if (pending) throw new ConflictException(tt('Your application has already been submitted. Wait for the admin\'s decision.', 'آپ کی درخواست پہلے سے جمع ہے۔ ایڈمن کے فیصلے کا انتظار کریں۔'));
    const docs = await this.saveDocs(`kyc/store/${u.sub}`, files);
    const out = await this.db.tx(async (c) => {
      const city = await this.city(a.citySlug, c);
      const vertical = await this.db.one(`SELECT id FROM verticals WHERE slug = $1`, [a.verticalSlug], c);
      if (!vertical) throw new BadRequestException(tt('Category is not valid', 'کیٹیگری درست نہیں'));
      // Admins keep their role (owner testing); anyone else becomes a store account.
      await this.db.query(
        `UPDATE users SET full_name = $2, cnic = COALESCE($3, cnic), city_id = COALESCE(city_id, $4),
           father_name = COALESCE($5, father_name), cnic_expiry = COALESCE($6::date, cnic_expiry), alt_phone = COALESCE($7, alt_phone),
           role = CASE WHEN role::text IN ('super_admin','admin','ops','support','accounts','logistics','marketing') THEN role ELSE 'vendor' END,
           registered_at = COALESCE(registered_at, NOW()), updated_at = NOW() WHERE id = $1`,
        [u.sub, a.ownerName, a.ownerCnic ?? null, city, a.ownerFatherName ?? null, a.ownerCnicExpiry ?? null, a.ownerAltPhone ?? null], c);
      const s = await this.insertStore(c, u.sub, city, vertical.id, a, docs, false);
      await acceptAtSignup(this.db, c, s, u.sub, terms);
      if (bank) await this.bank.save(c, 'store', s, bank, u.sub);
      await this.audit(c, u.sub, 'store.apply', 'store', s, null, { ...a, docs: docs.length });
      return { id: s, city };
    });
    this.rt.emit(`admin:city:${out.city}`, 'admin.application', { kind: 'store', id: out.id, name: a.storeName });
    return { storeId: out.id, status: 'pending', ...(await this.auth.issueTokens(u.sub)) };
  }

  // ------------------------------------------------------------------ admin
  /** Applications waiting for a decision (or all, with ?status=all), with short-lived links to the documents. */
  @Perm('people.view') @Get('admin/applications')
  async applications(@Query('status') status = 'pending', @Query('cityId') cityId?: string) {
    const want = ['pending', 'approved', 'rejected'].includes(status) ? status : null;
    const city = cityId && /^\d+$/.test(cityId) ? Number(cityId) : null;
    const riders = await this.db.query(
      `SELECT r.id, 'rider' AS kind, u.full_name, u.father_name, u.phone, u.cnic, u.cnic_expiry, u.alt_phone AS emergency_phone,
              u.whatsapp_phone, u.is_phone_verified, u.signup_source, r.vehicle_type, r.vehicle_reg_no,
              r.driving_license_no, r.doc_urls, r.kyc_status, r.kyc_note, r.applied_at, r.is_verified
       FROM riders r JOIN users u ON u.id = r.user_id
       WHERE ($1::text IS NULL OR r.kyc_status = $1) AND ($2::int IS NULL OR r.city_id = $2)
       ORDER BY r.applied_at DESC NULLS LAST, r.created_at DESC LIMIT 200`, [want, city]);
    const stores = await this.db.query(
      `SELECT s.id, 'store' AS kind, s.store_name, s.address, s.phone AS store_phone, s.license_or_reg_no, s.license_expiry,
              s.is_24_hours, s.has_own_riders, s.doc_urls, s.kyc_status, s.kyc_note, s.applied_at, s.is_verified,
              ST_Y(s.location::geometry) AS lat, ST_X(s.location::geometry) AS lng,
              u.full_name AS owner_name, u.father_name AS owner_father_name, u.phone AS owner_phone, u.alt_phone AS owner_alt_phone,
              u.cnic AS owner_cnic, u.cnic_expiry AS owner_cnic_expiry, u.is_phone_verified AS owner_phone_verified, u.signup_source,
              s.whatsapp_phone, s.ntn_no, s.timings_text, v.name AS vertical, v.kind AS vertical_kind,
              s.description, (SELECT array_agg(c.name ORDER BY c.display_order) FROM categories c WHERE c.id = ANY (s.category_ids)) AS category_names,
              (SELECT json_agg(json_build_object('name', pu.full_name, 'phone', pu.phone, 'reg_no', st.pharmacist_reg_no))
                 FROM store_staff st JOIN users pu ON pu.id = st.user_id WHERE st.store_id = s.id AND st.role = 'pharmacist') AS pharmacists
       FROM stores s JOIN users u ON u.id = s.owner_user_id JOIN verticals v ON v.id = s.vertical_id
       WHERE ($1::text IS NULL OR s.kyc_status = $1) AND ($2::int IS NULL OR s.city_id = $2)
       ORDER BY s.applied_at DESC NULLS LAST, s.created_at DESC LIMIT 200`, [want, city]);
    const withDocs = (rows: any[]) => Promise.all(rows.map(async (r) => ({
      ...r, doc_urls: await Promise.all((r.doc_urls ?? []).map((k: string) => this.storage.signedUrl(k, 3600))),
      bank: await this.bank.masked(r.kind as BankOwner, r.id),
    })));
    return { riders: await withDocs(riders.rows), stores: await withDocs(stores.rows) };
  }

  @Perm('kyc.decide') @Post('admin/applications/:kind/:id/decision')
  async decide(@Param('kind') kind: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    if (kind !== 'rider' && kind !== 'store') throw new NotFoundException();
    const d = parse(Decision, body);
    if (!d.approve && !d.note) throw new BadRequestException({ message: tt('Write the reason for rejection (the applicant will see it)', 'انکار کی وجہ لکھیں (درخواست دینے والے کو نظر آئے گی)'), field: 'note' });
    const table = kind === 'rider' ? 'riders' : 'stores';
    const owner = kind === 'rider' ? 'user_id' : 'owner_user_id';
    const status = d.approve ? 'approved' : 'rejected';
    const row = await this.db.tx(async (c) => {
      const before = await this.db.one(`SELECT kyc_status, is_verified FROM ${table} WHERE id = $1 FOR UPDATE`, [id], c);
      if (!before) throw new NotFoundException();
      const extra = kind === 'rider' ? `, is_online = is_online AND $2` : '';
      const after = await this.db.one(
        `UPDATE ${table} SET is_verified = $2, kyc_status = $3, kyc_note = $4${extra} WHERE id = $1
         RETURNING id, ${owner} AS user_id, kyc_status, is_verified`, [id, d.approve, status, d.note ?? null], c);
      if (d.approve) {
        await this.db.query(
          `INSERT INTO wallets (owner_type, owner_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`, [kind, id], c);
        if (kind === 'store') {
          // The pharmacist named in the application gets panel access only now, after the admin checked it.
          const named = await this.db.query(
            `SELECT user_id FROM store_staff WHERE store_id = $1 AND role = 'pharmacist' AND user_id <> $2`, [id, after!.user_id], c);
          for (const r of named.rows) await releaseUnverifiedLogin(this.db, c, r.user_id);
          await this.db.query(
            `UPDATE users SET role = 'vendor' WHERE role = 'customer'
               AND id IN (SELECT user_id FROM store_staff WHERE store_id = $1 AND role = 'pharmacist')`, [id], c);
          await this.db.query(`UPDATE store_staff SET is_active = TRUE WHERE store_id = $1 AND role = 'pharmacist'`, [id], c);
        }
      }
      await this.audit(c, u.sub, `${kind}.${d.approve ? 'approve' : 'reject'}`, kind, id, before,
        { kyc_status: status, is_verified: d.approve, note: d.note ?? null });
      return after;
    });
    this.rt.toUser(row.user_id, 'kyc.decision', { kind, id, status, note: d.note ?? null });
    return row;
  }

  /** Customers who signed up, newest first. Search by name or phone. */
  @Perm('people.view') @Get('admin/cities/:cityId/customers')
  async customers(@Param('cityId', ParseIntPipe) cityId: number, @Query('q') q?: string, @CurrentUser() me?: AuthUser) {
    const r = await this.db.query(
      `SELECT u.id, u.full_name, u.phone, u.email, u.registered_at, u.created_at, u.last_login_at, u.is_active,
              u.signup_source, u.is_phone_verified,
              (SELECT address_line FROM user_addresses a WHERE a.user_id = u.id ORDER BY is_default DESC, created_at DESC LIMIT 1) AS address,
              (SELECT count(*) FROM orders o WHERE o.customer_id = u.id)::int AS orders,
              (SELECT count(*) FROM orders o WHERE o.customer_id = u.id AND o.status = 'delivered')::int AS delivered,
              (SELECT count(*) FROM prescription_requests p WHERE p.customer_id = u.id)::int AS requests
       FROM users u
       WHERE u.role = 'customer' AND (u.city_id = $1 OR u.city_id IS NULL)
         AND ($2::text IS NULL OR ${piiSearchSql(me, 'phone', 'u.phone', '$2')} OR u.full_name ILIKE '%' || $2 || '%')
       ORDER BY u.created_at DESC LIMIT 200`, [cityId, q?.trim() ? q.trim().replace(/^0/, '') : null]);
    return r.rows;
  }

  /** Admin adds a rider directly (e.g. after an interview at the office). Approved at once. */
  @Perm('people.edit') @Post('admin/riders')
  async adminAddRider(@Body() body: unknown, @CurrentUser() u: AuthUser) {
    const a = parse(RiderApplication.extend({ phone }), body);
    const bank = readBank(a, false);
    if (bank && !can(u, 'bank.view')) throw new ForbiddenException(tt('Only admin / accounts can add a bank account.', 'بینک اکاؤنٹ صرف ایڈمن / اکاؤنٹس ڈال سکتے ہیں۔'));
    return this.db.tx(async (c) => {
      const city = await this.city(a.citySlug, c);
      const user = await this.userFor(c, a.phone, a.fullName, 'rider', city);
      if (isStaffRole(user.role) || user.role === 'vendor') throw new ConflictException(tt('This number is a store/admin account.', 'یہ نمبر اسٹور/ایڈمن اکاؤنٹ ہے۔'));
      await releaseUnverifiedLogin(this.db, c, user.id);
      await this.db.query(
        `UPDATE users SET cnic = $2, alt_phone = COALESCE($3, alt_phone), role = 'rider', father_name = COALESCE($4, father_name),
           cnic_expiry = COALESCE($5::date, cnic_expiry), whatsapp_phone = COALESCE($6, whatsapp_phone), signup_source = COALESCE(signup_source, 'office')
         WHERE id = $1`,
        [user.id, a.cnic, a.emergencyPhone ?? null, a.fatherName ?? null, a.cnicExpiry ?? null, a.whatsappPhone ?? null], c);
      const r = await this.db.one(
        `INSERT INTO riders (user_id, rider_type, city_id, vehicle_type, vehicle_reg_no, driving_license_no, is_verified, kyc_status, applied_at)
         VALUES ($1, 'platform', $2, $3, $4, $5, TRUE, 'approved', NOW())
         ON CONFLICT (user_id) DO UPDATE SET vehicle_type = EXCLUDED.vehicle_type, vehicle_reg_no = EXCLUDED.vehicle_reg_no,
           driving_license_no = EXCLUDED.driving_license_no, is_verified = TRUE, kyc_status = 'approved', kyc_note = NULL
         RETURNING id`, [user.id, city, a.vehicleType, a.vehicleRegNo ?? null, a.drivingLicenseNo ?? null], c);
      await this.db.query(`INSERT INTO wallets (owner_type, owner_id) VALUES ('rider', $1) ON CONFLICT DO NOTHING`, [r.id], c);
      if (bank) await this.bank.save(c, 'rider', r.id, bank, u.sub);
      await this.audit(c, u.sub, 'rider.create', 'rider', r.id, null, { phone: a.phone, name: a.fullName });
      return { riderId: r.id, userId: user.id };
    });
  }

  /** Admin adds a pharmacy directly. Approved at once; the owner logs in to the pharmacy panel with ownerPhone. */
  @Perm('people.edit') @Post('admin/stores')
  async adminAddStore(@Body() body: unknown, @CurrentUser() u: AuthUser) {
    const a = parse(StoreApplication.extend({ ownerPhone: phone }), body);
    if (!a.ownerIsPharmacist && !a.pharmacistPhone) throw new BadRequestException({ message: tt('Enter the pharmacist\'s mobile number', 'فارماسسٹ کا موبائل نمبر لکھیں'), field: 'pharmacistPhone' });
    const bank = readBank(a, false);
    if (bank && !can(u, 'bank.view')) throw new ForbiddenException(tt('Only admin / accounts can add a bank account.', 'بینک اکاؤنٹ صرف ایڈمن / اکاؤنٹس ڈال سکتے ہیں۔'));
    return this.db.tx(async (c) => {
      const city = await this.city(a.citySlug, c);
      const vertical = await this.db.one(`SELECT id FROM verticals WHERE slug = $1`, [a.verticalSlug], c);
      if (!vertical) throw new BadRequestException(tt('Category is not valid', 'کیٹیگری درست نہیں'));
      const owner = await this.userFor(c, a.ownerPhone, a.ownerName, 'vendor', city);
      if (owner.role === 'rider') throw new ConflictException(tt('This number is a rider account.', 'یہ نمبر رائیڈر اکاؤنٹ ہے۔'));
      await releaseUnverifiedLogin(this.db, c, owner.id);
      if (!a.ownerCnic) {
        const has = await this.db.one(`SELECT cnic FROM users WHERE id = $1`, [owner.id], c);
        if (!has?.cnic) throw new BadRequestException({ message: tt('Enter the owner\'s CNIC', 'مالک کا شناختی کارڈ نمبر لکھیں'), field: 'ownerCnic' });
      }
      await this.db.query(
        `UPDATE users SET cnic = COALESCE($2, cnic), father_name = COALESCE($3, father_name), cnic_expiry = COALESCE($4::date, cnic_expiry),
           alt_phone = COALESCE($5, alt_phone), signup_source = COALESCE(signup_source, 'office'),
           role = CASE WHEN role::text IN ('super_admin','admin','ops','support','accounts','logistics','marketing') THEN role ELSE 'vendor' END WHERE id = $1`,
        [owner.id, a.ownerCnic ?? null, a.ownerFatherName ?? null, a.ownerCnicExpiry ?? null, a.ownerAltPhone ?? null], c);
      const s = await this.insertStore(c, owner.id, city, vertical.id, a, [], true);
      if (bank) await this.bank.save(c, 'store', s, bank, u.sub);
      await this.audit(c, u.sub, 'store.create', 'store', s, null, { name: a.storeName, ownerPhone: a.ownerPhone });
      return { storeId: s, ownerUserId: owner.id };
    });
  }


  // ------------------------------------------------------------------ admin: full registration desk
  /** Admin registers a customer (e.g. on the phone or at the counter). They log in later with their number. */
  @Perm('people.edit') @Post('admin/customers')
  async adminAddCustomer(@Body() body: unknown, @CurrentUser() u: AuthUser) {
    const a = parse(AdminCustomer, body);
    return this.db.tx(async (c) => {
      const city = await this.city('multan', c);
      const exists = await this.db.one(`SELECT id, role FROM users WHERE phone = $1`, [a.phone], c);
      if (exists && exists.role !== 'customer') throw new ConflictException(tt(`This number is already a ${exists.role} account.`, `یہ نمبر پہلے سے ${exists.role} اکاؤنٹ ہے۔`));
      let user;
      try {
        user = await this.db.one(
          `INSERT INTO users (phone, full_name, email, gender, alt_phone, role, city_id, registered_at) VALUES ($1,$2,$3,$4,$5,'customer',$6,NOW())
           ON CONFLICT (phone) DO UPDATE SET full_name = EXCLUDED.full_name, email = COALESCE(EXCLUDED.email, users.email),
             gender = COALESCE(EXCLUDED.gender, users.gender), alt_phone = COALESCE(EXCLUDED.alt_phone, users.alt_phone),
             registered_at = COALESCE(users.registered_at, NOW())
           RETURNING id`, [a.phone, a.fullName, a.email ?? null, a.gender ?? null, a.altPhone ?? null, city], c);
      } catch (e: any) {
        if (e.code === '23505') throw new ConflictException(tt('This email is already on another account.', 'یہ ای میل پہلے سے کسی اور اکاؤنٹ پر ہے۔'));
        throw e;
      }
      if (a.address) await this.insertAddress(user!.id, { ...a.address, makeDefault: true }, c);
      await this.audit(c, u.sub, 'customer.create', 'user', user!.id, null, { phone: a.phone, name: a.fullName });
      return { userId: user!.id };
    });
  }

  /** One person's full record for the admin edit screen: profile, addresses, rider / store rows with document links. */
  @Perm('people.view') @Get('admin/users/:id')
  async adminUser(@Param('id', ParseUUIDPipe) id: string) {
    const user = await this.db.one(
      `SELECT id, phone, full_name, father_name, email, role, cnic, cnic_expiry, alt_phone, whatsapp_phone, gender, is_active,
              is_phone_verified, signup_source, registered_at, created_at, last_login_at FROM users WHERE id = $1`, [id]);
    if (!user) throw new NotFoundException();
    const rider = await this.db.one(
      `SELECT id, vehicle_type, vehicle_reg_no, driving_license_no, doc_urls, is_verified, kyc_status, kyc_note, cod_limit::float AS cod_limit
       FROM riders WHERE user_id = $1`, [id]);
    const stores = await this.db.query(
      `SELECT s.id, s.store_name, s.license_or_reg_no, s.license_expiry, s.phone AS store_phone, s.address, s.is_24_hours, s.has_own_riders,
              s.is_open, s.is_verified, s.kyc_status, s.kyc_note, s.doc_urls, s.service_radius_m, s.whatsapp_phone, s.ntn_no, s.timings_text,
              ST_Y(s.location::geometry) AS lat, ST_X(s.location::geometry) AS lng
       FROM stores s WHERE s.owner_user_id = $1 OR s.id IN (SELECT store_id FROM store_staff WHERE user_id = $1) ORDER BY s.created_at`, [id]);
    const signed = (keys: string[] | null) => Promise.all((keys ?? []).map((k) => this.storage.signedUrl(k, 3600)));
    return {
      ...user,
      login: await this.passwords.status(id),
      addresses: await this.addresses(id),
      bank: await this.bank.masked('customer', id),
      rider: rider ? { ...rider, doc_urls: await signed(rider.doc_urls), bank: await this.bank.masked('rider', rider.id) } : null,
      stores: await Promise.all(stores.rows.map(async (s) => ({ ...s, doc_urls: await signed(s.doc_urls), bank: await this.bank.masked('store', s.id) }))),
    };
  }

  /** The whole account number of one customer / store / rider (owner, admins, accounts). Every look is logged. */
  @Perm('bank.view') @Get('admin/bank/:kind/:id')
  revealBank(@Param('kind') kind: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.bank.reveal(this.bankKind(kind), id, u.sub);
  }

  /** Office sets or corrects a payout account (e.g. from a cheque or bank letter the business brought). */
  @Perm('bank.view') @Put('admin/bank/:kind/:id')
  async adminSetBank(@Param('kind') kind: string, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    const k = this.bankKind(kind);
    const table = k === 'customer' ? 'users' : k === 'store' ? 'stores' : 'riders';
    if (!(await this.db.one(`SELECT id FROM ${table} WHERE id = $1`, [id]))) throw new NotFoundException();
    const bank = readBank(parse(BankFields, body), true)!;
    await this.db.tx((c) => this.bank.save(c, k, id, bank, u.sub));
    return this.bank.masked(k, id);
  }

  /** Office checked the account (e.g. a Rs 1 test transfer reached the right name). */
  @Perm('kyc.decide') @Post('admin/bank/:kind/:id/checked')
  bankChecked(@Param('kind') kind: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    return this.bank.markChecked(this.bankKind(kind), id, u.sub);
  }

  /**
   * Set or reset a person's app login password (customer, rider, pharmacy). Empty body = the system makes one.
   * The new password is returned once, for the office to tell the person; their open app sessions end.
   */
  @Perm('people.edit') @Post('admin/users/:id/password')
  async adminSetPassword(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    const b = parse(z.object({ password: z.string().max(40).optional() }), body ?? {});
    const target = await this.db.one(`SELECT role FROM users WHERE id = $1`, [id]);
    if (!target) throw new NotFoundException();
    if (isStaffRole(target.role)) throw new ForbiddenException(tt('Change staff passwords from the Staff tab.', 'اسٹاف کا پاس ورڈ اسٹاف ٹیب سے بدلیں۔'));
    return this.passwords.setByOffice(id, u.sub, b.password);
  }

  @Perm('people.edit') @Patch('admin/users/:id')
  async adminEditUser(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    const e = parse(UserEdit, body);
    if (id === u.sub && e.isActive === false) throw new BadRequestException(tt('You cannot switch off your own login.', 'اپنا ہی لاگ ان بند نہیں کر سکتے۔'));
    if (e.isActive !== undefined && !can(u, 'users.block')) throw new ForbiddenException(tt('Only admin can switch logins off or on.', 'لاگ ان بند/چالو کرنے کی اجازت صرف ایڈمن کو ہے۔'));
    const target = await this.db.one(`SELECT role FROM users WHERE id = $1`, [id]);
    if (isStaffRole(target?.role) && !can(u, 'staff.manage')) throw new ForbiddenException(tt('Only the owner can change staff accounts.', 'اسٹاف کے اکاؤنٹ صرف مالک بدل سکتا ہے۔'));
    await this.db.tx(async (c) => {
      const before = await this.db.one(`SELECT full_name, email, cnic, alt_phone, gender, is_active FROM users WHERE id = $1 FOR UPDATE`, [id], c);
      if (!before) throw new NotFoundException();
      const sets: string[] = []; const vals: unknown[] = [id];
      const put = (col: string, v: unknown) => { if (v !== undefined) { vals.push(v); sets.push(`${col} = $${vals.length}`); } };
      put('full_name', e.fullName); put('email', e.email); put('cnic', e.cnic); put('alt_phone', e.altPhone); put('gender', e.gender); put('is_active', e.isActive);
      put('father_name', e.fatherName); put('whatsapp_phone', e.whatsappPhone); put('cnic_expiry', e.cnicExpiry);
      if (sets.length) {
        try {
          await this.db.query(`UPDATE users SET ${sets.join(', ')}, registered_at = COALESCE(registered_at, NOW()), updated_at = NOW() WHERE id = $1`, vals, c);
        } catch (err: any) {
          if (err.code === '23505') throw new ConflictException(tt('This email is already on another account.', 'یہ ای میل پہلے سے کسی اور اکاؤنٹ پر ہے۔'));
          throw err;
        }
      }
      if (e.isActive === false) {
        // Closed login: end their sessions and take a rider off duty.
        await this.db.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`, [id], c);
        await this.db.query(`UPDATE riders SET is_online = FALSE WHERE user_id = $1`, [id], c);
      }
      if (e.address) await this.insertAddress(id, { ...e.address, makeDefault: true }, c);
      await this.audit(c, u.sub, e.isActive === false ? 'user.deactivate' : e.isActive === true ? 'user.activate' : 'user.update', 'user', id, before,
        { ...e, address: e.address ? e.address.addressLine : undefined });
    });
    if (e.isActive !== undefined) {
      forgetUser(id);
      if (e.isActive === false) this.rt.disconnectUser(id);
    }
    return this.adminUser(id);
  }

  @Perm('people.edit') @Patch('admin/riders/:id')
  async adminEditRider(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    const e = parse(RiderEdit, body);
    if (e.codLimit !== undefined && !can(u, 'finance.act')) throw new ForbiddenException(tt('Only admin can change the cash limit.', 'کیش کی حد صرف ایڈمن بدل سکتا ہے۔'));
    const row = await this.db.tx(async (c) => {
      const before = await this.db.one(`SELECT user_id, vehicle_type, vehicle_reg_no, driving_license_no, cod_limit FROM riders WHERE id = $1 FOR UPDATE`, [id], c);
      if (!before) throw new NotFoundException();
      await this.db.query(
        `UPDATE riders SET vehicle_type = COALESCE($2, vehicle_type),
           vehicle_reg_no = CASE WHEN $6 THEN $3 ELSE vehicle_reg_no END,
           driving_license_no = CASE WHEN $7 THEN $4 ELSE driving_license_no END,
           cod_limit = COALESCE($5, cod_limit) WHERE id = $1`,
        [id, e.vehicleType ?? null, e.vehicleRegNo ?? null, e.drivingLicenseNo ?? null, e.codLimit ?? null,
         e.vehicleRegNo !== undefined, e.drivingLicenseNo !== undefined], c);
      await this.audit(c, u.sub, 'rider.update', 'rider', id, before, e);
      return before;
    });
    return this.adminUser(row.user_id);
  }

  @Perm('people.edit') @Patch('admin/stores/:id')
  async adminEditStore(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    const e = parse(StoreEdit, body);
    if ((e.lat === undefined) !== (e.lng === undefined)) throw new BadRequestException(tt('Give both latitude and longitude.', 'لیٹیٹیوڈ اور لونگیٹیوڈ دونوں دیں۔'));
    const row = await this.db.tx(async (c) => {
      const before = await this.db.one(
        `SELECT owner_user_id, store_name, license_or_reg_no, license_expiry, phone, address, is_24_hours, has_own_riders, is_open, service_radius_m,
                ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng FROM stores WHERE id = $1 FOR UPDATE`, [id], c);
      if (!before) throw new NotFoundException();
      const sets: string[] = []; const vals: unknown[] = [id];
      const put = (col: string, v: unknown) => { if (v !== undefined) { vals.push(v); sets.push(`${col} = $${vals.length}`); } };
      put('store_name', e.storeName); put('license_or_reg_no', e.licenseNo); put('license_expiry', e.licenseExpiry); put('phone', e.storePhone);
      put('address', e.address); put('is_24_hours', e.is24Hours); put('has_own_riders', e.hasOwnRiders); put('is_open', e.isOpen);
      put('service_radius_m', e.serviceRadiusM);
      if (e.lat !== undefined && e.lng !== undefined) {
        vals.push(e.lng, e.lat);
        const p = `ST_SetSRID(ST_MakePoint($${vals.length - 1},$${vals.length}),4326)`;
        sets.push(`location = ${p}::geography`, `zone_id = (SELECT id FROM zones WHERE ST_Covers(boundary, ${p}::geography) LIMIT 1)`);
      }
      if (sets.length) await this.db.query(`UPDATE stores SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $1`, vals, c);
      await this.audit(c, u.sub, 'store.update', 'store', id, before, e);
      return before;
    });
    if (e.isOpen !== undefined) this.rt.toStore(id, 'store.status', { storeId: id, isOpen: e.isOpen });
    return this.adminUser(row.owner_user_id);
  }

  /** Admin uploads documents for a rider or a pharmacy (multipart docs[], up to 4 per call, 10 kept). */
  @Perm('people.edit') @Post('admin/:kind/:id/docs')
  @UseInterceptors(docsInterceptor)
  async adminDocs(@Param('kind') kind: string, @Param('id', ParseUUIDPipe) id: string, @UploadedFiles() files: Files, @CurrentUser() u: AuthUser) {
    if (kind !== 'riders' && kind !== 'stores') throw new NotFoundException();
    if (!files?.length) throw new BadRequestException(tt('No file attached.', 'کوئی فائل نہیں لگائی۔'));
    const owner = kind === 'riders' ? 'user_id' : 'owner_user_id';
    const row = await this.db.one(`SELECT ${owner} AS user_id, cardinality(doc_urls) AS n FROM ${kind} WHERE id = $1`, [id]);
    if (!row) throw new NotFoundException();
    if (row.n + files.length > 10) throw new BadRequestException(tt('At most 10 documents.', 'زیادہ سے زیادہ 10 دستاویزات۔'));
    const keys = await this.saveDocs(`kyc/${kind === 'riders' ? 'rider' : 'store'}/${row.user_id}`, files);
    await this.db.tx(async (c) => {
      await this.db.query(`UPDATE ${kind} SET doc_urls = doc_urls || $2::text[] WHERE id = $1`, [id, keys], c);
      await this.audit(c, u.sub, `${kind === 'riders' ? 'rider' : 'store'}.docs`, kind === 'riders' ? 'rider' : 'store', id, null, { added: keys.length });
    });
    return this.adminUser(row.user_id);
  }

  /** Search everyone (customers, riders, pharmacy staff) by name, phone or CNIC, for the registration desk. */
  @Perm('people.view') @Get('admin/people')
  async people(@Query('q') q?: string, @Query('role') role?: string, @CurrentUser() me?: AuthUser) {
    const r = await this.db.query(
      `SELECT u.id, u.full_name, u.phone, u.cnic, u.role, u.is_active, u.registered_at, u.created_at,
              r.kyc_status AS rider_status,
              (SELECT string_agg(s.store_name || ' (' || s.kyc_status || ')', ', ') FROM stores s WHERE s.owner_user_id = u.id
                 OR s.id IN (SELECT store_id FROM store_staff WHERE user_id = u.id)) AS stores
       FROM users u LEFT JOIN riders r ON r.user_id = u.id
       WHERE ($1::text IS NULL OR u.role::text = $1)
         AND ($2::text IS NULL OR ${piiSearchSql(me, 'phone', 'u.phone', '$2')} OR u.full_name ILIKE '%' || $2 || '%' OR ${piiSearchSql(me, 'cnic', 'u.cnic', '$2')}
              OR EXISTS (SELECT 1 FROM stores s WHERE s.store_name ILIKE '%' || $2 || '%' AND (s.owner_user_id = u.id
                   OR s.id IN (SELECT store_id FROM store_staff WHERE user_id = u.id))))
       ORDER BY u.created_at DESC LIMIT 100`,
      [role && ['customer', 'rider', 'vendor', 'admin'].includes(role) ? role : null, q?.trim() ? q.trim().replace(/^0/, '') : null]);
    return r.rows;
  }

  // ------------------------------------------------------------------ helpers
  private async addresses(userId: string) {
    const r = await this.db.query(
      `SELECT id, label, address_line, landmark, is_default, zone_id,
              ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng
       FROM user_addresses WHERE user_id = $1 ORDER BY is_default DESC, created_at DESC`, [userId]);
    return r.rows;
  }

  private async insertAddress(userId: string, a: z.infer<typeof Address> & { makeDefault?: boolean }, c: PoolClient) {
    const count = await this.db.one<{ n: number }>(`SELECT count(*)::int AS n FROM user_addresses WHERE user_id = $1`, [userId], c);
    if ((count?.n ?? 0) >= 10) throw new BadRequestException(tt('At most 10 addresses can be saved.', 'زیادہ سے زیادہ 10 پتے محفوظ ہو سکتے ہیں۔'));
    const makeDefault = a.makeDefault || !count?.n;
    if (makeDefault) await this.db.query(`UPDATE user_addresses SET is_default = FALSE WHERE user_id = $1`, [userId], c);
    return this.db.one(
      `INSERT INTO user_addresses (user_id, label, address_line, landmark, location, zone_id, is_default)
       VALUES ($1, $2, $3, $4, ST_SetSRID(ST_MakePoint($5,$6),4326)::geography,
         (SELECT id FROM zones WHERE ST_Covers(boundary, ST_SetSRID(ST_MakePoint($5,$6),4326)::geography) LIMIT 1), $7)
       RETURNING id, label, address_line, landmark, is_default, zone_id, ST_Y(location::geometry) AS lat, ST_X(location::geometry) AS lng`,
      [userId, a.label ?? 'Home', a.addressLine, a.landmark ?? null, a.lng, a.lat, makeDefault], c);
  }

  private async insertStore(c: PoolClient, ownerId: string, city: number, verticalId: number,
                            a: z.infer<typeof StoreApplication>, docs: string[], approved: boolean): Promise<string> {
    const s = await this.db.one(
      `INSERT INTO stores (owner_user_id, vertical_id, city_id, zone_id, store_name, license_or_reg_no, license_expiry, doc_urls, phone,
          address, location, is_24_hours, has_own_riders, is_verified, is_open, kyc_status, applied_at, whatsapp_phone, ntn_no, timings_text)
       VALUES ($1,$2,$3,(SELECT id FROM zones WHERE ST_Covers(boundary, ST_SetSRID(ST_MakePoint($11,$12),4326)::geography) LIMIT 1),
          $4,$5,$6,$7,$8,$9,ST_SetSRID(ST_MakePoint($11,$12),4326)::geography,$10,$13,$14,FALSE,$15,NOW(),$16,$17,$18)
       RETURNING id`,
      [ownerId, verticalId, city, a.storeName, a.licenseNo, a.licenseExpiry ?? null, docs, a.storePhone ?? null, a.address,
       a.is24Hours, a.lng, a.lat, a.hasOwnRiders, approved, approved ? 'approved' : 'pending',
       a.whatsappPhone ?? null, a.ntnNo ?? null, a.timingsText ?? null], c);
    if (a.ownerIsPharmacist) {
      await this.db.query(
        `INSERT INTO store_staff (store_id, user_id, role, pharmacist_reg_no) VALUES ($1,$2,'pharmacist',$3)`, [s.id, ownerId, a.pharmacistRegNo], c);
    } else {
      // Someone signing up a shop can type ANY number here. Until an admin approves the shop that number's
      // account is not changed and is not linked to the shop (before, it was turned into a store account at once).
      const ph = await this.userFor(c, a.pharmacistPhone!, a.pharmacistName ?? 'Pharmacist', approved ? 'vendor' : 'customer', city);
      if (ph.role === 'rider') throw new ConflictException(tt('The pharmacist\'s number is a rider account. Give another number.', 'فارماسسٹ کا نمبر رائیڈر اکاؤنٹ ہے۔ دوسرا نمبر دیں۔'));
      if (approved) await releaseUnverifiedLogin(this.db, c, ph.id);
      if (approved && ph.role === 'customer') {
        // A number that has only shopped before can become this store's pharmacist.
        await this.db.query(`UPDATE users SET role = 'vendor' WHERE id = $1`, [ph.id], c);
      }
      await this.db.query(
        `INSERT INTO store_staff (store_id, user_id, role, pharmacist_reg_no, is_active) VALUES ($1,$2,'pharmacist',$3,$4)
         ON CONFLICT (store_id, user_id) DO UPDATE SET role = 'pharmacist', pharmacist_reg_no = EXCLUDED.pharmacist_reg_no, is_active = EXCLUDED.is_active`,
        [s.id, ph.id, a.pharmacistRegNo, approved], c);
    }
    if (approved) await this.db.query(`INSERT INTO wallets (owner_type, owner_id) VALUES ('store', $1) ON CONFLICT DO NOTHING`, [s.id], c);
    return s.id;
  }

  /** Existing user for this phone, or a new one (they log in later with an SMS code). */
  private async userFor(c: PoolClient, phoneE164: string, name: string, role: 'rider' | 'vendor' | 'customer', city: number) {
    return (await this.db.one(
      `INSERT INTO users (phone, full_name, role, city_id, registered_at) VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (phone) DO UPDATE SET full_name = COALESCE(users.full_name, EXCLUDED.full_name),
         registered_at = COALESCE(users.registered_at, NOW())
       RETURNING id, role`, [phoneE164, name, role, city], c))!;
  }

  private async city(slug: string, c: PoolClient): Promise<number> {
    const r = await this.db.one(`SELECT id FROM cities WHERE slug = $1 AND is_active`, [slug], c);
    if (!r) throw new BadRequestException(tt('This city is not included yet', 'یہ شہر ابھی شامل نہیں'));
    return r.id;
  }

  private async saveDocs(prefix: string, files: Files): Promise<string[]> {
    const out: string[] = [];
    for (const f of files ?? []) {
      if (!['image/jpeg', 'image/png', 'image/webp', 'application/pdf'].includes(f.mimetype)) {
        throw new BadRequestException(tt('Documents must be photos (JPG/PNG) or PDF only.', 'دستاویزات صرف تصویر (JPG/PNG) یا پی ڈی ایف۔'));
      }
      out.push(await this.storage.put(prefix, f.buffer, f.mimetype));
    }
    return out;
  }

  /** CNIC and account numbers never go into audit_logs: only that they were given. */
  private audit(c: PoolClient, actor: string, action: string, type: string, id: string, before: unknown, after: unknown) {
    return this.db.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, before, after) VALUES ($1,$2,$3,$4,$5,$6)`,
      [actor, action, type, id, scrubPii(before), scrubPii(after)], c);
  }

  /** A shop / pharmacy form needs the owner's CNIC, unless this account already gave it. */
  private async needCnic(userId: string, given: string | undefined, field: string) {
    if (given) return;
    const r = await this.db.one(`SELECT cnic FROM users WHERE id = $1`, [userId]);
    if (!r?.cnic) throw new BadRequestException({ message: tt('Enter the owner\'s identity card (CNIC) number', 'مالک کا شناختی کارڈ (CNIC) نمبر لکھیں'), field });
  }

  private bankKind(kind: string): BankOwner {
    if (kind === 'customer' || kind === 'store' || kind === 'rider') return kind;
    throw new NotFoundException();
  }
}
