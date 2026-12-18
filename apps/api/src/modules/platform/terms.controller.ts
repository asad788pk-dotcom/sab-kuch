import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Perm, Public, Roles } from '../../common/auth/decorators';
import { DatabaseService } from '../../database/database.service';
import { t as tt } from '../../common/i18n';

/** What a sign-up form sends to say the owner read and accepted the terms shown to them. */
export const TermsAcceptance = z.object({
  acceptTerms: z.preprocess((v) => v === true || v === 'true' || v === '1' || v === 'on', z.boolean()).optional(),
  termsVersion: z.coerce.number().int().positive().optional(),
});

/** The terms in force now (the newest version), or null before any is published. */
export async function currentTerms(db: DatabaseService, c?: PoolClient) {
  return db.one(`SELECT version, title, body_ur, body_en, created_at FROM business_terms ORDER BY version DESC LIMIT 1`, [], c);
}

/**
 * Records that the owner accepted the terms at sign-up. A form that shows an older version than the one in force
 * (the admin published a new one while it was open) is turned back, so nobody accepts text they did not see.
 * A sign-up without the tick (an older app) leaves the business "not accepted": its panel asks for it afterwards.
 */
export async function acceptAtSignup(db: DatabaseService, c: PoolClient, storeId: string, userId: string, a: z.infer<typeof TermsAcceptance>) {
  if (!a.acceptTerms) return;
  const cur = await currentTerms(db, c);
  if (!cur) return;
  if (a.termsVersion !== cur.version) {
    throw new ConflictException({ code: 'TERMS_CHANGED', message: tt('The terms have just changed. Read them again and tick the box.', 'شرائط ابھی بدلی ہیں۔ دوبارہ پڑھ کر خانے پر نشان لگائیں۔'), field: 'acceptTerms' });
  }
  await db.query(`UPDATE stores SET terms_version = $2, terms_accepted_at = NOW(), terms_accepted_by = $3 WHERE id = $1`, [storeId, cur.version, userId], c);
  await db.query(
    `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, after) VALUES ($1, 'business.terms_accept', 'store', $2, $3)`,
    [userId, storeId, { version: cur.version, at: 'signup' }], c);
}

const NewTerms = z.object({
  title: z.string().trim().min(3).max(150),
  bodyUr: z.string().trim().min(20, tt('Write the terms in Urdu', 'شرائط اردو میں لکھیں')).max(20000),
  bodyEn: z.string().trim().min(20, tt('Write the terms in English', 'شرائط انگریزی میں لکھیں')).max(20000),
  note: z.string().trim().max(300).optional(),
});
const Accept = z.object({ version: z.coerce.number().int().positive() });

function parse<T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
  const r = schema.safeParse(body);
  if (!r.success) {
    const i = r.error.issues[0];
    throw new BadRequestException({ message: i.message, field: i.path.join('.') });
  }
  return r.data;
}

/**
 * Business terms and conditions.
 *  - Anyone (the sign-up forms): the terms in force now.
 *  - The owner: whether their business accepted them, and accept them in the panel (a business the office added,
 *    or after the admin published a new version).
 *  - Admin: every version and how many businesses accepted it; publish a new version.
 */
@Controller()
export class TermsController {
  constructor(private db: DatabaseService) {}

  @Public() @Get('terms/business')
  async current() {
    return (await currentTerms(this.db)) ?? null;
  }

