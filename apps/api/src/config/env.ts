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
  GEMINI_MODEL: z.string().default('gemini-2.5-flash'),
  OCR_MIN_CONFIDENCE: z.coerce.number().min(0).max(1).default(0.6),
  /** Where prescription images are kept. On a host, point this at a persistent volume (e.g. /data/storage). */
  STORAGE_DIR: z.string().default(''),
  /** Comma-separated web origins allowed to call the API (admin/vendor panels). Empty = allow all. */
  /** Public https address of this API (no /v1), used to build image links. Railway's own domain is used if empty. */
  PUBLIC_API_URL: z.string().default(process.env.RAILWAY_PUBLIC_DOMAIN ? `https://${process.env.RAILWAY_PUBLIC_DOMAIN}` : ''),
  CORS_ORIGINS: z.string().default(''),
  /** 'console' writes OTP SMS to the server log (pilot/testing only). Swap for a real gateway before public launch. */
  SMS_PROVIDER: z.string().default('console'),
});
export type AppEnv = z.infer<typeof Env>;
export const env: AppEnv = Env.parse(process.env);
