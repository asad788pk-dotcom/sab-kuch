import { ForbiddenException } from '@nestjs/common';
import type { DatabaseService } from '../../database/database.service';
import { t as tt } from '../i18n';

export type StoreKind = 'rx' | 'shop' | 'service';

// The panels ask every few seconds, so the answer is kept for a minute. A business whose type the
// office changes gets the new screens within that minute.
const cache = new Map<string, { kind: StoreKind | null; at: number }>();
const KEEP_MS = 60_000;

/** pharmacy (rx), shop (food, grocery, plastic ...) or service (plumber, electrician ...): the type the store is registered as. */
export async function storeKindOf(db: DatabaseService, storeId: string): Promise<StoreKind | null> {
  const hit = cache.get(storeId);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.kind;
  const r = await db.one<{ kind: StoreKind }>(
    `SELECT v.kind FROM stores s JOIN verticals v ON v.id = s.vertical_id WHERE s.id = $1`, [storeId]);
  if (cache.size > 5000) cache.clear();
  cache.set(storeId, { kind: r?.kind ?? null, at: Date.now() });
  return r?.kind ?? null;
}

/**
 * Each business works only with its own kind of work: a pharmacy with prescriptions, a shop with
 * orders, a plumber with jobs. Asking for another kind's list or action is refused, so nothing
 * mixes even if a page or an app asks by mistake. Call after assertStoreAccess.
 */
export async function assertStoreKind(db: DatabaseService, storeId: string, kinds: StoreKind[]) {
  const k = await storeKindOf(db, storeId);
  if (!k || !kinds.includes(k)) {
    throw new ForbiddenException(tt('This page is not for your type of business.', 'یہ صفحہ آپ کے کاروبار کی قسم کے لیے نہیں۔'));
  }
}
