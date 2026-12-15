import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Patch, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Perm } from '../../common/auth/decorators';
import { DatabaseService } from '../../database/database.service';
import { audit } from './util';
import { t as tt } from '../../common/i18n';

/** Every event the system can hand to an outside service. */
export const KNOWN_EVENTS = [
  'ticket.created', 'ticket.resolved', 'order.delivered', 'payout.paid', 'business_type.launched', 'promotion.posted',
] as const;

/** Keys that look like a secret are refused: passwords and tokens go in the server's .env, never in the database. */
const SECRET_KEY = /(pass|secret|token|key|pwd|auth)/i;

/**
 * Email / Facebook / WhatsApp / SMS: ready doors, all closed by default.
 * The admin can switch one on and pick its events; events then queue in outbox_events for a sender to pick up.
 */
@Controller('admin/integrations')
export class IntegrationsController {
  constructor(private db: DatabaseService) {}

  @Perm('integrations.manage') @Get()
  async list() {
    const r = await this.db.query(
      `SELECT i.key, i.enabled, i.config, i.events, i.updated_at, u.full_name AS updated_by_name,
              (SELECT count(*)::int FROM outbox_events o WHERE o.integration = i.key AND o.status = 'pending') AS pending,
              (SELECT count(*)::int FROM outbox_events o WHERE o.integration = i.key) AS total
       FROM integration_settings i LEFT JOIN users u ON u.id = i.updated_by ORDER BY i.key`);
    const recent = await this.db.query(
      `SELECT id, integration, event, payload, status, created_at FROM outbox_events ORDER BY id DESC LIMIT 30`);
    return { integrations: r.rows, events: KNOWN_EVENTS, recent: recent.rows };
  }

  @Perm('integrations.manage') @Patch(':key')
  async update(@Param('key') key: string, @Body() raw: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const b = z.object({
      enabled: z.boolean().optional(),
      events: z.array(z.enum(KNOWN_EVENTS)).max(KNOWN_EVENTS.length).optional(),
      config: z.record(z.string().max(40), z.string().max(200)).optional(),
    }).parse(raw);
    if (b.config && Object.keys(b.config).some((k) => SECRET_KEY.test(k))) {
      throw new BadRequestException(tt('Do not write passwords or tokens here. They go in the server\'s .env file.', 'پاس ورڈ یا ٹوکن یہاں نہ لکھیں۔ وہ سرور کی .env فائل میں جاتا ہے۔'));
    }
    const before = await this.db.one(`SELECT enabled, events, config FROM integration_settings WHERE key = $1`, [key]);
    if (!before) throw new NotFoundException();
    await this.db.query(
      `UPDATE integration_settings SET enabled = COALESCE($2, enabled), events = COALESCE($3, events),
              config = COALESCE($4::jsonb, config), updated_by = $5, updated_at = NOW() WHERE key = $1`,
      [key, b.enabled ?? null, b.events ?? null, b.config ? JSON.stringify(b.config) : null, u.sub]);
    await audit(this.db, null, u.sub, 'integration.update', 'integration', key, before, b, req.ip);
    return { ok: true };
  }
}
