import { Body, ConflictException, Controller, Get, NotFoundException, Param, ParseIntPipe, ParseUUIDPipe, Post, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import type { AuthUser } from '../../common/auth/auth.types';
import { can } from '../../common/auth/permissions';
import { CurrentUser, Perm } from '../../common/auth/decorators';
import { DatabaseService } from '../../database/database.service';
import { OrdersService } from '../orders/orders.service';
import { RealtimeService } from '../realtime/realtime.service';
import { t as tt } from '../../common/i18n';

const Note = z.object({ body: z.string().trim().min(2).max(1000), escalate: z.boolean().default(false) });
const Cancel = z.object({ reason: z.string().trim().min(3).max(300) });
/** What the call center may cancel by itself: nothing has left the shop yet. Later stages go to an admin. */
const SUPPORT_CANCELLABLE = ['pending_payment', 'placed', 'accepted', 'ready_for_pickup'];

/** Order desk for back office and call center: notes, escalations to admin, cancel. Every action is audited. */
@Controller('admin')
export class OrderDeskController {
  constructor(private db: DatabaseService, private orders: OrdersService, private rt: RealtimeService) {}

  @Perm('orders.view') @Get('orders/:id/notes')
  async notes(@Param('id', ParseUUIDPipe) id: string) {
    const r = await this.db.query(
      `SELECT n.id::text, n.kind, n.body, n.created_at, n.resolved_at, u.full_name AS author, u.role AS author_role
       FROM order_notes n LEFT JOIN users u ON u.id = n.author_user_id WHERE n.order_id = $1 ORDER BY n.id`, [id]);
    return r.rows;
  }

  @Perm('orders.act') @Post('orders/:id/notes')
  async addNote(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const n = Note.parse(b);
    const o = await this.db.one(`SELECT id, city_id, order_number FROM orders WHERE id = $1`, [id]);
    if (!o) throw new NotFoundException();
    const row = await this.db.tx(async (c) => {
      const r = await this.db.one(
        `INSERT INTO order_notes (order_id, author_user_id, kind, body) VALUES ($1,$2,$3,$4) RETURNING id::text, kind, created_at`,
        [id, u.sub, n.escalate ? 'escalation' : 'note', n.body], c);
      await this.audit(c, u.sub, n.escalate ? 'order.escalate' : 'order.note', id, { note: n.body.slice(0, 200) }, req.ip);
      return r;
    });
    if (n.escalate) this.rt.emit(`admin:city:${o.city_id}`, 'admin.escalation', { orderId: id, orderNumber: o.order_number, body: n.body.slice(0, 120) });
    return row;
  }

  /** Open escalations (call center -> admin), oldest first. */
  @Perm('orders.view') @Get('cities/:cityId/escalations')
  async escalations(@Param('cityId', ParseIntPipe) cityId: number) {
    const r = await this.db.query(
      `SELECT n.id::text, n.body, n.created_at, o.id AS order_id, o.order_number, o.status, u.full_name AS author
       FROM order_notes n JOIN orders o ON o.id = n.order_id LEFT JOIN users u ON u.id = n.author_user_id
       WHERE n.kind = 'escalation' AND n.resolved_at IS NULL AND o.city_id = $1 ORDER BY n.id LIMIT 100`, [cityId]);
    return r.rows;
  }

  @Perm('kyc.decide') @Post('escalations/:noteId/resolve')
  async resolve(@Param('noteId', ParseIntPipe) noteId: number, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const r = await this.db.one(`UPDATE order_notes SET resolved_at = NOW() WHERE id = $1 AND kind = 'escalation' AND resolved_at IS NULL RETURNING order_id`, [noteId]);
    if (!r) throw new NotFoundException();
    await this.audit(null, u.sub, 'order.escalation_resolved', r.order_id, { noteId }, req.ip);
    return { ok: true };
  }

  @Perm('orders.act') @Post('orders/:id/cancel')
  async cancel(@Param('id', ParseUUIDPipe) id: string, @Body() b: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const { reason } = Cancel.parse(b);
    const o = await this.db.one(`SELECT status, rider_id FROM orders WHERE id = $1`, [id]);
    if (!o) throw new NotFoundException();
    // Call center / back office: only before the rider has the parcel. Admins: whatever the order flow allows.
    if (!can(u, 'kyc.decide') && !SUPPORT_CANCELLABLE.includes(o.status)) {
      throw new ConflictException(tt('The order has already left the shop. Escalate to admin.', 'آرڈر دکان سے نکل چکا ہے۔ ایڈمن کو بھیجیں۔'));
    }
    await this.db.tx(async (c) => {
      await this.orders.transition(id, 'cancelled', u.sub, `Staff: ${reason}`, c);
      await this.db.query(`UPDATE dispatch_offers SET status = 'cancelled' WHERE order_id = $1 AND status = 'offered'`, [id], c);
      if (o.rider_id) await this.db.query(`UPDATE riders SET is_busy = FALSE WHERE id = $1`, [o.rider_id], c);
      await this.db.query(`INSERT INTO order_notes (order_id, author_user_id, kind, body) VALUES ($1,$2,'cancel',$3)`, [id, u.sub, reason], c);
      await this.audit(c, u.sub, 'order.cancel', id, { from: o.status, reason }, req.ip);
    });
    return { ok: true };
  }

  private audit(c: import('pg').PoolClient | null, actor: string, action: string, id: string, after: unknown, ip?: string) {
    return this.db.query(
      `INSERT INTO audit_logs (actor_user_id, action, entity_type, entity_id, after, ip) VALUES ($1,$2,'order',$3,$4,$5::inet)`,
      [actor, action, id, after, ip ?? null], c ?? undefined);
  }
}
