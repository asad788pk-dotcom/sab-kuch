import { BadRequestException, Controller, Get, NotFoundException, Param, ParseIntPipe, Post } from '@nestjs/common';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Perm, Public } from '../../common/auth/decorators';
import { t as tt } from '../../common/i18n';
import { env, isTestPhone } from '../../config/env';
import { DatabaseService } from '../../database/database.service';
import { AppPasswordService } from '../auth/app-password.service';

/** A test server: the home test (code inbox) or a server that gives test accounts the shared test password. */
const testServer = () => env.DEV_OTP_INBOX || !!env.TEST_APP_PASSWORD;
/** The test numbers (TEST_PHONES, 0300000* by default), whether or not the fixed test code is on. */
const testNumber = (phone: string) => isTestPhone(phone, { TEST_LOGIN_CODE: 'x', TEST_PHONES: env.TEST_PHONES });

interface Row {
  phone: string; name: string | null; role: string; store_name: string | null; type_name: string | null; type_slug: string | null;
  kind: string | null; cats: string | null;
}

/**
 * Test servers only. The "Test accounts" page (vendor panel /test/) lists every ready test account, and opens each in its
 * own browser tab, already logged in, so five pharmacies, riders or customers can be tested side by side.
 * Live servers (no code inbox, no test password) answer 404.
 */
@Controller()
export class TestAccountsController {
  constructor(private db: DatabaseService, private passwords: AppPasswordService) {}

  /** GET /v1/test/accounts : customers, riders and businesses on test numbers, with each business's type. */
  @Public() @Get('test/accounts')
  async list() {
    if (!testServer()) throw new NotFoundException();
    const r = await this.db.query<Row>(
      `SELECT DISTINCT ON (u.phone, s.id) u.phone, u.full_name AS name, u.role::text AS role, s.store_name,
              COALESCE(v.name, '') AS type_name, v.slug AS type_slug, v.kind,
              (SELECT string_agg(c.name, ', ' ORDER BY c.display_order) FROM categories c WHERE c.id = ANY (s.category_ids)) AS cats
         FROM users u
         LEFT JOIN stores s ON s.owner_user_id = u.id OR s.id IN (SELECT ss.store_id FROM store_staff ss WHERE ss.user_id = u.id)
         LEFT JOIN verticals v ON v.id = s.vertical_id
        WHERE u.role::text IN ('customer', 'rider', 'vendor') AND u.is_active AND u.phone LIKE '+92%'
        ORDER BY u.phone, s.id`);
    const accounts = r.rows.filter((x) => testNumber(x.phone) && (x.role !== 'vendor' || x.store_name)).map((x) => ({
      phone: x.phone.replace(/^\+92/, '0'), name: x.name, role: x.role, business: x.store_name, type: x.type_name || null,
      typeSlug: x.type_slug, kind: x.kind, categories: x.cats,
    }));
    return { login: env.APP_LOGIN === 'otp' && env.DEV_OTP_INBOX ? 'code' : 'password', accounts };
  }

  /**
   * POST /v1/admin/business-types/:id/test-accounts : five ready test businesses of this type (a type the admin just
   * added), switched on in Multan, with the test password. Test servers with demo data only.
   */
  @Perm('settings.manage') @Post('admin/business-types/:id/test-accounts')
  async makeFive(@Param('id', ParseIntPipe) id: number, @CurrentUser() u: AuthUser) {
    const can = testServer() && (await this.db.one(`SELECT to_regproc('sk_test_five') IS NOT NULL AS ok`))?.ok;
    if (!can) throw new BadRequestException(tt('Test accounts can only be made on a test server.', 'ٹیسٹ اکاؤنٹ صرف ٹیسٹ سرور پر بنتے ہیں۔'));
    const v = await this.db.one<{ slug: string; name: string }>(`SELECT slug, name FROM verticals WHERE id = $1`, [id]);
    if (!v) throw new NotFoundException(tt('Business type not found', 'کاروبار کی قسم نہیں ملی'));
    const g = await this.db.tx(async (c) => {
      const out = await this.db.one<{ g: number }>(`SELECT sk_test_five($1) AS g`, [v.slug], c);
      await this.db.query(
        `UPDATE city_verticals cv SET is_active = TRUE, launched_at = COALESCE(cv.launched_at, NOW())
           FROM cities ci WHERE ci.id = cv.city_id AND ci.slug = 'multan' AND cv.vertical_id = $1`, [id], c);
      await this.db.query(
        `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, before, after)
         VALUES ($1, 'business_type.test_accounts', 'business_type', $2, NULL, $3)`, [u.sub, String(id), { group: out!.g }], c);
      return out!.g;
    });
    await this.passwords.onApplicationBootstrap(); // the new numbers get the test password at once
    const first = `0300000${g}1`;
    const last = `0300000${g}5`;
    return { type: v.name, from: first, to: last,
      message: tt(`5 test accounts for ${v.name}: ${first} to ${last}`, `${v.name} کے 5 ٹیسٹ اکاؤنٹ: ${first} سے ${last}`) };
  }
}
