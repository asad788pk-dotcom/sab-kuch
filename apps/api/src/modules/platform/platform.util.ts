import { BadRequestException } from '@nestjs/common';
import { createHash, randomBytes } from 'crypto';
import { lookup } from 'dns/promises';
import { isIP } from 'net';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { normalisePkPhone } from '../auth/auth.service';
import type { DatabaseService } from '../../database/database.service';
import { t as tt } from '../../common/i18n';

export const trim = (max: number) => z.string().trim().max(max);
export const optional = (max: number) => z.preprocess((v) => (v === '' || v === null ? undefined : v), trim(max).optional());
export const nullable = (max: number) => z.preprocess((v) => (v === '' ? null : v), trim(max).nullable().optional());
export const bool = z.preprocess((v) => v === true || v === 'true' || v === '1' || v === 'on', z.boolean());
export const money = z.coerce.number().min(0).max(10_000_000);
export const phone = z.string().transform((v, ctx) => {
  try { return normalisePkPhone(v); } catch { ctx.addIssue({ code: 'custom', message: tt('Mobile number is not valid (03xx xxxxxxx)', 'موبائل نمبر درست نہیں (03xx xxxxxxx)') }); return z.NEVER; }
});
export const lat = z.coerce.number().min(23).max(38);
export const lng = z.coerce.number().min(60).max(78);
/** Icon keys the apps and panels know (anything else shows a plain shop icon). */
export const ICONS = [
  'store', 'pharmacy', 'grocery', 'cosmetics', 'fresh', 'home_repair', 'build', 'warehouse', 'plumbing', 'electric', 'paint',
  'ac', 'carpenter', 'cleaning', 'phone', 'bike', 'power', 'plastic', 'package', 'cup', 'rice', 'milk', 'oil', 'spice',
  'snack', 'makeup', 'skin', 'hair', 'perfume', 'vegetable', 'fruit', 'leaf', 'restaurant', 'bakery', 'meat', 'book',
  'school', 'car', 'truck', 'laundry', 'tailor', 'salon', 'pets', 'gift', 'sports', 'computer', 'tools', 'medical',
] as const;
export const icon = z.preprocess((v) => (v === '' || v == null ? undefined : v), z.enum(ICONS).optional());
export const color = z.preprocess((v) => (v === '' || v == null ? undefined : v),
  z.string().regex(/^#[0-9A-Fa-f]{6}$/, tt('Write the colour as #RRGGBB', 'رنگ #RRGGBB میں لکھیں')).optional());

export function parse<T extends z.ZodTypeAny>(schema: T, body: unknown): z.infer<T> {
  const r = schema.safeParse(body);
  if (!r.success) {
    const i = r.error.issues[0];
    throw new BadRequestException({ message: i.message, field: i.path.join('.') });
  }
  return r.data;
}

/** 'Ghar ki Services' -> 'ghar-ki-services' */
export function slugify(s: string) {
  return s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50);
}

/** Search words of 2+ letters, lower case, at most 6. */
export function words(q: string) {
  const clean = q.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff\s]+/g, ' ');
  return Array.from(new Set(clean.split(/\s+/).filter((w) => w.length >= 2))).slice(0, 6);
}

/** SQL: true when any search word ($2 text[]) is in `hay`. Short words (AC, TV) must be whole words. */
export const anyWord = (hay: string) =>
  `EXISTS (SELECT 1 FROM unnest($2::text[]) w WHERE CASE WHEN length(w) < 4 THEN ${hay} ~ ('\\m' || w || '\\M') ELSE ${hay} LIKE '%' || w || '%' END)`;

export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');

/** Website key: shown once; only its hash is kept. */
export function newApiKey() {
  const key = 'sk_' + randomBytes(24).toString('base64url');
  return { key, prefix: key.slice(0, 10), hash: sha256(key) };
}
export const newWebhookSecret = () => 'whsec_' + randomBytes(24).toString('hex');

/** Short code for a business's public order page: letters of its name + 2 digits, unique. */
export async function newPublicCode(db: DatabaseService, name: string, c?: PoolClient): Promise<string> {
  const base = slugify(name).replace(/-/g, '').slice(0, 10) || 'shop';
  for (let i = 0; i < 20; i++) {
    const code = `${base}${Math.floor(10 + Math.random() * 90)}${i > 10 ? i : ''}`;
    const taken = await db.one(`SELECT 1 FROM stores WHERE public_code = $1`, [code], c);
    if (!taken) return code;
  }
  return base + randomBytes(3).toString('hex');
}

function privateAddress(ip: string) {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (v.startsWith('::ffff:')) return privateAddress(v.slice(7));
    return v === '::1' || v === '::' || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('fe80');
  }
  const [a, b] = ip.split('.').map(Number);
  return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224;
}

/**
 * A business's website address for status updates must be a public https address, so nobody can make
 * the server call machines on its own network.
 */
export async function assertPublicWebhookUrl(raw: string) {
  let u: URL;
  try { u = new URL(raw); } catch { throw new BadRequestException({ message: tt('Webhook address is not valid', 'ویب ہک ایڈریس درست نہیں'), field: 'webhookUrl' }); }
  if (u.protocol !== 'https:') throw new BadRequestException({ message: tt('Webhook address must start with https://', 'ویب ہک ایڈریس https:// سے شروع ہو'), field: 'webhookUrl' });
  if (u.username || u.password) throw new BadRequestException({ message: tt('Do not put a password in the address', 'ایڈریس میں پاس ورڈ نہ لکھیں'), field: 'webhookUrl' });
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const ips = isIP(host) ? [host] : (await lookup(host, { all: true }).catch(() => [])).map((x) => x.address);
  if (!ips.length) throw new BadRequestException({ message: tt('This website address was not found', 'یہ ویب سائٹ ایڈریس نہیں ملا'), field: 'webhookUrl' });
  if (ips.some(privateAddress)) throw new BadRequestException({ message: tt('Internal network addresses are not allowed', 'اندرونی نیٹ ورک کا ایڈریس نہیں چلے گا'), field: 'webhookUrl' });
  return u.toString();
}
