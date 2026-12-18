import { z } from 'zod';

const Env = z.object({
  PORT: z.coerce.number().default(4000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  JWT_SECRET: z.string().min(32),
  JWT_ACCESS_TTL: z.string().default('15m'),
  OTP_PEPPER: z.string().min(6),
  /**
   * Works with both key formats from Google AI Studio: old "AIza..." and new "AQ...." (sent in the
   * x-goog-api-key header by @google/genai). Spaces, quotes and a Windows line end around a pasted
   * key are removed, because they make Google answer 401 "API key not valid".
   */
  GEMINI_API_KEY: z.string().default('').transform((k) => k.trim().replace(/^['"]+|['"]+$/g, '').trim()),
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
  /** Staff first-time setup by SMS code alone (number + SMS code -> own password + authenticator). Off by default:
   *  one SMS code (a SIM swap, a mistyped number) must not be enough to become staff, so new or reset staff get the
   *  owner's one-time password instead. 'auto' = on only for the home test (DEV_OTP_INBOX), where every code is
   *  already readable on the code page anyway. */
  STAFF_SMS_SETUP: z.enum(['true', 'false', 'auto']).default('auto'),
  SMS_PROVIDER: z.string().default('console'),
  /**
   * Online test server only (local-test/ONLINE-TEST.bat): the numbers in TEST_PHONES log in with this fixed
   * 6-digit code, no SMS. Testers anywhere can then use the test accounts. Empty = off (live servers).
   */
  TEST_LOGIN_CODE: z.string().default('').transform((v) => v.trim()),
  /**
   * Which numbers take TEST_LOGIN_CODE: comma-separated, 03xxxxxxxxx, and an entry ending in * covers every number
   * that starts with it (0300000* = 03000000000 to 03000009999, for testers who sign up as new users).
   * The admin panel's first-time setup never takes the test code: staff always need a real code.
   */
  TEST_PHONES: z.string().default('03001111111,03002222222,03003333333,03004444444,03006666666,03007777777,0300000*'),
  /**
   * How the apps and the pharmacy panel log in: 'otp' = SMS code (needs a working SMS provider),
   * 'password' = mobile number + password set by the office in the admin panel, 'both' = either.
   * The admin panel always uses the staff login (password + authenticator).
   */
  APP_LOGIN: z.enum(['otp', 'password', 'both']).default('otp'),
  /**
   * Test server only: at start, every test-number account (TEST_PHONES) that has no password yet gets this one.
   * Empty = off. A password the office sets later is kept.
   */
  TEST_APP_PASSWORD: z.string().default('').transform((v) => v.trim()),
  /** Wrong passwords in a row before an app login pauses (15 minutes, doubling, at most 24 hours). */
  APP_LOCK_AFTER: z.coerce.number().int().min(3).max(50).default(8),
  /** App password login tries per network address per 10 minutes. */
  APP_LOGIN_PER_IP_10MIN: z.coerce.number().int().min(5).default(60),
  /** Online test server only: when no rider is near enough, offer the order to the nearest online rider anywhere. */
  TEST_RIDER_ANY_DISTANCE: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /** Share of the delivery fee a platform rider earns, in % (the rest is the platform's). Applies to new orders. */
  RIDER_FEE_SHARE_PCT: z.coerce.number().min(0).max(100).default(80),
  /** One cart, several shops: every platform-rider shop after the first pays only this extra-stop delivery fee (Rs). */
  MULTI_SHOP_STOP_FEE: z.coerce.number().min(0).max(5000).default(50),
  /** One cart, several shops: most shops in one order. */
  MULTI_SHOP_MAX_SHOPS: z.coerce.number().int().min(1).max(20).default(6),
  // ---- Timers (shown as live countdowns in the apps and panels) ----
  /**
   * Seconds a pharmacy has to press "Qubool karein" on a new prescription popup. A prescription goes to one
   * pharmacy at a time (nearest first); when this time runs out, or it says no, the next one gets it.
   */
  RX_ACCEPT_SEC: z.coerce.number().int().min(30).default(60),
  /** Minutes a pharmacy has, after accepting, to send its prices. */
  RX_QUOTE_MIN: z.coerce.number().int().min(1).default(10),
  /** Minutes a pharmacy has to accept a placed order (a shop order, or a medicine bill whose quantities the customer changed). */
  ORDER_ACCEPT_MIN: z.coerce.number().int().min(1).default(3),
  /** Minutes to pack an accepted order. A medicine bill the customer accepts goes straight to packing. */
  ORDER_PACK_MIN: z.coerce.number().int().min(1).default(9),
  /** A refused / timed-out prescription order moves to the next pharmacy, which gets this many minutes to study it. */
  ORDER_HANDOVER_ACCEPT_MIN: z.coerce.number().int().min(1).default(8),
  /** How many times one order may move to another pharmacy before it is closed. */
  ORDER_HANDOVER_MAX: z.coerce.number().int().min(0).default(3),
  /** How far (m) from the customer to look for the next pharmacy. */
  ORDER_HANDOVER_RADIUS_M: z.coerce.number().int().min(500).default(7000),
  /** Minutes the customer has to approve a pharmacy's change to the bill (shown as a countdown). */
  ORDER_CHANGE_APPROVE_MIN: z.coerce.number().int().min(1).default(10),
  /** Minutes for a rider to reach the pharmacy once assigned (or to be found). */
  ORDER_PICKUP_MIN: z.coerce.number().int().min(1).default(10),
  /** Gemini thinking level for reading prescriptions: low is much faster; high reads hard handwriting a bit better. */
  OCR_THINKING: z.enum(['minimal', 'low', 'medium', 'high']).default('low'),
  // ---- Security ----
  /**
   * Proxy hops in front of the API whose X-Forwarded-For can be trusted (Railway = 1).
   * 0 = use the real connection address, so nobody can fake their IP with a header.
   */
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(process.env.RAILWAY_PUBLIC_DOMAIN ? 1 : 0),
  /** Requests per network address per minute, all endpoints together. */
  RATE_LIMIT_PER_MIN: z.coerce.number().int().min(10).default(600),
  /** Login code checks per network address per 10 minutes (on top of the 5 tries per code). */
  OTP_VERIFY_PER_IP_10MIN: z.coerce.number().int().min(5).default(60),
  // ---- Staff (admin panel) login ----
  /** Staff access token life. The panel renews it while someone is working. */
  STAFF_ACCESS_TTL: z.string().default('10m'),
  /** Minutes without any activity after which a staff session ends. */
  STAFF_IDLE_MIN: z.coerce.number().int().min(5).max(240).default(30),
  /** Hours after which a staff member must log in again, however busy. */
  STAFF_SESSION_MAX_HOURS: z.coerce.number().int().min(1).max(24).default(12),
  /** Wrong password / authenticator codes in a row before the staff login is paused (15 min, doubling). */
  STAFF_LOCK_AFTER: z.coerce.number().int().min(3).max(20).default(5),
  /** Staff login attempts per network address per 10 minutes. */
  STAFF_LOGIN_PER_IP_10MIN: z.coerce.number().int().min(5).default(20),
  /** Key that encrypts authenticator secrets in the database (32+ chars). Empty = derived from JWT_SECRET. */
  TOTP_ENC_KEY: z.string().default(''),
  // ---- Self-registration (people make their own account in the apps and on the web) ----
  /** 'false' = only the office can make accounts (Registration desk). */
  SELF_SIGNUP: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  /** New accounts per network address per hour (stops someone filling the system with fake accounts). */
  SIGNUP_PER_IP_HOUR: z.coerce.number().int().min(1).default(10),
  /** 'true' = customers must give their CNIC number on the sign-up form (shops, pharmacies and riders always do). */
  CUSTOMER_CNIC_REQUIRED: z.enum(['true', 'false']).default('false').transform((v) => v === 'true'),
  /**
   * Key that locks bank / wallet account numbers in the database (32+ random chars). Empty = derived from
   * JWT_SECRET. Set it once and never change it: numbers locked with an old key can't be opened with a new one.
   */
  PII_ENC_KEY: z.string().default(''),
});
export type AppEnv = z.infer<typeof Env>;

/** Secrets that are written in this repository. Anyone can read them, so a live server must never use them. */
const PUBLIC_SECRETS = new Set([
  'change-me-32-chars-minimum-xxxxxxxx', 'local-only-secret-change-me-32-chars-min', 'change-me', 'local-pepper',
]);

/**
 * Refuse to start with a known or weak secret. With JWT_SECRET known, anyone can mint an admin login.
 * Local testing (DEV_OTP_INBOX=true, local-test kit only) may use the built-in ones.
 */
export function checkSecrets(e: AppEnv): string[] {
  const problems: string[] = [];
  const weak = (v: string) => PUBLIC_SECRETS.has(v) || /change-?me/i.test(v) || new Set(v).size < 8;
  if (!e.DEV_OTP_INBOX) {
    if (weak(e.JWT_SECRET)) problems.push('JWT_SECRET is a public/default or weak value. Set 32+ random characters.');
    if (weak(e.OTP_PEPPER) || e.OTP_PEPPER.length < 16) problems.push('OTP_PEPPER is a public/default or weak value. Set 16+ random characters.');
  }
  // The local code inbox shows everyone's login codes: it must never run on a public address.
  if (e.DEV_OTP_INBOX && /^https:\/\//.test(e.PUBLIC_API_URL) && !/localhost|127\.0\.0\.1/.test(e.PUBLIC_API_URL)) {
    problems.push('DEV_OTP_INBOX=true on a public server would show every login code. Remove it.');
  }
  if (e.TEST_LOGIN_CODE && !/^\d{6}$/.test(e.TEST_LOGIN_CODE)) problems.push('TEST_LOGIN_CODE must be exactly 6 digits (or empty).');
  if (e.TEST_APP_PASSWORD && e.TEST_APP_PASSWORD.length < 6) problems.push('TEST_APP_PASSWORD must be 6+ characters (or empty).');
  if (e.TEST_APP_PASSWORD && !e.TEST_LOGIN_CODE) problems.push('TEST_APP_PASSWORD needs TEST_LOGIN_CODE (test server only).');
  return problems;
}

/**
 * Test-number check for TEST_LOGIN_CODE. Takes a normalised +923xxxxxxxxx number.
 * Off (always false) when TEST_LOGIN_CODE is empty.
 */
export function isTestPhone(phone: string, e: Pick<AppEnv, 'TEST_LOGIN_CODE' | 'TEST_PHONES'> = env): boolean {
  if (!e.TEST_LOGIN_CODE) return false;
  const local = phone.replace(/^\+92/, '0');
  return e.TEST_PHONES.split(',').map((x) => x.trim().replace(/[\s-]/g, '')).filter(Boolean)
    .some((t) => (t.endsWith('*') ? local.startsWith(t.slice(0, -1)) : local === t));
}

export const env: AppEnv = Env.parse(process.env);
/** Web addresses allowed to call the API and open the live socket. Empty = any (local testing). */
export const corsOrigins = env.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
const secretProblems = checkSecrets(env);
if (secretProblems.length) {
  // eslint-disable-next-line no-console
  console.error(`\n[SECURITY] API will not start:\n - ${secretProblems.join('\n - ')}\n` +
    `Make random values with: node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"\n`);
  process.exit(1);
}
if (env.TEST_LOGIN_CODE) {
  // eslint-disable-next-line no-console
  console.warn(`[TEST SERVER] Test numbers (${env.TEST_PHONES}) log in with a fixed code. Never use this on the real (public) service.`);
}
