import { Injectable } from '@nestjs/common';
import { mkdir, readFile, writeFile } from 'fs/promises';
import { dirname, join, normalize } from 'path';
import { createHmac, randomUUID, timingSafeEqual } from 'crypto';
import { env } from '../../config/env';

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

@Injectable()
export class StorageService {
  private root = env.STORAGE_DIR || join(process.cwd(), '.storage');

  async put(prefix: string, data: Buffer, mimeType: string): Promise<string> {
    const ext = EXT[mimeType.split(';')[0].trim()] ?? 'jpg';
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
