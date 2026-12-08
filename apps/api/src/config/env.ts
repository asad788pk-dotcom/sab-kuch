import { z } from 'zod';

const Env = z.object({
  PORT: z.coerce.number().default(4000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  JWT_SECRET: z.string().min(32),
  JWT_ACCESS_TTL: z.string().default('15m'),
  OTP_PEPPER: z.string().min(6),
  GEMINI_API_KEY: z.string().default(''),
  GEMINI_MODEL: z.string().default('gemini-3.8-flash'),
  /** Tried in order if GEMINI_MODEL is unknown or closed to this key. */
  GEMINI_FALLBACK_MODELS: z.string().default('gemini-3.8-flash,gemini-3.6-flash,gemini-3.5-flash-lite'),
  OCR_MIN_CONFIDENCE: z.coerce.number().min(0).max(1).default(0.6),
  /** Where prescription images are kept. On a host, point this at a persistent volume (e.g. /data/storage). */
  STORAGE_DIR: z.string().default(''),
  /** Comma-separated web origins allowed to call the API (admin/vendor panels). Empty = allow all. */
  /** Public https address of this API (no /v1), used to build image links. Railway's own domain is used if empty. */
  PUBLIC_API_URL: z.string().default(process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : ''),
  CORS_ORIGINS: z.string().default(''),
  /** 'console' writes OTP SMS to the server log (pilot/testing only). Swap for a real gateway before public launch. */
  // ---- Login code (OTP) limits. Live defaults below; local testing (docker-compose) relaxes them. ----
  /** Seconds a phone must wait before asking for another code. */
  OTP_RESEND_COOLDOWN_SEC: z.coerce.number().int().min(0).default(60),
  /** Codes per phone per hour. A successful login starts the count again. */
  OTP_MAX_PER_PHONE_HOUR: z.coerce.number().int().min(1).default(5),
  /** Codes per phone per 24 hours (stops SMS-cost abuse; not reset by login). */
  OTP_MAX_PER_PHONE_DAY: z.coerce.number().int().min(1).default(15),
  /** Codes per network address per hour (many Pakistani mobile users share one address, so keep it high). */
  OTP_MAX_PER_IP_HOUR: z.coerce.number().int().min(1).default(100),
  /** Local testing only: keep recent codes in memory and show them at /v1/dev/otp. Never set on a live server. */
  DEV_OTP_INBOX: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  SMS_PROVIDER: z.string().default('console'),
  // ---- Timers (shown as live countdowns in the apps and panels) ----
  /** Seconds a pharmacy has to press "Qubool karein" on a new prescription popup. */
  RX_ACCEPT_SEC: z.coerce.number().int().min(30).default(180),
  /** Minutes a pharmacy has, after accepting, to send its prices. */
  RX_QUOTE_MIN: z.coerce.number().int().min(1).default(10),
  /** Minutes a pharmacy has to accept a placed order. */
  ORDER_ACCEPT_MIN: z.coerce.number().int().min(1).default(3),
  /** Minutes to pack an accepted order. */
  ORDER_PACK_MIN: z.coerce.number().int().min(1).default(15),
  /** Minutes for a rider to reach the pharmacy once assigned (or to be found). */
  ORDER_PICKUP_MIN: z.coerce.number().int().min(1).default(10),
  /** Gemini thinking level for reading prescriptions: low is much faster; high reads hard handwriting a bit better. */
  OCR_THINKING: z.enum(['minimal', 'low', 'medium', 'high']).default('low'),
});
export type AppEnv = z.infer<typeof Env>;
export const env: AppEnv = Env.parse(process.env);
