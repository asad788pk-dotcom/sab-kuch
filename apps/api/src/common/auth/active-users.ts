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

/** Call after changing a user's is_active or role so the change applies at once. */
export function forgetUser(userId: string) {
  cache.delete(userId);
}
