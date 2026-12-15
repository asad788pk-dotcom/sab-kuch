import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Perm, Public } from '../../common/auth/decorators';
import { DatabaseService } from '../../database/database.service';
import { t as tt } from '../../common/i18n';

const text = (max: number) => z.string().trim().min(1).max(max);
const NewFeedback = z.object({
  name: text(80),
  contact: z.string().trim().max(40).optional().default(''),
  app: z.enum(['customer', 'rider', 'pharmacy', 'admin', 'other']),
  severity: z.enum(['stop', 'wrong', 'small']),
  device: z.string().trim().max(80).optional().default(''),
  whatDid: text(2000),
  whatHappened: text(2000),
});
const Update = z.object({
  status: z.enum(['new', 'seen', 'fixed', 'not_a_bug']).optional(),
  note: z.string().trim().max(1000).optional(),
});

/**
 * Tester problem reports. Anyone may send one (no login: testers report even when they can't log in);
 * main.ts limits how many per network address. Staff read and close them in the admin panel.
 */
@Controller()
export class FeedbackController {
  constructor(private db: DatabaseService) {}

  @Public() @Post('feedback')
  async create(@Body() body: unknown, @Req() req: Request) {
    const f = NewFeedback.parse(body);
    const r = await this.db.one<{ id: number }>(
      `INSERT INTO tester_feedback (tester_name, contact, app, severity, device, what_did, what_happened, ip)
       VALUES ($1, NULLIF($2, ''), $3, $4, NULLIF($5, ''), $6, $7, $8::inet) RETURNING id`,
      [f.name, f.contact, f.app, f.severity, f.device, f.whatDid, f.whatHappened, req.ip?.replace(/^::ffff:/, '') ?? null]);
    return { id: r!.id, message: tt('Thank you! Your message has reached us.', 'شکریہ! آپ کی بات پہنچ گئی۔') };
  }

  @Perm('audit.view') @Get('admin/feedback')
  async list(@Query('status') status?: string) {
    const r = await this.db.query(
      `SELECT id, tester_name, contact, app, severity, device, what_did, what_happened, status, owner_note, created_at
       FROM tester_feedback WHERE ($1::text IS NULL OR status = $1) ORDER BY created_at DESC LIMIT 300`,
      [status && ['new', 'seen', 'fixed', 'not_a_bug'].includes(status) ? status : null]);
    const counts = await this.db.query(`SELECT status, count(*)::int AS n FROM tester_feedback GROUP BY status`);
    return { rows: r.rows, counts: Object.fromEntries(counts.rows.map((c) => [c.status, c.n])) };
  }

  @Perm('audit.view') @Patch('admin/feedback/:id')
  async update(@Param('id', ParseIntPipe) id: number, @Body() body: unknown, @CurrentUser() u: AuthUser) {
    const b = Update.parse(body);
    const row = await this.db.one(
      `UPDATE tester_feedback SET status = COALESCE($2, status), owner_note = COALESCE($3, owner_note), updated_at = NOW()
       WHERE id = $1 RETURNING id, status, owner_note`, [id, b.status ?? null, b.note ?? null]);
    if (row) {
      await this.db.query(
        `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, after) VALUES ($1, 'feedback.update', 'tester_feedback', $2, $3)`,
        [u.sub, String(id), JSON.stringify(row)]);
    }
    return row ?? { id, missing: true };
  }
}
