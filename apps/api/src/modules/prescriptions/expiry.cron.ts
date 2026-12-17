import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { DatabaseService } from '../../database/database.service';
import { RealtimeService } from '../realtime/realtime.service';

/** Closes stale prescription requests and quotations every minute. */
@Injectable()
export class RxExpiryCron {
  constructor(private db: DatabaseService, private rt: RealtimeService) {}

  @Cron(CronExpression.EVERY_MINUTE)
  async run() {
    await this.db.query(`UPDATE quotations SET status = 'expired' WHERE status = 'sent' AND valid_until < NOW()`);
    const expired = await this.db.query(
      `UPDATE prescription_requests SET status = 'expired', updated_at = NOW()
       WHERE status IN ('uploaded','ocr_processing','ocr_done','ocr_failed','broadcasted','quoted') AND expires_at < NOW()
       RETURNING id, customer_id`);
    if (!expired.rows.length) return;
    for (const r of expired.rows) this.rt.toUser(r.customer_id, 'rx.status', { requestId: r.id, status: 'expired' });
    // Every pharmacy that saw any of these requests, in one query (not one per request).
    const stores = await this.db.query<{ request_id: string; store_id: string }>(
      `SELECT request_id, store_id FROM prescription_broadcasts WHERE request_id = ANY($1::uuid[])`, [expired.rows.map((r) => r.id)]);
    for (const s of stores.rows) this.rt.toStore(s.store_id, 'rx.request_closed', { requestId: s.request_id, reason: 'expired' });
  }
}
