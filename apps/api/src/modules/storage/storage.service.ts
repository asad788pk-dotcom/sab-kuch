import { BadRequestException, Injectable } from '@nestjs/common';
import { mkdir, readFile, writeFile } from 'fs/promises';
import { dirname, join, normalize } from 'path';
import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { env } from '../../config/env';
import { t as tt } from '../../common/i18n';

/**
 * Private object storage for prescriptions (medical data: never public URLs).
 * Writes to STORAGE_DIR (a persistent volume on the host) or ./.storage in dev.
 * Images are shown through short-lived signed links served by FilesController (/v1/files/...).
 * Later: swap the body for S3 / Cloudflare R2 and return their presigned URLs from signedUrl().
 */
/** Stored file types: photos, documents, and voice messages from browsers (webm/ogg) and phones (m4a/aac). */
const EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf',
  'audio/webm': 'webm', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/aac': 'aac', 'audio/mpeg': 'mp3', 'audio/wav': 'wav',
};
export const AUDIO_TYPES = Object.keys(EXT).filter((m) => m.startsWith('audio/'));

/**
 * What the file really is, from its first bytes (the type a phone or browser *says* can be anything).
 * Returns a key of EXT, or null for anything we don't store.
 */
export function sniffType(b: Buffer): string | null {
  const at = (i: number, ...v: number[]) => v.every((x, k) => b[i + k] === x);
  const ascii = (i: number, t: string) => b.length >= i + t.length && b.toString('latin1', i, i + t.length) === t;
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (ascii(0, 'RIFF') && ascii(8, 'WEBP')) return 'image/webp';
  if (ascii(0, '%PDF-')) return 'application/pdf';
  if (at(0, 0x1a, 0x45, 0xdf, 0xa3)) return 'audio/webm';
  if (ascii(0, 'OggS')) return 'audio/ogg';
  if (ascii(4, 'ftyp')) return 'audio/mp4';
  if (ascii(0, 'RIFF') && ascii(8, 'WAVE')) return 'audio/wav';
  if (ascii(0, 'ID3')) return 'audio/mpeg';
  if (b[0] === 0xff && (b[1] === 0xf1 || b[1] === 0xf9)) return 'audio/aac';
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return 'audio/mpeg';
  return null;
}

@Injectable()
export class StorageService {
  private root = env.STORAGE_DIR || join(process.cwd(), '.storage');

  async put(prefix: string, data: Buffer, mimeType: string): Promise<string> {
    // Keep the file only if its content is the kind it claims to be (a photo is a photo, a voice note is audio).
    const said = mimeType.split(';')[0].trim();
    const real = sniffType(data);
    const sameKind = real && (real === said || (real.startsWith('audio/') && said.startsWith('audio/')));
    if (!sameKind) throw new BadRequestException(tt('This file is damaged or this kind of file cannot be added.', 'یہ فائل خراب ہے یا اس قسم کی فائل نہیں لگ سکتی۔'));
    const ext = EXT[real];
    const key = `${prefix}/${randomUUID()}.${ext}`;
    const path = join(this.root, key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data);
    return key;
  }

  async get(key: string): Promise<{ data: Buffer; mimeType: string }> {
    const data = await readFile(this.pathFor(key));
    const ext = key.slice(key.lastIndexOf('.') + 1);
    const mimeType = Object.entries(EXT).find(([, e]) => e === ext)?.[0] ?? 'image/jpeg';
    return { data, mimeType };
  }

  /** Short-lived URL for apps/panels to display the image. */
  async signedUrl(key: string, ttlSec = 600): Promise<string> {
    const exp = Math.floor(Date.now() / 1000) + ttlSec;
    const path = `/v1/files/${key}?exp=${exp}&sig=${this.sign(key, exp)}`;
    return env.PUBLIC_API_URL ? env.PUBLIC_API_URL.replace(/\/+$/, '') + path : path;
  }

  /** True when sig matches key+exp and exp is in the future. */
  verify(key: string, exp: number, sig: string): boolean {
    if (!Number.isFinite(exp) || exp < Date.now() / 1000) return false;
    const want = Buffer.from(this.sign(key, exp));
    const got = Buffer.from(String(sig));
    return want.length === got.length && timingSafeEqual(want, got);
  }

  private sign(key: string, exp: number) {
    return createHmac('sha256', env.JWT_SECRET).update(`files:${key}:${exp}`).digest('base64url');
  }

  private pathFor(key: string) {
    const clean = normalize(key);
    if (clean.startsWith('..') || clean.startsWith('/')) throw new Error('bad key');
    return join(this.root, clean);
  }
}
