import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnApplicationBootstrap, UnauthorizedException } from '@nestjs/common';
import * as argon2 from 'argon2';
import { randomInt } from 'crypto';
import { securityEvent } from '../../common/security/security-log';
import { env, isTestPhone } from '../../config/env';
import { DatabaseService } from '../../database/database.service';
import { AuthService, normalisePkPhone } from './auth.service';
import { t as tt } from '../../common/i18n';

const ARGON = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const; // OWASP minimum

/** Same answer for an unknown number, no password yet and a wrong password, so numbers can't be probed. */
export const APP_LOGIN_FAIL = tt('Mobile number or password is wrong. Forgot your password? Get a new one from the SAB KUCH office.', 'موبائل نمبر یا پاس ورڈ غلط ہے۔ پاس ورڈ بھول گئے؟ SAB KUCH دفتر سے نیا پاس ورڈ لیں۔');

/** Easy to read out on the phone: no 0/O, 1/l/I. */
const PW_CHARS = 'abcdefghjkmnpqrstuvwxyz23456789';

/**
 * Mobile number + password login for the customer app, rider app and pharmacy panel (APP_LOGIN = password | both).
 * The office sets or resets each password in the admin panel (Registration desk) and tells the person.
 * Wrong passwords count: after APP_LOCK_AFTER in a row the login pauses 15 minutes, doubling (max 24 h).
 * The SMS-code login (AuthService) stays for later; the admin panel keeps its own staff login.
 */
@Injectable()
export class AppPasswordService implements OnApplicationBootstrap {
  private log = new Logger(AppPasswordService.name);
  private dummyHash: Promise<string> = argon2.hash('not-a-real-password-' + Date.now(), ARGON);

  constructor(private db: DatabaseService, private auth: AuthService) {}

  /** Test server: every test-number account without a password gets TEST_APP_PASSWORD. */
  async onApplicationBootstrap() {
    if (!env.TEST_APP_PASSWORD) return;
    try {
      const r = await this.db.query<{ id: string; phone: string }>(
        `SELECT u.id, u.phone FROM users u LEFT JOIN app_credentials c ON c.user_id = u.id
         WHERE c.user_id IS NULL AND u.role::text IN ('customer','vendor','rider')`);
      const ids = r.rows.filter((u) => isTestPhone(u.phone)).map((u) => u.id);
      if (!ids.length) return;
      const hash = await argon2.hash(env.TEST_APP_PASSWORD, ARGON);
      await this.db.query(
        `INSERT INTO app_credentials (user_id, password_hash) SELECT unnest($1::uuid[]), $2 ON CONFLICT (user_id) DO NOTHING`,
        [ids, hash]);
      this.log.warn(`[TEST SERVER] ${ids.length} test account(s) got the test password (TEST_APP_PASSWORD).`);
    } catch (e) {
      this.log.error(`Test passwords not set: ${(e as Error).message}`);
    }
  }

  /** POST /auth/password/login */
  async login(rawPhone: string, password: string, deviceId?: string, ip?: string) {
    if (env.APP_LOGIN === 'otp') throw new BadRequestException(tt('Password login is switched off for now. Log in with an SMS code.', 'پاس ورڈ سے لاگ ان ابھی بند ہے۔ SMS کوڈ سے لاگ ان کریں۔'));
    let phone: string | null = null;
    try { phone = normalisePkPhone(rawPhone); } catch { /* same answer as a wrong password */ }
    const u = phone ? await this.db.one<{ id: string; is_active: boolean; role: string; password_hash: string | null }>(
      `SELECT u.id, u.is_active, u.role::text AS role, c.password_hash
       FROM users u LEFT JOIN app_credentials c ON c.user_id = u.id WHERE u.phone = $1`, [phone]) : null;
    if (!u?.password_hash) {
      await argon2.verify(await this.dummyHash, password).catch(() => false); // same time as a real check
      securityEvent('app.login_unknown', ip);
      throw new UnauthorizedException(APP_LOGIN_FAIL);
    }
    await this.reserveTry(u.id, ip);
    if (!(await argon2.verify(u.password_hash, password).catch(() => false))) throw new UnauthorizedException(APP_LOGIN_FAIL);
    if (!u.is_active) throw new UnauthorizedException(tt('This account is closed. Contact support.', 'یہ اکاؤنٹ بند ہے۔ سپورٹ سے رابطہ کریں۔'));
    await this.db.query(`UPDATE app_credentials SET failed_count = 0, locked_until = NULL, updated_at = NOW() WHERE user_id = $1`, [u.id]);
    await this.db.query(`UPDATE users SET last_login_at = NOW() WHERE id = $1`, [u.id]);
    return this.auth.issueTokens(u.id, deviceId);
  }

