import { BILL_SCRIPT_HASH } from '../../modules/photos/bill-script';
import type { NextFunction, Request, Response } from 'express';
import { securityEvent } from './security-log';
import { t as tt } from '../i18n';

type Mw = (req: Request, res: Response, next: NextFunction) => void;

/**
 * Requests per network address in a fixed time window, kept in memory (one API instance).
 * With several instances, move the counters to Redis.
 */
/**
 * Express routes ignore letter case, repeated slashes and a trailing slash, so "/v1/Auth/otp/verify/" reaches the
 * same handler as "/v1/auth/otp/verify". Limits compare this normalised form, so a changed spelling can't dodge them.
 */
export function normPath(p: string): string {
  const s = (p || '/').toLowerCase().replace(/\/{2,}/g, '/').replace(/\/+$/, '');
  return s || '/';
}

export function rateLimit(o: { name: string; max: number; windowSec: number; match?: (req: Request) => boolean }): Mw {
  const hits = new Map<string, { n: number; reset: number }>();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
  }, 60_000).unref();
  return (req, res, next) => {
    if (o.match && !o.match({ method: req.method.toUpperCase(), path: normPath(req.path), query: req.query } as Request)) return next();
    const ip = req.ip ?? 'unknown';
    const now = Date.now();
    let h = hits.get(ip);
    if (!h || h.reset <= now) { h = { n: 0, reset: now + o.windowSec * 1000 }; hits.set(ip, h); }
    h.n++;
    if (h.n > o.max) {
      const wait = Math.ceil((h.reset - now) / 1000);
      securityEvent(`rate_limited.${o.name}`, ip, req.path.slice(0, 60));
      res.setHeader('Retry-After', String(wait));
      res.status(429).json({ statusCode: 429, message: tt(`Too many tries. Try again after ${wait} seconds.`, `بہت زیادہ کوششیں۔ ${wait} سیکنڈ بعد دوبارہ کریں۔`), retryAfterSec: wait });
      return;
    }
    next();
  };
}

/** Safe defaults for an API that only returns JSON and signed files (what helmet would set). */
export const securityHeaders: Mw = (req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin'); // panels on other ports show Rx photos
  if (normPath(req.path).startsWith('/v1/w/')) {
    // A business's order page: plain HTML with no scripts, which its own website may show in a frame.
    res.setHeader('Content-Security-Policy',
      "default-src 'none'; style-src 'unsafe-inline'; img-src https: data:; form-action 'self'; base-uri 'none'; frame-ancestors *");
  } else if (req.path.startsWith('/v1/bill/')) {
    // A printable bill: its own styles and one fixed Print-button script (by hash), nothing loaded from outside.
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy',
      `default-src 'none'; style-src 'unsafe-inline'; script-src ${BILL_SCRIPT_HASH}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`);
  } else {
    res.setHeader('X-Frame-Options', 'DENY');
    // JSON answers never need scripts; signed files (photos, PDFs, voice) are left to the browser's viewer.
    if (!req.path.startsWith('/v1/files/')) res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  }
  if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  next();
};
