import { Injectable } from '@nestjs/common';
import type { PoolClient } from 'pg';
import { DatabaseService } from '../../database/database.service';

/**
 * The door for email / Facebook / WhatsApp / SMS later.
 * Business code calls emit(event, payload). Nothing leaves the server today: an event is only written
 * to outbox_events, and only for an integration the admin has switched on and that listens to that event.
 * A future sender (one small worker per integration) reads the pending rows and sends them.
 * Payloads carry numbers and labels only: no phone numbers, addresses or names.
 */
@Injectable()
export class OutboxService {
  constructor(private db: DatabaseService) {}

  async emit(c: PoolClient | null, event: string, payload: Record<string, unknown>) {
    await this.db.query(
      `INSERT INTO outbox_events (integration, event, payload)
       SELECT key, $1::text, $2::jsonb FROM integration_settings WHERE enabled AND $1::text = ANY(events)`,
      [event, JSON.stringify(payload)], c ?? undefined);
  }
}
