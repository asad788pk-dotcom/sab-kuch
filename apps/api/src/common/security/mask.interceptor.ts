import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { map } from 'rxjs';
import type { AuthUser } from '../auth/auth.types';
import { CNIC_FULL_ROLES, MASKED_ROLES } from '../auth/permissions';
import { maskCnic } from './pii';

/** +923001234567 -> +92300****567 ; 36302-1234567-1 -> 363**-*******-1 */
export function maskValue(v: string): string {
  if (v.length <= 5) return '*'.repeat(v.length);
  const keepStart = v.startsWith('+') ? 6 : 3;
  return v.slice(0, keepStart) + v.slice(keepStart, -3).replace(/[0-9A-Za-z]/g, '*') + v.slice(-3);
}

const PII_KEY = /(phone|cnic|alt_phone|altPhone|emergency)/i;
const DOC_KEY = /^(doc_urls|docs|docUrls|documents)$/i;

function mask(x: unknown, depth = 0): unknown {
  if (depth > 8 || x === null || typeof x !== 'object') return x;
  if (Array.isArray(x)) return x.map((i) => mask(i, depth + 1));
  if (x instanceof Date) return x;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
    if (DOC_KEY.test(k)) out[k] = Array.isArray(v) ? [] : null;          // identity documents: not for the call center
    else if (PII_KEY.test(k) && typeof v === 'string') out[k] = maskValue(v);
    else out[k] = mask(v, depth + 1);
  }
  return out;
}

const CNIC_KEY = /cnic$/i;
/**
 * CNIC numbers only (accounts, logistics): 36302-*******-1. Their CNIC / licence card pictures go too, because
 * a picture shows the whole number.
 */
function maskCnics(x: unknown, depth = 0): unknown {
  if (depth > 8 || x === null || typeof x !== 'object') return x;
  if (Array.isArray(x)) return x.map((i) => maskCnics(i, depth + 1));
  if (x instanceof Date) return x;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(x as Record<string, unknown>)) {
    if (DOC_KEY.test(k)) out[k] = Array.isArray(v) ? [] : null;
    else out[k] = CNIC_KEY.test(k) && typeof v === 'string' ? maskCnic(v) : maskCnics(v, depth + 1);
  }
  return out;
}

/**
 * The same masking for an answer sent by hand (res.json), which the interceptor below never sees.
 * Staff only (amr 'mfa'); everyone else gets the body back unchanged.
 */
export function maskForRole(u: AuthUser | undefined, body: unknown): unknown {
  if (!u || u.amr !== 'mfa') return body;
  if (MASKED_ROLES.includes(u.role)) return mask(body);
  if (!CNIC_FULL_ROLES.includes(u.role)) return maskCnics(body);
  return body;
}

/**
 * Call-center logins (support) see phone and CNIC numbers masked in every answer and no identity documents.
 * Done once here for all endpoints, so a new screen can't forget it.
 */
@Injectable()
export class MaskInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler) {
    const u: AuthUser | undefined = ctx.switchToHttp().getRequest()?.user;
    if (!u || u.amr !== 'mfa') return next.handle();
    // Call center: phones and CNICs masked. Accounts, logistics: whole CNIC numbers (and card pictures) only for
    // the people who check registrations.
    if (MASKED_ROLES.includes(u.role) || !CNIC_FULL_ROLES.includes(u.role)) return next.handle().pipe(map((body) => maskForRole(u, body)));
    return next.handle();
  }
}
