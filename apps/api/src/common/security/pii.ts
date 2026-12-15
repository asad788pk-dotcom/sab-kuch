import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'crypto';
import { env } from '../../config/env';
import type { AuthUser } from '../auth/auth.types';
import { CNIC_FULL_ROLES, MASKED_ROLES } from '../auth/permissions';

/**
 * Locks sensitive numbers (bank / wallet account numbers) before they go into the database, with AES-256-GCM.
 * A copy of the database alone shows only "v1.…" text. Key: PII_ENC_KEY (or, if empty, derived from JWT_SECRET).
 */
class PiiBox {
  private key?: Buffer;
  private k(): Buffer {
    return (this.key ??= Buffer.from(hkdfSync('sha256', env.PII_ENC_KEY || env.JWT_SECRET, 'sab-kuch', 'pii-box', 32)));
  }
  seal(plain: string): string {
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', this.k(), iv);
    const enc = Buffer.concat([c.update(plain, 'utf8'), c.final()]);
    return ['v1', iv.toString('base64url'), c.getAuthTag().toString('base64url'), enc.toString('base64url')].join('.');
  }
  open(sealed: string): string {
    const [v, iv, tag, enc] = sealed.split('.');
    if (v !== 'v1') throw new Error('unknown sealed format');
    const d = createDecipheriv('aes-256-gcm', this.k(), Buffer.from(iv, 'base64url'));
    d.setAuthTag(Buffer.from(tag, 'base64url'));
    return Buffer.concat([d.update(Buffer.from(enc, 'base64url')), d.final()]).toString('utf8');
  }
}
export const pii = new PiiBox();

/** 36302-1234567-1 -> 36302-*******-1 (the person's own screens and staff who don't need the whole number). */
export function maskCnic(v: string | null | undefined): string | null {
  if (!v) return null;
  const d = v.replace(/\D/g, '');
  return d.length === 13 ? `${d.slice(0, 5)}-*******-${d.slice(12)}` : '*'.repeat(Math.max(0, v.length - 2)) + v.slice(-2);
}

const SECRET_KEY = /(cnic|account_?number|iban|number_sealed|password)/i;
/** Copy of an object for audit_logs without CNIC, account numbers or passwords (the log says only that they were given). */
export function scrubPii<T>(x: T, depth = 0): T {
  if (depth > 6 || x === null || typeof x !== 'object') return x;
  if (Array.isArray(x)) return x.map((i) => scrubPii(i, depth + 1)) as T;
  if (x instanceof Date) return x;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
    out[k] = SECRET_KEY.test(k) ? (v == null || v === '' ? v : '[diya gaya]') : scrubPii(v, depth + 1);
  }
  return out as T;
}

/**
 * SQL for a staff search box on a phone or CNIC column. Staff who see these numbers half hidden (call center for
 * phones; everyone but owner/admin/ops for CNICs) only find a person by the WHOLE number, so they can't rebuild a
 * hidden number one digit at a time by watching which searches match. `col` and `param` are fixed strings in code.
 */
export function piiSearchSql(u: AuthUser | undefined, kind: 'phone' | 'cnic', col: string, param: string): string {
  const full = kind === 'phone' ? !u || !MASKED_ROLES.includes(u.role) : !!u && CNIC_FULL_ROLES.includes(u.role);
  if (full) return `${col} LIKE '%' || ${param} || '%'`;
  const digits = (x: string) => `regexp_replace(${x}, '[^0-9]', '', 'g')`;
  return kind === 'phone'
    ? `(length(${digits(param)}) >= 10 AND right(${col}, 10) = right(${digits(param)}, 10))`
    : `(length(${digits(param)}) = 13 AND ${digits(col)} = ${digits(param)})`;
}
