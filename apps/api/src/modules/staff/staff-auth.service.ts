import { BadRequestException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import { createHmac, randomInt } from 'crypto';
import * as QRCode from 'qrcode';
import { ROLE_PERMS, isStaffRole, type StaffRole } from '../../common/auth/permissions';
import { securityEvent } from '../../common/security/security-log';
import { env } from '../../config/env';
import { DatabaseService } from '../../database/database.service';
import { AuthService, normalisePkPhone } from '../auth/auth.service';
import { SecretBox, newTotpSecret, otpauthUrl, verifyTotp } from './totp';
import { t as tt } from '../../common/i18n';

/** Same answer for every failure, so nobody can find out which numbers are staff or which part was wrong. */
export const GENERIC_FAIL =
  tt('Mobile number, password or code is wrong. After many wrong tries login pauses for a while.', 'موبائل نمبر، پاس ورڈ یا کوڈ غلط ہے۔ بہت غلط کوششوں پر لاگ ان کچھ دیر کے لیے رک جاتا ہے۔');

const ARGON = { type: argon2.argon2id, memoryCost: 19_456, timeCost: 2, parallelism: 1 } as const; // OWASP minimum
const COMMON = ['password', '12345678', '123456789', '1234567890', 'qwerty', 'pakistan', 'sabkuch', 'admin', 'letmein', '11111111'];

interface Ticket { sub: string; stage: 'totp' | 'enroll' | 'change'; typ: 'staff-ticket' }

/**
 * Admin-panel login for staff (super_admin, admin, ops, support):
 *   1. mobile + password (argon2id)          -> short ticket
 *   2. 6-digit code from an authenticator app -> staff session (amr = 'mfa')
 * First time: SMS code + new password, then the authenticator QR is scanned. The SMS code alone never
 * opens the panel. Wrong passwords and codes both count: after STAFF_LOCK_AFTER in a row the login pauses
 * 15 minutes, doubling each time (max 24 h).
 */
@Injectable()
export class StaffAuthService {
  private box = new SecretBox(env.TOTP_ENC_KEY || env.JWT_SECRET);
  private ticketSecret = createHmac('sha256', env.JWT_SECRET).update('staff-ticket').digest('base64url');
  private dummyHash: Promise<string> = argon2.hash('not-a-real-password-' + Date.now(), ARGON);

  constructor(private db: DatabaseService, private jwt: JwtService, private auth: AuthService) {}

  // ------------------------------------------------------------------ step 1
  async login(rawPhone: string, password: string, ip?: string) {
    const phone = this.phoneOrNull(rawPhone);
    const u = phone ? await this.staffUser(phone) : null;
    if (!u?.password_hash) {
      await argon2.verify(await this.dummyHash, password).catch(() => false); // same time as a real check
      securityEvent('staff.login_unknown', ip);
      throw new UnauthorizedException(GENERIC_FAIL);
    }
    await this.reserveTry(u.id, ip);
    if (!(await argon2.verify(u.password_hash, password).catch(() => false))) {
      await this.audit(u.id, 'staff.login_failed', ip, { step: 'password' });
      throw new UnauthorizedException(GENERIC_FAIL);
    }
    // A one-time password from the owner must be replaced by the person's own before anything else.
    if (u.must_change) return { step: 'change' as const, ticket: this.ticket(u.id, 'change') };
    if (u.totp_enabled) return { step: 'totp' as const, ticket: this.ticket(u.id, 'totp') };
    return this.enrollAnswer(u.id, u.phone);
  }

  /** Step 1b: replace the one-time password, then carry on to the authenticator. */
  async newPassword(ticket: string, newPassword: string, ip?: string) {
    const t = this.readTicket(ticket);
    if (t.stage !== 'change') throw new UnauthorizedException(GENERIC_FAIL);
    const u = await this.db.one<{ phone: string; must_change: boolean; totp_enabled: boolean }>(
      `SELECT u.phone, c.must_change, c.totp_enabled FROM staff_credentials c JOIN users u ON u.id = c.user_id
       WHERE c.user_id = $1 AND u.is_active`, [t.sub]);
    if (!u?.must_change) throw new UnauthorizedException(GENERIC_FAIL);
    this.checkPassword(newPassword, u.phone);
    const done = await this.db.one(
      `UPDATE staff_credentials SET password_hash = $2, password_set_at = NOW(), must_change = FALSE, updated_at = NOW()
       WHERE user_id = $1 AND must_change RETURNING user_id`, [t.sub, await argon2.hash(newPassword, ARGON)]);
    if (!done) throw new UnauthorizedException(GENERIC_FAIL);
    await this.audit(t.sub, 'staff.password_set', ip, { from: 'one_time' });
    if (u.totp_enabled) return { step: 'totp' as const, ticket: this.ticket(t.sub, 'totp') };
    return this.enrollAnswer(t.sub, u.phone);
  }

  /**
   * Owner gives a new staff member (or one who forgot) a one-time password, shown once on the owner's screen.
   * The authenticator is cleared too; at first login the person sets their own password and scans a new QR.
   */
  async oneTimePassword(userId: string) {
    const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
    const pick = (n: number) => Array.from({ length: n }, () => ABC[randomInt(ABC.length)]).join('');
    const pw = `${pick(4)}-${pick(4)}-${pick(4)}`;
    await this.db.query(
      `INSERT INTO staff_credentials (user_id, password_hash, password_set_at, must_change) VALUES ($1, $2, NOW(), TRUE)
       ON CONFLICT (user_id) DO UPDATE SET password_hash = EXCLUDED.password_hash, password_set_at = NOW(), must_change = TRUE,
         totp_secret_enc = NULL, totp_enabled = FALSE, last_totp_step = NULL, failed_count = 0, locked_until = NULL, updated_at = NOW()`,
      [userId, await argon2.hash(pw, ARGON)]);
    return pw;
  }

  // ------------------------------------------------------------------ step 2
  async totp(ticket: string, code: string, ip?: string) {
    const t = this.readTicket(ticket);
    if (t.stage === 'change') throw new UnauthorizedException(GENERIC_FAIL);
    const c = await this.db.one<{ totp_secret_enc: string | null; totp_enabled: boolean; must_change: boolean }>(
      `SELECT c.totp_secret_enc, c.totp_enabled, c.must_change FROM staff_credentials c JOIN users u ON u.id = c.user_id
       WHERE c.user_id = $1 AND u.is_active AND u.role::text IN ('super_admin','admin','ops','support','accounts','logistics','marketing')`, [t.sub]);
    if (!c?.totp_secret_enc || c.must_change || (t.stage === 'totp') !== c.totp_enabled) throw new UnauthorizedException(GENERIC_FAIL);
    await this.reserveTry(t.sub, ip);
    const step = verifyTotp(this.box.open(c.totp_secret_enc), String(code ?? ''));
    // A code works once: a code seen over someone's shoulder can't be used again.
    const fresh = step !== null && await this.db.one(
      `UPDATE staff_credentials SET last_totp_step = $2 WHERE user_id = $1 AND (last_totp_step IS NULL OR last_totp_step < $2) RETURNING 1`,
      [t.sub, step]);
    if (!fresh) {
      await this.audit(t.sub, 'staff.login_failed', ip, { step: 'authenticator' });
      throw new UnauthorizedException(GENERIC_FAIL);
    }
    await this.db.query(
      `UPDATE staff_credentials SET failed_count = 0, locked_until = NULL, totp_enabled = TRUE,
         last_login_at = NOW(), last_login_ip = $2::inet, updated_at = NOW() WHERE user_id = $1`, [t.sub, ip ?? null]);
    await this.db.query(`UPDATE users SET last_login_at = NOW() WHERE id = $1`, [t.sub]);
    await this.audit(t.sub, t.stage === 'enroll' ? 'staff.2fa_enrolled' : 'staff.login', ip, {});
    const tokens = await this.auth.issueTokens(t.sub, undefined, 'staff');
    return { ...tokens, ...(await this.me(t.sub)) };
  }

  // ------------------------------------------------------------------ first-time setup
  /** Sends an SMS code only to a staff number that has no password yet. Same answer for every number. */
  async setupCode(rawPhone: string, ip?: string) {
    this.smsSetupAllowed();
    const phone = this.phoneOrNull(rawPhone);
    const u = phone ? await this.staffUser(phone) : null;
    if (u && !u.password_hash) await this.auth.requestOtp(phone!, ip, { allowTestCode: false });
    else securityEvent('staff.setup_code_refused', ip);
    return { ok: true, message: tt('If this number is staff and setup is pending, an SMS code has been sent.', 'اگر یہ نمبر اسٹاف کا ہے اور سیٹ اپ باقی ہے تو SMS کوڈ بھیج دیا گیا۔') };
  }

  async setup(rawPhone: string, code: string, password: string, ip?: string) {
    this.smsSetupAllowed();
    const phone = this.phoneOrNull(rawPhone);
    if (!phone) throw new UnauthorizedException(GENERIC_FAIL);
    const pre = await this.staffUser(phone);
    if (!pre || pre.password_hash) throw new UnauthorizedException(GENERIC_FAIL); // checked before the code is used
    this.checkPassword(password, phone);
    await this.auth.consumeOtp(phone, code, ip, { allowTestCode: false }).catch(() => { throw new UnauthorizedException(GENERIC_FAIL); });
    const hash = await argon2.hash(password, ARGON);
    // Only one setup can win, even if two run at once.
    const set = await this.db.one(
      `INSERT INTO staff_credentials (user_id, password_hash, password_set_at) VALUES ($1, $2, NOW())
       ON CONFLICT (user_id) DO UPDATE SET password_hash = EXCLUDED.password_hash, password_set_at = NOW(),
         totp_secret_enc = NULL, totp_enabled = FALSE, last_totp_step = NULL, failed_count = 0, locked_until = NULL, updated_at = NOW()
         WHERE staff_credentials.password_hash IS NULL
       RETURNING user_id`, [pre.id, hash]);
    if (!set) throw new UnauthorizedException(GENERIC_FAIL);
    await this.audit(pre.id, 'staff.password_set', ip, {});
    return this.enrollAnswer(pre.id, pre.phone);
  }

  /** Signed-in staff changes their own password (old password needed). */
  async changePassword(userId: string, oldPassword: string, newPassword: string, ip?: string) {
    const u = await this.db.one(`SELECT c.password_hash, u.phone FROM staff_credentials c JOIN users u ON u.id = c.user_id WHERE c.user_id = $1`, [userId]);
    if (!u?.password_hash) throw new UnauthorizedException(GENERIC_FAIL);
    await this.reserveTry(userId, ip);
    if (!(await argon2.verify(u.password_hash, oldPassword).catch(() => false))) throw new UnauthorizedException(tt('The old password is wrong.', 'پرانا پاس ورڈ غلط ہے۔'));
    this.checkPassword(newPassword, u.phone);
    await this.db.query(
      `UPDATE staff_credentials SET password_hash = $2, password_set_at = NOW(), failed_count = 0, locked_until = NULL, updated_at = NOW()
       WHERE user_id = $1`, [userId, await argon2.hash(newPassword, ARGON)]);
    // Every other session of this person ends.
    await this.db.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND kind = 'staff' AND revoked_at IS NULL`, [userId]);
    await this.audit(userId, 'staff.password_changed', ip, {});
    return { ok: true };
  }

  async me(userId: string) {
    const u = await this.db.one(`SELECT id, phone, full_name, role, city_id FROM users WHERE id = $1`, [userId]);
    if (!u || !isStaffRole(u.role)) throw new UnauthorizedException();
    return { role: u.role as StaffRole, perms: [...ROLE_PERMS[u.role as StaffRole]], phone: u.phone, name: u.full_name, cityId: u.city_id ?? 1 };
  }

  // ------------------------------------------------------------------ helpers
  /** See STAFF_SMS_SETUP: off, the only way to a first password is the owner's one-time password. */
  private smsSetupAllowed() {
    const on = env.STAFF_SMS_SETUP === 'true' || (env.STAFF_SMS_SETUP === 'auto' && env.DEV_OTP_INBOX);
    if (!on) {
      throw new ForbiddenException(tt('Ask the owner for a one-time password, then log in with your number and that password.',
        'مالک سے ایک دفعہ کا پاس ورڈ لیں، پھر اپنے نمبر اور اسی پاس ورڈ سے لاگ ان کریں۔'));
    }
  }

  private async enrollAnswer(userId: string, phone: string) {
    // Keep the same secret until it is confirmed, so a reload doesn't break a half-done scan.
    const row = await this.db.one(`SELECT totp_secret_enc FROM staff_credentials WHERE user_id = $1`, [userId]);
    let secret = row?.totp_secret_enc ? this.box.open(row.totp_secret_enc) : null;
    if (!secret) {
      secret = newTotpSecret();
      await this.db.query(`UPDATE staff_credentials SET totp_secret_enc = $2, totp_enabled = FALSE, updated_at = NOW() WHERE user_id = $1`,
        [userId, this.box.seal(secret)]);
    }
    const url = otpauthUrl(secret, phone);
    return {
      step: 'enroll' as const, ticket: this.ticket(userId, 'enroll'),
      otpauthUrl: url, secret, qr: await QRCode.toDataURL(url, { margin: 1, width: 220 }),
    };
  }

  /**
   * Count this try before checking it (one statement, so parallel guesses can't slip through) and
   * refuse while paused. Success resets the count.
   */
  private async reserveTry(userId: string, ip?: string) {
    const r = await this.db.one<{ failed_count: number; locked_until: Date | null }>(
      `UPDATE staff_credentials SET failed_count = failed_count + 1, updated_at = NOW(),
         locked_until = CASE WHEN failed_count + 1 >= $2
           THEN NOW() + make_interval(mins => LEAST(15 * power(2, failed_count + 1 - $2), 1440)::int) ELSE locked_until END
       WHERE user_id = $1 AND (locked_until IS NULL OR locked_until <= NOW())
       RETURNING failed_count, locked_until`, [userId, env.STAFF_LOCK_AFTER]);
    if (!r) {
      securityEvent('staff.locked_try', ip, `user ${userId.slice(0, 8)}`);
      throw new UnauthorizedException(GENERIC_FAIL);
    }
    if (r.failed_count >= env.STAFF_LOCK_AFTER) {
      securityEvent('staff.locked', ip, `user ${userId.slice(0, 8)} after ${r.failed_count} tries`);
      await this.audit(userId, 'staff.locked', ip, { failed: r.failed_count, until: r.locked_until });
    }
  }

  private async staffUser(phone: string) {
    return this.db.one<{ id: string; phone: string; role: string; password_hash: string | null; totp_enabled: boolean | null; must_change: boolean | null }>(
      `SELECT u.id, u.phone, u.role, c.password_hash, c.totp_enabled, c.must_change
       FROM users u LEFT JOIN staff_credentials c ON c.user_id = u.id
       WHERE u.phone = $1 AND u.is_active AND u.role::text IN ('super_admin','admin','ops','support','accounts','logistics','marketing')`, [phone]);
  }

  private phoneOrNull(raw: string) {
    try { return normalisePkPhone(String(raw ?? '')); } catch { return null; }
  }

  private ticket(sub: string, stage: Ticket['stage']) {
    return this.jwt.sign({ sub, stage, typ: 'staff-ticket' } satisfies Ticket, { secret: this.ticketSecret, expiresIn: '5m' });
  }

  private readTicket(t: string): Ticket {
    try {
      const v = this.jwt.verify<Ticket>(String(t ?? ''), { secret: this.ticketSecret, algorithms: ['HS256'] });
      if (v.typ !== 'staff-ticket') throw new Error('typ');
      return v;
    } catch {
      throw new UnauthorizedException(tt('Login time ran out. Enter the password again.', 'لاگ ان کا وقت ختم۔ دوبارہ پاس ورڈ لکھیں۔'));
    }
  }

  /** 10+ characters, not a common or same-character password, not the phone number. Says which rule failed. */
  checkPassword(p: string, phone: string) {
    const digits = phone.replace(/\D/g, '').slice(-10);
    let message = '';
    if (typeof p !== 'string' || p.length < 10) message = tt('The password must have at least 10 characters.', 'پاس ورڈ کم از کم 10 حروف کا ہو۔');
    else if (p.length > 128) message = tt('The password must be shorter than 128 characters.', 'پاس ورڈ 128 حروف سے چھوٹا ہو۔');
    else if (new Set(p).size < 5) message = tt('The password needs at least 5 different letters or digits (aaaa1111 will not work).', 'پاس ورڈ میں کم از کم 5 الگ الگ حروف یا ہندسے ہوں (جیسے aaaa1111 نہیں چلے گا)۔');
    else if (COMMON.some((c) => p.toLowerCase().includes(c))) {
      message = tt(`The password must not contain these common words or numbers: ${COMMON.join(', ')}.`, `پاس ورڈ میں یہ عام لفظ یا ہندسے نہ ہوں: ${COMMON.join(', ')}۔`);
    } else if (p.replace(/\D/g, '').includes(digits)) message = tt('The password must not contain your mobile number.', 'پاس ورڈ میں اپنا موبائل نمبر نہ ہو۔');
    if (message) throw new BadRequestException({ message, field: 'password' });
  }

  private audit(userId: string, action: string, ip: string | undefined, after: object) {
    return this.db.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, after, ip) VALUES ($1::uuid, $2, 'staff', $1::text, $3, $4::inet)`,
      [userId, action, after, ip ?? null]);
  }
}