  @Roles('vendor') @Get('my/businesses/:id/terms')
  async mine(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    const s = await this.db.one(
      `SELECT s.terms_version, s.terms_accepted_at, au.full_name AS accepted_by_name,
              (s.owner_user_id = $2 OR EXISTS (SELECT 1 FROM store_staff st WHERE st.store_id = s.id AND st.user_id = $2 AND st.role = 'owner' AND st.is_active)) AS is_owner,
              (s.owner_user_id = $2 OR EXISTS (SELECT 1 FROM store_staff st WHERE st.store_id = s.id AND st.user_id = $2 AND st.is_active)) AS works_here
       FROM stores s LEFT JOIN users au ON au.id = s.terms_accepted_by WHERE s.id = $1`, [id, u.sub]);
    if (!s?.works_here) throw new ForbiddenException();
    const cur = await currentTerms(this.db);
    return {
      current: cur,
      accepted: s.terms_version ? { version: s.terms_version, at: s.terms_accepted_at, by: s.accepted_by_name } : null,
      upToDate: !cur || s.terms_version === cur.version,
      canAccept: !!s.is_owner,
    };
  }

  /** Only the owner accepts, for their own business: an admin or a staff login can't accept on their behalf. */
  @Roles('vendor') @Post('my/businesses/:id/terms/accept')
  async accept(@Param('id', ParseUUIDPipe) id: string, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    const a = parse(Accept, body);
    return this.db.tx(async (c) => {
      const s = await this.db.one(
        `SELECT id FROM stores s WHERE id = $1 AND (owner_user_id = $2
           OR EXISTS (SELECT 1 FROM store_staff st WHERE st.store_id = s.id AND st.user_id = $2 AND st.role = 'owner' AND st.is_active)) FOR UPDATE`,
        [id, u.sub], c);
      if (!s) throw new ForbiddenException(tt('Only the business owner can accept the terms.', 'شرائط صرف کاروبار کا مالک منظور کر سکتا ہے۔'));
      const cur = await currentTerms(this.db, c);
      if (!cur || a.version !== cur.version) {
        throw new ConflictException({ code: 'TERMS_CHANGED', message: tt('The terms have just changed. Read them again.', 'شرائط ابھی بدلی ہیں۔ دوبارہ پڑھیں۔') });
      }
      await this.db.query(`UPDATE stores SET terms_version = $2, terms_accepted_at = NOW(), terms_accepted_by = $3 WHERE id = $1`, [id, cur.version, u.sub], c);
      await this.db.query(
        `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, after) VALUES ($1, 'business.terms_accept', 'store', $2, $3)`,
        [u.sub, id, { version: cur.version, at: 'panel' }], c);
      return { ok: true, version: cur.version };
    });
  }

  @Perm('people.view') @Get('admin/terms')
  async history() {
    const r = await this.db.query(
      `SELECT t.version, t.title, t.body_ur, t.body_en, t.note, t.created_at, u.full_name AS created_by_name,
              (SELECT count(*)::int FROM stores s WHERE s.terms_version = t.version) AS accepted
       FROM business_terms t LEFT JOIN users u ON u.id = t.created_by ORDER BY t.version DESC LIMIT 50`);
    const totals = await this.db.one(
      `SELECT count(*)::int AS businesses,
              count(*) FILTER (WHERE terms_version = (SELECT max(version) FROM business_terms))::int AS on_current
       FROM stores`);
    return { versions: r.rows, ...totals };
  }

  /** A new version is never an edit: old acceptances stay as they were, and every business is asked again. */
  @Perm('settings.manage') @Post('admin/terms')
  async publish(@Body() body: unknown, @CurrentUser() u: AuthUser) {
    const t = parse(NewTerms, body);
    return this.db.tx(async (c) => {
      await this.db.query(`LOCK TABLE business_terms IN EXCLUSIVE MODE`, [], c);
      const row = await this.db.one(
        `INSERT INTO business_terms (version, title, body_ur, body_en, note, created_by)
         VALUES ((SELECT COALESCE(max(version), 0) + 1 FROM business_terms), $1, $2, $3, $4, $5)
         RETURNING version, title, created_at`, [t.title, t.bodyUr, t.bodyEn, t.note ?? null, u.sub], c);
      await this.db.query(
        `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, after) VALUES ($1, 'terms.publish', 'business_terms', $2, $3)`,
        [u.sub, String(row!.version), { title: t.title, note: t.note ?? null }], c);
      return row;
    });
  }
}
