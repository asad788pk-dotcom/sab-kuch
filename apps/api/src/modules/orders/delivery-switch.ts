import type { PoolClient } from 'pg';
import type { DatabaseService } from '../../database/database.service';

/**
 * Pilot switch: SAB KUCH's own riders on or off (admin, Riders tab).
 * Off = every shop delivers itself ("own rider"): new orders are made as store_rider, nothing is offered to
 * SAB KUCH riders, and orders already waiting for one go back to the shop. Default (no setting): on.
 */
export async function platformRidersOn(db: DatabaseService, c?: PoolClient): Promise<boolean> {
  const r = await db.one(`SELECT value FROM app_settings WHERE key = 'delivery'`, [], c);
  return r?.value?.platformRiders !== false;
}

/** The delivery mode an order really gets: a SAB KUCH rider only while that switch is on. */
export async function effectiveDeliveryMode<M extends string>(db: DatabaseService, mode: M, c?: PoolClient): Promise<M | 'store_rider'> {
  if (mode === 'platform_rider' && !(await platformRidersOn(db, c))) return 'store_rider';
  return mode;
}