  /**
   * POST /auth/signup : a person makes their own account (customer app / web app, partner panel, rider app).
   * Number + name + password. When the server sends SMS codes (APP_LOGIN otp | both) the code is needed too,
   * so nobody can take another person's number. With password login only (no SMS yet) a number that already
   * has an account is refused: that person logs in, or gets a new password from the office.
   * Afterwards the app shows the full form (customer details, or the pharmacy / shop / rider application).
   */
  async signup(b: { phone: string; password: string; fullName: string; code?: string; source?: string; deviceId?: string }, ip?: string) {
    if (!env.SELF_SIGNUP) throw new ForbiddenException(tt('Self sign-up is switched off for now. Contact the SAB KUCH office.', 'خود اکاؤنٹ بنانا ابھی بند ہے۔ SAB KUCH دفتر سے رابطہ کریں۔'));
    const phone = normalisePkPhone(b.phone);
    const name = b.fullName.trim().replace(/\s+/g, ' ');
    if (name.length < 3) throw new BadRequestException({ message: tt('Enter your full name', 'اپنا پورا نام لکھیں'), field: 'fullName' });
    this.check(b.password, phone);
    let verified = false;
    if (env.APP_LOGIN !== 'password') {
      if (!b.code) throw new BadRequestException({ message: tt('Enter the 6-digit code sent to your mobile', 'موبائل پر آیا ہوا 6 ہندسوں کا کوڈ لکھیں'), field: 'code', needsCode: true });
      await this.auth.consumeOtp(phone, b.code, ip);
      verified = true;
    }
    const source = ['app', 'web', 'partner', 'rider'].includes(b.source ?? '') ? b.source! : 'app';
    const hash = await argon2.hash(b.password, ARGON);
    const userId = await this.db.tx(async (c) => {
      const existing = await this.db.one<{ id: string; is_active: boolean; has_pw: boolean }>(
        `SELECT u.id, u.is_active, (c.user_id IS NOT NULL) AS has_pw FROM users u LEFT JOIN app_credentials c ON c.user_id = u.id
         WHERE u.phone = $1 FOR UPDATE OF u`, [phone], c);
      if (existing && (existing.has_pw || !verified)) {
        throw new ConflictException({ code: 'SIGNUP_EXISTS',
          message: tt('An account for this number already exists. Use "Login". No password or forgot it? Get a new password from the SAB KUCH office.', 'اس نمبر کا اکاؤنٹ پہلے سے بنا ہوا ہے۔ "لاگ ان" سے اندر آئیں۔ پاس ورڈ نہیں یا بھول گئے؟ SAB KUCH دفتر سے نیا پاس ورڈ لیں۔') });
      }
      if (existing && !existing.is_active) throw new UnauthorizedException(tt('This account is closed. Contact support.', 'یہ اکاؤنٹ بند ہے۔ سپورٹ سے رابطہ کریں۔'));
      const u = existing
        ? await this.db.one<{ id: string }>(
            `UPDATE users SET is_phone_verified = TRUE, full_name = COALESCE(full_name, $2), last_login_at = NOW() WHERE id = $1 RETURNING id`,
            [existing.id, name], c)
        : await this.db.one<{ id: string }>(
            `INSERT INTO users (phone, full_name, is_phone_verified, city_id, signup_source, signup_ip, last_login_at)
             VALUES ($1, $2, $3, (SELECT id FROM cities WHERE slug = 'multan'), $4, $5::inet, NOW()) RETURNING id`,
            [phone, name, verified, source, ip ?? null], c);
      await this.db.query(
        `INSERT INTO app_credentials (user_id, password_hash, set_by_user_id) VALUES ($1, $2, $1)
         ON CONFLICT (user_id) DO NOTHING`, [u!.id, hash], c);
      await this.db.query(
        `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, after, ip) VALUES ($1, 'user.signup', 'user', $2, $3, $4::inet)`,
        [u!.id, u!.id, { source, phoneChecked: verified }, ip ?? null], c);
      return u!.id;
    });
    this.log.log(`New account by self sign-up (${source}), user ${userId.slice(0, 8)}`);
    return this.auth.issueTokens(userId, b.deviceId);
  }

