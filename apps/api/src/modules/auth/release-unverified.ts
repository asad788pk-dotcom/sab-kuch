import type { PoolClient } from 'pg';
import type { DatabaseService } from '../../database/database.service';
import { forgetUser } from '../../common/auth/active-users';

/**
 * The office is about to hand an existing account a shop, pharmacy or rider role. If that number was never proved
 * by an SMS code (self sign-up with password only), anyone could have made it on someone else's number. So its
 * self-set password and every session go: the real person gets a password from the office (Registration > person
 * > "Login password") or logs in with an SMS code. Returns true when a password was removed.
 * Call inside the office's transaction.
 */
export async function releaseUnverifiedLogin(db: DatabaseService, c: PoolClient, userId: string): Promise<boolean> {
  const u = await db.one<{ is_phone_verified: boolean }>(`SELECT is_phone_verified FROM users WHERE id = $1 FOR UPDATE`, [userId], c);
  if (!u || u.is_phone_verified) return false;
  const del = await db.query(`DELETE FROM app_credentials WHERE user_id = $1 AND set_by_user_id = user_id`, [userId], c);
  if (!del.rowCount) return false;
  await db.query(`UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`, [userId], c);
  await db.query(
    `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, after) VALUES (NULL, 'user.unverified_login_removed', 'user', $1, '{}')`,
    [userId], c);
  forgetUser(userId);
  return true;
}
