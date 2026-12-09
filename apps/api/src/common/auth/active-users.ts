import type { DatabaseService } from '../../database/database.service';

/**
 * Is this login still open? A short cache keeps it to about one DB read per user per 30 s.
 * Without this check a closed account kept working until its access token ran out.
 */
const TTL_MS = 30_000;
const cache = new Map<string, { active: boolean; at: number }>();

export async function isUserActive(db: DatabaseService, userId: string): Promise<boolean> {
  const hit = cache.get(userId);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.active;
  const r = await db.one<{ is_active: boolean }>(`SELECT is_active FROM users WHERE id = $1`, [userId]);
  const active = !!r?.is_active;
  if (cache.size > 50_000) cache.clear();
  cache.set(userId, { active, at: Date.now() });
  return active;
}

/** Call after changing a user's is_active so the change applies at once. */
export function forgetUser(userId: string) {
  cache.delete(userId);
}