  /**
   * Office sets a new password for one person (admin panel). Empty = make one. All their sessions end, so a
   * lost phone stops working at once. Returns the password once, to tell the person; it is never shown again.
   */
  async setByOffice(userId: string, actorId: string, wanted?: string) {
    const u = await this.db.one<{ phone: string; role: string }>(`SELECT phone, role::text AS role FROM users WHERE id = $1`, [userId]);
    if (!u) throw new NotFoundException();
    if (!['customer', 'vendor', 'rider'].includes(u.role)) {
      throw new BadRequestException(tt('Change staff passwords from the Staff tab (password + authenticator).', 'اسٹاف کا پاس ورڈ اسٹاف ٹیب سے بدلیں (پاس ورڈ + authenticator)۔'));
    }
    const password = wanted?.trim() || this.generate();
    this.check(password, u.phone);
    const hash = await argon2.hash(password, ARGON);
    await this.db.tx(async (c) => {
      await this.db.query(
        `INSERT INTO app_credentials (user_id, password_hash, set_by_user_id) VALUES ($1, $2, $3)
         ON CONFLICT (user_id) DO UPDATE SET password_hash = EXCLUDED.password_hash, set_by_user_id = EXCLUDED.set_by_user_id,
           failed_count = 0, locked_until = NULL, password_set_at = NOW(), updated_at = NOW()`, [userId, hash, actorId], c);
      await this.db.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL AND kind = 'app'`, [userId], c);
      await this.db.query(
        `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, after) VALUES ($1, 'user.password_set', 'user', $2, $3)`,
        [actorId, userId, { generated: !wanted?.trim() }], c);
    });
    return { password };
  }

  /** Has this person a password yet, and when was it set (admin panel). */
  async status(userId: string) {
    const r = await this.db.one<{ password_set_at: Date; locked_until: Date | null }>(
      `SELECT password_set_at, locked_until FROM app_credentials WHERE user_id = $1`, [userId]);
    return { hasPassword: !!r, setAt: r?.password_set_at ?? null, lockedUntil: r?.locked_until && new Date(r.locked_until) > new Date() ? r.locked_until : null };
  }

  /** 6-40 characters, not one repeated character, not the mobile number. */
  private check(p: string, phone: string) {
    const digits = phone.replace(/\D/g, '').slice(-10);
    if (p.length < 6 || p.length > 40 || new Set(p).size < 3 || p.includes(digits)) {
      throw new BadRequestException(tt('The password must have at least 6 letters/digits and must not be the mobile number. Leave it empty and the system will make one.', 'پاس ورڈ کم از کم 6 حروف/ہندسوں کا ہو، موبائل نمبر نہ ہو۔ خالی چھوڑیں تو سسٹم خود بنا دے گا۔'));
    }
  }

  /** 8 easy characters, e.g. "kx7m2pqa". */
  private generate() {
    return Array.from({ length: 8 }, () => PW_CHARS[randomInt(PW_CHARS.length)]).join('');
  }

  /** Count this try before checking it, so parallel guesses can't slip through; refuse while paused. */
  private async reserveTry(userId: string, ip?: string) {
    const r = await this.db.one<{ failed_count: number }>(
      `UPDATE app_credentials SET failed_count = failed_count + 1, updated_at = NOW(),
         locked_until = CASE WHEN failed_count + 1 >= $2
           THEN NOW() + make_interval(mins => LEAST(15 * power(2, failed_count + 1 - $2), 1440)::int) ELSE locked_until END
       WHERE user_id = $1 AND (locked_until IS NULL OR locked_until <= NOW())
       RETURNING failed_count`, [userId, env.APP_LOCK_AFTER]);
    if (!r) {
      securityEvent('app.locked_try', ip, `user ${userId.slice(0, 8)}`);
      throw new UnauthorizedException(tt('Too many wrong passwords. Login is paused for a while; try later or get a new password from the office.', 'بہت غلط پاس ورڈ۔ لاگ ان کچھ دیر کے لیے رکا ہے، بعد میں کوشش کریں یا دفتر سے نیا پاس ورڈ لیں۔'));
    }
    if (r.failed_count >= env.APP_LOCK_AFTER) securityEvent('app.locked', ip, `user ${userId.slice(0, 8)} after ${r.failed_count} tries`);
  }
}
