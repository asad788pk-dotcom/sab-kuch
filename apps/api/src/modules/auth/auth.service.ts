import { BadRequestException, HttpException, HttpStatus, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'crypto';
import { securityEvent } from '../../common/security/security-log';
import { env, isTestPhone } from '../../config/env';
import { DatabaseService } from '../../database/database.service';
import type { AuthUser, Role } from '../../common/auth/auth.types';
import { isStaffRole } from '../../common/auth/permissions';
import { t as tt } from '../../common/i18n';

/** 429 with a message people can act on: how long to wait, in Roman Urdu. */
function tooMany(waitSec: number) {
  const sec = Math.max(1, waitSec);
  const human = sec < 90 ? `${sec} second` : sec < 5400 ? `${Math.ceil(sec / 60)} minute` : `${Math.ceil(sec / 3600)} ghante`;
  return new HttpException(
    { statusCode: 429, message: tt(`You can ask for a new code after ${human}.`, `نیا کوڈ ${human} بعد مانگ سکتے ہیں۔`), retryAfterSec: sec },
    HttpStatus.TOO_MANY_REQUESTS);
}

const hash = (s: string) => createHash('sha256').update(s + env.OTP_PEPPER).digest('hex');

/** Normalise Pakistani numbers: 03001234567 / 923001234567 / +923001234567 -> +923001234567 */
export function normalisePkPhone(input: string): string {
  const d = input.replace(/\D/g, '');
  if (/^03\d{9}$/.test(d)) return '+92' + d.slice(1);
  if (/^923\d{9}$/.test(d)) return '+' + d;
  throw new BadRequestException(tt('Mobile number is not valid. Write 03xx xxxxxxx.', 'موبائل نمبر درست نہیں۔ 03xx xxxxxxx لکھیں۔'));
}

@Injectable()
export class AuthService {
  private log = new Logger(AuthService.name);
  constructor(private db: DatabaseService, private jwt: JwtService) {}

  /** Codes shown on the local-test inbox page (DEV_OTP_INBOX only). Newest last. */
  readonly devInbox: { phone: string; code: string; at: string }[] = [];

  /**
   * POST /auth/otp/request : 6-digit login code by SMS.
   * Limits (env, live defaults): one code per phone every 60 s; 5 per phone per hour, counted since the
   * last successful login; 15 per phone per day; 100 per network address per hour.
   * A refusal says in plain words how long to wait (retryAfterSec + Retry-After header).
   */
  async requestOtp(rawPhone: string, ip?: string, opts: { allowTestCode?: boolean } = {}) {
    const phone = normalisePkPhone(rawPhone);
    // APP_LOGIN=password: the apps log in with number + password (AppPasswordService). No SMS is sent; the
    // answer only tells the app to ask for the password. Staff first-time setup (allowTestCode: false) still
    // gets a real code.
    if (env.APP_LOGIN === 'password' && opts.allowTestCode !== false) {
      return { phone, method: 'password' as const, expiresInSec: 0, resendAfterSec: 0 };
    }
    // Online test server: test numbers use the fixed TEST_LOGIN_CODE (shared by many testers), so no SMS,
    // no stored code and no per-phone limits. The per-address limits on checking codes still apply.
    // Staff (admin panel) first-time setup passes allowTestCode: false, so it always needs a real code.
    if (opts.allowTestCode !== false && isTestPhone(phone)) return { phone, method: 'otp' as const, expiresInSec: 300, resendAfterSec: 5 };
    const s = await this.db.one<{ last_at: Date | null; hour_n: number; hour_oldest: Date | null; day_n: number; day_oldest: Date | null }>(
      `WITH last_login AS (SELECT max(consumed_at) AS t FROM otp_codes WHERE phone = $1)
       SELECT max(created_at) AS last_at,
              count(*) FILTER (WHERE created_at > GREATEST(NOW() - INTERVAL '1 hour', COALESCE((SELECT t FROM last_login), '-infinity')))::int AS hour_n,
              min(created_at) FILTER (WHERE created_at > GREATEST(NOW() - INTERVAL '1 hour', COALESCE((SELECT t FROM last_login), '-infinity'))) AS hour_oldest,
              count(*)::int AS day_n, min(created_at) AS day_oldest
       FROM otp_codes WHERE phone = $1 AND created_at > NOW() - INTERVAL '24 hours'`, [phone]);
    const now = Date.now();
    const since = (d: Date | null) => (d ? (now - new Date(d).getTime()) / 1000 : Infinity);
    if (s && since(s.last_at) < env.OTP_RESEND_COOLDOWN_SEC) {
      throw tooMany(Math.ceil(env.OTP_RESEND_COOLDOWN_SEC - since(s.last_at)));
    }
    if (s && s.hour_n >= env.OTP_MAX_PER_PHONE_HOUR) throw tooMany(Math.ceil(3600 - since(s.hour_oldest)));
    if (s && s.day_n >= env.OTP_MAX_PER_PHONE_DAY) throw tooMany(Math.ceil(86400 - since(s.day_oldest)));
    if (ip) {
      const byIp = await this.db.one<{ n: number; oldest: Date | null }>(
        `SELECT count(*)::int AS n, min(created_at) AS oldest FROM otp_codes
         WHERE request_ip = $1::inet AND created_at > NOW() - INTERVAL '1 hour'`, [ip]);
      if (byIp && byIp.n >= env.OTP_MAX_PER_IP_HOUR) throw tooMany(Math.ceil(3600 - since(byIp.oldest)));
    }

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.db.query(
      `INSERT INTO otp_codes (phone, code_hash, expires_at, request_ip) VALUES ($1, $2, NOW() + INTERVAL '5 minutes', $3::inet)`,
      [phone, hash(code), ip ?? null]);
    if (env.DEV_OTP_INBOX) {
      this.devInbox.push({ phone, code, at: new Date().toISOString() });
      if (this.devInbox.length > 50) this.devInbox.shift();
    }
    await this.sendSms(phone, `Your SAB KUCH code is ${code}. Valid for 5 minutes.`);
    return { phone, method: 'otp' as const, expiresInSec: 300, resendAfterSec: env.OTP_RESEND_COOLDOWN_SEC };
  }

  /**
   * Check a login code and use it up (one statement counts the try, so parallel guesses can't skip the
   * 5-try limit). Throws on a wrong / old code. Shared by app login and the staff first-time setup.
   */
  async consumeOtp(rawPhone: string, code: string, ip?: string, opts: { allowTestCode?: boolean } = {}): Promise<string> {
    const phone = normalisePkPhone(rawPhone);
    if (opts.allowTestCode !== false && isTestPhone(phone)) {
      const want = Buffer.from(env.TEST_LOGIN_CODE);
      const got = Buffer.from(String(code));
      if (want.length === got.length && timingSafeEqual(want, got)) return phone;
      throw new UnauthorizedException(tt('Wrong code. Check it and enter it again.', 'کوڈ غلط ہے۔ دوبارہ چیک کر کے لکھیں۔'));
    }
    const otp = await this.db.one<{ id: string; code_hash: string; attempts: number; max_attempts: number }>(
      `UPDATE otp_codes SET attempts = attempts + 1
       WHERE id = (SELECT id FROM otp_codes WHERE phone = $1 AND consumed_at IS NULL AND expires_at > NOW()
                   ORDER BY created_at DESC LIMIT 1)
         AND attempts < max_attempts
       RETURNING id, code_hash, attempts, max_attempts`, [phone]);
    if (!otp) {
      securityEvent('otp.locked_or_expired', ip, `phone ${phone.slice(0, 6)}***`);
      throw new UnauthorizedException(tt('The code has expired. Ask for a new code.', 'کوڈ پرانا ہو گیا۔ نیا کوڈ منگوائیں۔'));
    }
    const want = Buffer.from(otp.code_hash);
    const got = Buffer.from(hash(code));
    if (want.length !== got.length || !timingSafeEqual(want, got)) {
      if (otp.attempts >= otp.max_attempts) securityEvent('otp.max_wrong_codes', ip, `phone ${phone.slice(0, 6)}***`);
      throw new UnauthorizedException(tt('Wrong code. Check it and enter it again.', 'کوڈ غلط ہے۔ دوبارہ چیک کر کے لکھیں۔'));
    }
    // Only one request can use a code, even if two arrive together.
    const used = await this.db.one(
      `UPDATE otp_codes SET consumed_at = NOW() WHERE id = $1 AND consumed_at IS NULL RETURNING id`, [otp.id]);
    if (!used) throw new UnauthorizedException(tt('The code has expired. Ask for a new code.', 'کوڈ پرانا ہو گیا۔ نیا کوڈ منگوائیں۔'));
    return phone;
  }

  /** POST /auth/otp/verify : returns access + refresh tokens; creates the user on first login. */
  async verifyOtp(rawPhone: string, code: string, deviceId?: string, ip?: string) {
    if (env.APP_LOGIN === 'password') throw new BadRequestException(tt('SMS code login is switched off for now. Log in with mobile number and password.', 'SMS کوڈ سے لاگ ان ابھی بند ہے۔ موبائل نمبر اور پاس ورڈ سے لاگ ان کریں۔'));
    const phone = await this.consumeOtp(rawPhone, code, ip);
    const user = await this.db.one(
      `INSERT INTO users (phone, is_phone_verified, last_login_at) VALUES ($1, TRUE, NOW())
       ON CONFLICT (phone) DO UPDATE SET is_phone_verified = TRUE, last_login_at = NOW()
       RETURNING id, role, city_id, is_active`, [phone]);
    if (!user.is_active) throw new UnauthorizedException(tt('This account is closed. Contact support.', 'یہ اکاؤنٹ بند ہے۔ سپورٹ سے رابطہ کریں۔'));
    return this.issueTokens(user.id, deviceId);
  }

  /**
   * kind 'app'  : SMS-code login of the apps and the pharmacy panel. 60-day refresh.
   * kind 'staff': admin panel, opened only by password + authenticator code (StaffAuthService).
   *               Short access token, refresh expires after STAFF_IDLE_MIN idle and STAFF_SESSION_MAX_HOURS total.
   */
  async issueTokens(userId: string, deviceId?: string, kind: 'app' | 'staff' = 'app', sessionStartedAt?: Date) {
    const claims = await this.buildClaims(userId, kind);
    const accessToken = this.jwt.sign(claims, { expiresIn: kind === 'staff' ? env.STAFF_ACCESS_TTL : env.JWT_ACCESS_TTL });
    const refreshToken = randomBytes(32).toString('base64url');
    await this.db.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, device_id, expires_at, kind, session_started_at)
       VALUES ($1, $2, $3, CASE WHEN $4 = 'staff' THEN NOW() + make_interval(mins => $5) ELSE NOW() + INTERVAL '60 days' END,
               $4, COALESCE($6, NOW()))`,
      [userId, hash(refreshToken), deviceId ?? null, kind, env.STAFF_IDLE_MIN, sessionStartedAt ?? null]);
    return { accessToken, refreshToken, user: claims };
  }

  async refresh(refreshToken: unknown, ip?: string) {
    if (typeof refreshToken !== 'string' || refreshToken.length < 20 || refreshToken.length > 200) throw new UnauthorizedException();
    const row = await this.db.one<{ user_id: string; device_id: string | null; kind: 'app' | 'staff'; session_started_at: Date }>(
      `UPDATE refresh_tokens SET revoked_at = NOW()
       WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > NOW()
       RETURNING user_id, device_id, kind, session_started_at`,
      [hash(refreshToken)]);
    if (!row) { securityEvent('auth.bad_refresh_token', ip); throw new UnauthorizedException(); }
    const u = await this.db.one(`SELECT is_active, role FROM users WHERE id = $1`, [row.user_id]);
    if (!u?.is_active) throw new UnauthorizedException(tt('This account is closed. Contact support.', 'یہ اکاؤنٹ بند ہے۔ سپورٹ سے رابطہ کریں۔'));
    if (row.kind === 'staff') {
      // Staff sessions end after a fixed time, however busy, and when the account is no longer staff.
      const ageH = (Date.now() - new Date(row.session_started_at).getTime()) / 3_600_000;
      if (ageH > env.STAFF_SESSION_MAX_HOURS || !isStaffRole(u.role)) throw new UnauthorizedException(tt('Session ended. Log in again.', 'سیشن ختم۔ دوبارہ لاگ ان کریں۔'));
    }
    return this.issueTokens(row.user_id, row.device_id ?? undefined, row.kind, row.session_started_at); // rotate
  }

  /** Logout: this refresh token stops working at once. */
  async revoke(refreshToken: unknown) {
    if (typeof refreshToken !== 'string' || refreshToken.length < 20 || refreshToken.length > 200) return { ok: true };
    await this.db.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = $1 AND revoked_at IS NULL`, [hash(refreshToken)]);
    return { ok: true };
  }

  /** Store/rider membership is baked into the JWT so guards and socket rooms need no DB hit. */
  private async buildClaims(userId: string, kind: 'app' | 'staff'): Promise<AuthUser> {
    const u = await this.db.one(`SELECT id, role, city_id FROM users WHERE id = $1`, [userId]);
    if (kind === 'staff') {
      if (!isStaffRole(u.role)) throw new UnauthorizedException();
      return { sub: u.id, role: u.role, cityId: u.city_id ?? 1, amr: 'mfa' };
    }
    const staff = await this.db.query(
      `SELECT store_id, role FROM store_staff WHERE user_id = $1 AND is_active
       UNION SELECT id, 'owner' FROM stores WHERE owner_user_id = $1`, [userId]);
    const rider = await this.db.one(`SELECT id FROM riders WHERE user_id = $1`, [userId]);
    const storeIds = [...new Set(staff.rows.map((r) => r.store_id as string))];
    // The SMS code alone never gives admin power: a staff member logging in to an app (or the owner
    // testing the pharmacy panel) gets the plain role that fits, and the admin panel needs the staff login.
    const role: Role = isStaffRole(u.role) ? (storeIds.length ? 'vendor' : rider ? 'rider' : 'customer') : u.role;
    return {
      sub: u.id,
      role,
      amr: 'otp',
      cityId: u.city_id ?? undefined,
      storeIds,
      pharmacistStoreIds: staff.rows.filter((r) => r.role === 'pharmacist').map((r) => r.store_id),
      riderId: rider?.id,
    };
  }

  private async sendSms(phone: string, text: string) {
    // Plug a local SMS gateway here (e.g. a Pakistani SMS aggregator or WhatsApp Business API).
    if (env.SMS_PROVIDER === 'console') {
      // Pilot mode: the code appears in the server log so the team can read it from the host dashboard.
      this.log.log(`[SMS to ${phone}] ${text}`);
      return;
    }
    this.log.warn(`SMS_PROVIDER=${env.SMS_PROVIDER} is not wired yet; OTP for ${phone.slice(0, 6)}*** was not sent`);
  }
}
