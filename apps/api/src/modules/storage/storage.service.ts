import { Injectable } from '@nestjs/common';
import { mkdir, readFile, writeFile } from 'fs/promises';
import { dirname, join } from 'path';
import { randomUUID } from 'crypto';

/**
 * Private object storage for prescriptions (medical data: never public URLs).
 * Dev implementation writes to ./.storage. In production replace the body with
 * S3 / Cloudflare R2 / GCS calls and return short-lived signed URLs from signedUrl().
 */
@Injectable()
export class StorageService {
  private root = join(process.cwd(), '.storage');

  async put(prefix: string, data: Buffer, mimeType: string): Promise<string> {
    const ext = mimeType === 'image/png' ? 'png' : mimeType === 'application/pdf' ? 'pdf' : 'jpg';
    const key = `${prefix}/${randomUUID()}.${ext}`;
    const path = join(this.root, key);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, data);
    return key;
  }

  async get(key: string): Promise<{ data: Buffer; mimeType: string }> {
    const data = await readFile(join(this.root, key));
    const mimeType = key.endsWith('.png') ? 'image/png' : key.endsWith('.pdf') ? 'application/pdf' : 'image/jpeg';
    return { data, mimeType };
  }

  /** Short-lived URL for apps/panels to display the image. */
  async signedUrl(key: string, _ttlSec = 600): Promise<string> {
    return `/files/${key}`; // replace with S3 getSignedUrl in production
  }
}
