import type { DatabaseService } from '../../database/database.service';

/**
 * Is this login still open, and what is the account's role right now? A short cache keeps it to about
 * one DB read per user per 30 s. Without this check a closed (or demoted) account kept its power until
 * its access token ran out.
 */
const TTL_MS = 30_000;
const cache = new Map<string, { active: boolean; role: string | null; at: number }>();

export async function userStatus(db: DatabaseService, userId: string): Promise<{ active: boolean; role: string | null }> {
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit;
  const r = await db.one<{ is_active: boolean; role: string }>(`SELECT is_active, role FROM users WHERE id = $1`, [userId]);
  const v = { active: !!r?.is_active, role: r?.role ?? null, at: Date.now() };
  if (cache.size > 50_000) cache.clear();
  cache.set(userId, v);
  return v;
}

export async function isUserActive(db: DatabaseService, userId: string): Promise<boolean> {
  return (await userStatus(db, userId)).active;
}

/**
 * The stores this person may act for right now (app logins): store staff rows that are still active, and
 * stores they own. The access token carries the list from when it was made; the guard and the live socket
 * check it against this, so someone removed from a store loses it within TTL_MS, not when the token runs out.
 */
const storeCache = new Map<string, { storeIds: string[]; pharmacistStoreIds: string[]; at: number; fresh: boolean }>();

export async function storeAccess(db: DatabaseService, userId: string, fresh = false): Promise<{ storeIds: string[]; pharmacistStoreIds: string[] }> {
  const hit = storeCache.get(userId);
  // fresh: re-read unless this very list was itself just re-read (at most once per 2 s per person).
  if (hit && (fresh ? hit.fresh && Date.now() - hit.at < 2000 : Date.now() - hit.at < TTL_MS)) return hit;
  const r = await db.query<{ store_id: string; role: string }>(
    `SELECT store_id, role FROM store_staff WHERE user_id = $1 AND is_active
     UNION SELECT id, 'owner' FROM stores WHERE owner_user_id = $1`, [userId]);
  const v = {
    storeIds: [...new Set(r.rows.map((x) => x.store_id))],
    pharmacistStoreIds: r.rows.filter((x) => x.role === 'pharmacist').map((x) => x.store_id),
    at: Date.now(),
    fresh,
  };
  if (storeCache.size > 50_000) storeCache.clear();
  storeCache.set(userId, v);
  return v;
}

/** The token's store lists cut down to what the person still has. */
export async function currentStoreClaims(db: DatabaseService, user: { sub: string; storeIds?: string[]; pharmacistStoreIds?: string[] }) {
  if (!user.storeIds?.length && !user.pharmacistStoreIds?.length) return { storeIds: user.storeIds, pharmacistStoreIds: user.pharmacistStoreIds };
  let now = await storeAccess(db, user.sub);
  // The token names a store the cached list lacks: a store added since the list was read (a new shop, a new
  // pharmacist). Read the list again rather than refuse; a removed store just stays refused.
  const missing = (ids: string[] | undefined, have: string[]) => !!ids?.some((id) => !have.includes(id));
  if (missing(user.storeIds, now.storeIds) || missing(user.pharmacistStoreIds, now.pharmacistStoreIds)) now = await storeAccess(db, user.sub, true);
  return {
    storeIds: user.storeIds?.filter((id) => now.storeIds.includes(id)),
    pharmacistStoreIds: user.pharmacistStoreIds?.filter((id) => now.pharmacistStoreIds.includes(id)),
  };
}

/** Call after changing a user's is_active, role or store membership so the change applies at once. */
export function forgetUser(userId: string) {
  cache.delete(userId);
  storeCache.delete(userId);
}
