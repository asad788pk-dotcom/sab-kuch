import { BadRequestException, HttpException, HttpStatus, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes, randomInt } from 'crypto';
import { env } from '../../config/env';
import { DatabaseService } from '../../database/database.service';
import type { AuthUser } from '../../common/auth/auth.types';

const hash = (s: string) => createHash('sha256').update(s + env.OTP_PEPPER).digest('hex');

/** Normalise Pakistani numbers: 03001234567 / 923001234567 / +923001234567 -> +923001234567 */
export function normalisePkPhone(input: string): string {
  const d = input.replace(/\D/g, '');
  if (/^03\d{9}$/.test(d)) return '+92' + d.slice(1);
  if (/^923\d{9}$/.test(d)) return '+' + d;
  throw new BadRequestException('Invalid Pakistani mobile number');
}

@Injectable()
export class AuthService {
  private log = new Logger(AuthService.name);
  constructor(private db: DatabaseService, private jwt: JwtService) {}

  /** POST /auth/otp/request : 6-digit login OTP by SMS, 3 per 10 minutes per phone. */
  async requestOtp(rawPhone: string) {
    const phone = normalisePkPhone(rawPhone);
    const recent = await this.db.one<{ n: number }>(
      `SELECT count(*)::int AS n FROM otp_codes WHERE phone = $1 AND created_at > NOW() - INTERVAL '10 minutes'`, [phone]);
    if ((recent?.n ?? 0) >= 3) throw new HttpException('Too many OTP requests, try later', HttpStatus.TOO_MANY_REQUESTS);

    const code = String(randomInt(0, 1_000_000)).padStart(6, '0');
    await this.db.query(
      `INSERT INTO otp_codes (phone, code_hash, expires_at) VALUES ($1, $2, NOW() + INTERVAL '5 minutes')`,
      [phone, hash(code)]);
    await this.sendSms(phone, `Your SAB KUCH code is ${code}. Valid for 5 minutes.`);
    return { phone, expiresInSec: 300 };
  }

  /** POST /auth/otp/verify : returns access + refresh tokens; creates the user on first login. */
  async verifyOtp(rawPhone: string, code: string, deviceId?: string) {
    const phone = normalisePkPhone(rawPhone);
    const otp = await this.db.one(
      `SELECT * FROM otp_codes WHERE phone = $1 AND consumed_at IS NULL AND expires_at > NOW()
       ORDER BY created_at DESC LIMIT 1`, [phone]);
    if (!otp || otp.attempts >= otp.max_attempts) throw new UnauthorizedException('OTP expired');
    if (otp.code_hash !== hash(code)) {
      await this.db.query(`UPDATE otp_codes SET attempts = attempts + 1 WHERE id = $1`, [otp.id]);
      throw new UnauthorizedException('Wrong OTP');
    }
    await this.db.query(`UPDATE otp_codes SET consumed_at = NOW() WHERE id = $1`, [otp.id]);

    const user = await this.db.one(
      `INSERT INTO users (phone, is_phone_verified, last_login_at) VALUES ($1, TRUE, NOW())
       ON CONFLICT (phone) DO UPDATE SET is_phone_verified = TRUE, last_login_at = NOW()
       RETURNING id, role, city_id, is_active`, [phone]);
    if (!user.is_active) throw new UnauthorizedException('Account disabled');
    return this.issueTokens(user.id, deviceId);
  }

  async issueTokens(userId: string, deviceId?: string) {
    const claims = await this.buildClaims(userId);
    const accessToken = this.jwt.sign(claims, { expiresIn: env.JWT_ACCESS_TTL });
    const refreshToken = randomBytes(32).toString('base64url');
    await this.db.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, device_id, expires_at) VALUES ($1, $2, $3, NOW() + INTERVAL '60 days')`,
      [userId, hash(refreshToken), deviceId ?? null]);
    return { accessToken, refreshToken, user: claims };
  }

  async refresh(refreshToken: string) {
    const row = await this.db.one(
      `UPDATE refresh_tokens SET revoked_at = NOW()
       WHERE token_hash = $1 AND revoked_at IS NULL AND expires_at > NOW() RETURNING user_id, device_id`,
      [hash(refreshToken)]);
    if (!row) throw new UnauthorizedException();
    return this.issueTokens(row.user_id, row.device_id); // rotate
  }

  /** Store/rider membership is baked into the JWT so guards and socket rooms need no DB hit. */
  private async buildClaims(userId: string): Promise<AuthUser> {
    const u = await this.db.one(`SELECT id, role, city_id FROM users WHERE id = $1`, [userId]);
    const staff = await this.db.query(
      `SELECT store_id, role FROM store_staff WHERE user_id = $1 AND is_active
       UNION SELECT id, 'owner' FROM stores WHERE owner_user_id = $1`, [userId]);
    const rider = await this.db.one(`SELECT id FROM riders WHERE user_id = $1`, [userId]);
    return {
      sub: u.id,
      role: u.role,
      cityId: u.city_id ?? undefined,
      storeIds: staff.rows.map((r) => r.store_id),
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
