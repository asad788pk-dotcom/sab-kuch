import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpException, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import type { AuthUser } from '../../common/auth/auth.types';
import { can, STAFF_ROLE_LIST } from '../../common/auth/permissions';
import { CurrentUser, Perm, Public, Roles } from '../../common/auth/decorators';
import { DatabaseService } from '../../database/database.service';
import { OutboxService } from './outbox.service';
import { audit } from './util';
import { t as tt, tSql } from '../../common/i18n';

const CATEGORIES = ['late', 'wrong_item', 'missing_item', 'damaged', 'payment', 'refund', 'rider',
  'business', 'app_problem', 'account', 'suggestion', 'other'] as const;
const PRIORITIES = ['low', 'normal', 'high', 'urgent'] as const;
const STATUSES = ['open', 'in_progress', 'waiting', 'resolved', 'closed'] as const;
/** Answer-by time for each priority (hours). */
const SLA_HOURS: Record<(typeof PRIORITIES)[number], number> = { urgent: 1, high: 4, normal: 24, low: 72 };
const OPEN = `('open','in_progress','waiting')`;

const text = (max: number) => z.string().trim().min(1).max(max);

/**
 * Complaints (call center / service center).
 * Staff: every ticket, internal notes, assignment, answer-by times.
 * Customers, riders and businesses: open a complaint from their app about their own order and follow the replies.
 * Nobody's phone number goes to the other side: the company talks to each party itself.
 */
@Controller()
export class TicketsController {
  constructor(private db: DatabaseService, private outbox: OutboxService) {}

  // ---------------------------------------------------------------- staff
  @Perm('tickets.view') @Get('admin/tickets')
  async list(@CurrentUser() u: AuthUser, @Query('status') status?: string, @Query('mine') mine?: string,
             @Query('q') q?: string, @Query('party') party?: string) {
    const where: string[] = [];
    const p: unknown[] = [];
    if (status === 'open') where.push(`t.status IN ${OPEN}`);
    else if (status === 'late') where.push(`t.status IN ${OPEN} AND t.due_at < NOW()`);
    else if (status && (STATUSES as readonly string[]).includes(status)) { p.push(status); where.push(`t.status = $${p.length}`); }
    if (mine === '1') { p.push(u.sub); where.push(`t.assigned_to = $${p.length}`); }
    if (party && ['customer', 'rider', 'business', 'staff', 'other'].includes(party)) { p.push(party); where.push(`t.party = $${p.length}`); }
    if (q && q.trim()) {
      p.push(`%${q.trim().slice(0, 40).replace(/[%_\\]/g, (m) => '\\' + m)}%`);
      where.push(`(t.ticket_number ILIKE $${p.length} OR t.subject ILIKE $${p.length} OR o.order_number ILIKE $${p.length} OR sb.booking_number ILIKE $${p.length})`);
    }
    const r = await this.db.query(
      `SELECT t.id, t.ticket_number, t.channel, t.party, t.category, t.priority, t.status, t.subject, t.due_at, t.created_at,
              t.first_reply_at, t.resolved_at, (t.status IN ${OPEN} AND t.due_at < NOW()) AS late,
              o.order_number, sb.booking_number, COALESCE(pu.full_name, t.caller_name) AS person, au.full_name AS assigned_name
       FROM support_tickets t
       LEFT JOIN orders o ON o.id = t.order_id LEFT JOIN service_bookings sb ON sb.id = t.booking_id
       LEFT JOIN users pu ON pu.id = t.user_id LEFT JOIN users au ON au.id = t.assigned_to
       ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
       ORDER BY (t.status IN ${OPEN}) DESC, t.due_at LIMIT 300`, p);
    const counts = await this.db.one(
      `SELECT count(*) FILTER (WHERE status IN ${OPEN})::int AS open,
              count(*) FILTER (WHERE status IN ${OPEN} AND due_at < NOW())::int AS late,
              count(*) FILTER (WHERE status IN ${OPEN} AND assigned_to IS NULL)::int AS unassigned,
              count(*) FILTER (WHERE resolved_at >= date_trunc('day', NOW() AT TIME ZONE 'Asia/Karachi') AT TIME ZONE 'Asia/Karachi')::int AS resolved_today
       FROM support_tickets`);
    const staff = await this.db.query(
      `SELECT id, full_name, role FROM users WHERE role = ANY($1::user_role[]) AND is_active ORDER BY full_name`, [STAFF_ROLE_LIST]);
    return { tickets: r.rows, counts, staff: staff.rows, categories: CATEGORIES, priorities: PRIORITIES, statuses: STATUSES };
  }

  @Perm('tickets.act') @Post('admin/tickets')
  async create(@Body() raw: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const b = z.object({
      channel: z.enum(['call', 'app', 'whatsapp', 'email', 'facebook', 'walk_in', 'other']).default('call'),
      party: z.enum(['customer', 'rider', 'business', 'staff', 'other']).default('customer'),
      orderNumber: z.string().trim().max(30).optional(),
      callerName: z.string().trim().max(80).optional(),
      callerPhone: z.string().trim().regex(/^[0-9+ -]{7,20}$/).optional(),
      category: z.enum(CATEGORIES).default('other'),
      priority: z.enum(PRIORITIES).default('normal'),
      subject: text(160),
      description: text(3000),
      assignToMe: z.boolean().optional(),
    }).parse(raw);
    return this.db.tx(async (c) => {
      const link = b.orderNumber ? await this.findByNumber(b.orderNumber, c) : null;
      if (b.orderNumber && !link) throw new BadRequestException(tt('This order / booking number was not found.', 'یہ آرڈر / بکنگ نمبر نہیں ملا۔'));
      let userId: string | null = null;
      if (link) {
        userId = b.party === 'customer' ? link.customer_id
          : b.party === 'rider' ? link.rider_user_id
          : b.party === 'business' ? null : null;
      }
      const t = await this.insert(c, {
        channel: b.channel, party: b.party, userId, callerName: b.callerName ?? null, callerPhone: b.callerPhone ?? null,
        link, category: b.category, priority: b.priority, subject: b.subject, description: b.description,
        assignedTo: b.assignToMe ? u.sub : null, createdBy: u.sub,
      });
      await audit(this.db, c, u.sub, 'ticket.create', 'ticket', t.id, null, { number: t.ticket_number }, req.ip);
      return t;
    });
  }

  @Perm('tickets.view') @Get('admin/tickets/:id')
  async get(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    const t = await this.db.one(
      `SELECT t.*, o.order_number, o.status AS order_status, sb.booking_number, sb.status AS booking_status,
              pu.full_name AS person_name, pu.phone AS person_phone, s.store_name, ru.full_name AS rider_name,
              au.full_name AS assigned_name, cu.full_name AS created_by_name,
              (t.status IN ${OPEN} AND t.due_at < NOW()) AS late
       FROM support_tickets t
       LEFT JOIN orders o ON o.id = t.order_id LEFT JOIN service_bookings sb ON sb.id = t.booking_id
       LEFT JOIN users pu ON pu.id = t.user_id LEFT JOIN stores s ON s.id = t.store_id
       LEFT JOIN riders r ON r.id = t.rider_id LEFT JOIN users ru ON ru.id = r.user_id
       LEFT JOIN users au ON au.id = t.assigned_to LEFT JOIN users cu ON cu.id = t.created_by
       WHERE t.id = $1`, [id]);
    if (!t) throw new NotFoundException();
    const ev = await this.db.query(
      `SELECT e.id, e.kind, e.body, e.internal, e.created_at, u.full_name AS by_name, u.role AS by_role
       FROM ticket_events e LEFT JOIN users u ON u.id = e.actor_user_id WHERE e.ticket_id = $1 ORDER BY e.id`, [id]);
    return { ...t, events: ev.rows, canAct: can(u, 'tickets.act') };
  }

  @Perm('tickets.act') @Patch('admin/tickets/:id')
  async update(@Param('id', ParseUUIDPipe) id: string, @Body() raw: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const b = z.object({
      status: z.enum(STATUSES).optional(),
      priority: z.enum(PRIORITIES).optional(),
      assignedTo: z.string().uuid().nullable().optional(),
      category: z.enum(CATEGORIES).optional(),
      resolution: z.string().trim().max(2000).optional(),
    }).parse(raw);
    return this.db.tx(async (c) => {
      const t = await this.db.one(`SELECT * FROM support_tickets WHERE id = $1 FOR UPDATE`, [id], c);
      if (!t) throw new NotFoundException();
      const sets: string[] = [];
      const p: unknown[] = [id];
      const ev: { kind: string; body: string }[] = [];
      if (b.status && b.status !== t.status) {
        if ((b.status === 'resolved' || b.status === 'closed') && !(b.resolution || t.resolution)) {
          throw new BadRequestException(tt('Before closing, write how the problem was solved.', 'حل کرنے سے پہلے لکھیں کہ مسئلہ کیسے حل ہوا۔'));
        }
        p.push(b.status); sets.push(`status = $${p.length}`);
        if (b.status === 'resolved' || b.status === 'closed') sets.push(`resolved_at = COALESCE(resolved_at, NOW())`);
        else sets.push(`resolved_at = NULL`);
        ev.push({ kind: 'status', body: `${t.status} -> ${b.status}` });
      }
      if (b.resolution !== undefined) { p.push(b.resolution || null); sets.push(`resolution = $${p.length}`); }
      if (b.priority && b.priority !== t.priority) {
        p.push(b.priority); sets.push(`priority = $${p.length}`);
        sets.push(`due_at = created_at + make_interval(hours => ${SLA_HOURS[b.priority]})`);
        ev.push({ kind: 'priority', body: `${t.priority} -> ${b.priority}` });
      }
      if (b.category) { p.push(b.category); sets.push(`category = $${p.length}`); }
      if (b.assignedTo !== undefined && b.assignedTo !== t.assigned_to) {
        let name = tt('nobody', 'کوئی نہیں');
        if (b.assignedTo) {
          const s = await this.db.one(`SELECT full_name FROM users WHERE id = $1 AND role = ANY($2::user_role[]) AND is_active`,
            [b.assignedTo, STAFF_ROLE_LIST], c);
          if (!s) throw new BadRequestException(tt('This staff member was not found.', 'یہ اسٹاف ممبر نہیں ملا۔'));
          name = s.full_name ?? 'staff';
        }
        p.push(b.assignedTo); sets.push(`assigned_to = $${p.length}`);
        ev.push({ kind: 'assign', body: name });
      }
      if (!sets.length) return { ok: true };
      await this.db.query(`UPDATE support_tickets SET ${sets.join(', ')}, updated_at = NOW() WHERE id = $1`, p, c);
      for (const e of ev) {
        await this.db.query(`INSERT INTO ticket_events (ticket_id, actor_user_id, kind, body, internal) VALUES ($1,$2,$3,$4,TRUE)`,
          [id, u.sub, e.kind, e.body], c);
      }
      if (b.status === 'resolved' && t.status !== 'resolved') {
        await this.outbox.emit(c, 'ticket.resolved', { ticket: t.ticket_number, party: t.party });
      }
      await audit(this.db, c, u.sub, 'ticket.update', 'ticket', id,
        { status: t.status, priority: t.priority, assigned_to: t.assigned_to }, b, req.ip);
      return { ok: true };
    });
  }

  /** A reply goes to the person who complained (in their app); a note is for staff only. */
  @Perm('tickets.act') @Post('admin/tickets/:id/events')
  async addEvent(@Param('id', ParseUUIDPipe) id: string, @Body() raw: unknown, @CurrentUser() u: AuthUser) {
    const b = z.object({ body: text(2000), internal: z.boolean().default(true) }).parse(raw);
    return this.db.tx(async (c) => {
      const t = await this.db.one(`SELECT id, status FROM support_tickets WHERE id = $1 FOR UPDATE`, [id], c);
      if (!t) throw new NotFoundException();
      await this.db.query(`INSERT INTO ticket_events (ticket_id, actor_user_id, kind, body, internal) VALUES ($1,$2,$3,$4,$5)`,
        [id, u.sub, b.internal ? 'note' : 'reply', b.body, b.internal], c);
      await this.db.query(
        `UPDATE support_tickets SET updated_at = NOW(),
                first_reply_at = CASE WHEN $2 THEN first_reply_at ELSE COALESCE(first_reply_at, NOW()) END,
                status = CASE WHEN status = 'open' THEN 'in_progress' ELSE status END
         WHERE id = $1`, [id, b.internal], c);
      return { ok: true };
    });
  }

  /**
   * The call center needs to call people back without anybody seeing numbers in the screens.
   * This shows one number for one ticket, once, and writes who looked in the audit log.
   */
  @Perm('tickets.act') @Post('admin/tickets/:id/dial')
  async dial(@Param('id', ParseUUIDPipe) id: string, @Body() raw: unknown, @CurrentUser() u: AuthUser, @Req() req: Request) {
    const b = z.object({ who: z.enum(['person', 'customer', 'rider', 'business']) }).parse(raw);
    const t = await this.db.one(
      `SELECT t.id, t.ticket_number, t.caller_phone, pu.phone AS person,
              COALESCE(cu.phone, bcu.phone) AS customer, ru.phone AS rider, s.phone AS business
       FROM support_tickets t
       LEFT JOIN users pu ON pu.id = t.user_id
       LEFT JOIN orders o ON o.id = t.order_id LEFT JOIN users cu ON cu.id = o.customer_id
       LEFT JOIN service_bookings sb ON sb.id = t.booking_id LEFT JOIN users bcu ON bcu.id = sb.customer_id
       LEFT JOIN riders r ON r.id = t.rider_id LEFT JOIN users ru ON ru.id = r.user_id
       LEFT JOIN stores s ON s.id = t.store_id
       WHERE t.id = $1`, [id]);
    if (!t) throw new NotFoundException();
    const n: string | null = b.who === 'person' ? (t.person ?? t.caller_phone) : t[b.who];
    if (!n) throw new BadRequestException(tt('No number is available for this.', 'اس کے لیے نمبر موجود نہیں۔'));
    await audit(this.db, null, u.sub, 'ticket.dial', 'ticket', id, null, { who: b.who, ticket: t.ticket_number }, req.ip);
    // "dial" (not "phone") so the call-center mask lets this one number through.
    return { dial: n };
  }

  // ---------------------------------------------------------------- apps (customer / rider / business)
  /** Company helpline shown in every app. Set SUPPORT_PHONE in .env. */
  @Public() @Get('support/contact')
  contact() {
    return { helpline: process.env.SUPPORT_PHONE || null, whatsapp: process.env.SUPPORT_WHATSAPP || null, hours: process.env.SUPPORT_HOURS || '9am - 11pm' };
  }

  @Roles('customer', 'rider', 'vendor') @Post('support/tickets')
  async open(@Body() raw: unknown, @CurrentUser() u: AuthUser) {
    const b = z.object({
      orderNumber: z.string().trim().max(30).optional(),
      category: z.enum(CATEGORIES).default('other'),
      subject: text(160),
      description: text(2000),
    }).parse(raw);
    return this.db.tx(async (c) => {
      const lim = await this.db.one(
        `SELECT count(*) FILTER (WHERE status IN ${OPEN})::int AS open,
                count(*) FILTER (WHERE created_at > NOW() - INTERVAL '1 day')::int AS today
         FROM support_tickets WHERE created_by = $1`, [u.sub], c);
      if (lim.open >= 5 || lim.today >= 10) {
        throw new HttpException(tt('Your earlier complaints are still open. Wait a little or call the helpline.', 'آپ کی پہلی شکایات ابھی کھلی ہیں۔ تھوڑا انتظار کریں یا ہیلپ لائن پر کال کریں۔'), 429);
      }
      const link = b.orderNumber ? await this.findByNumber(b.orderNumber, c) : null;
      if (b.orderNumber) {
        // Only your own order / job: never someone else's (no guessing other people's numbers).
        const mine = link && (
          (u.role === 'customer' && link.customer_id === u.sub) ||
          (u.role === 'rider' && link.rider_id && link.rider_id === u.riderId) ||
          (u.role === 'vendor' && link.store_id && (u.storeIds ?? []).includes(link.store_id)));
        if (!mine) throw new BadRequestException(tt('This order number was not found in your account.', 'یہ آرڈر نمبر آپ کے اکاؤنٹ میں نہیں ملا۔'));
      }
      const party = u.role === 'customer' ? 'customer' : u.role === 'rider' ? 'rider' : 'business';
      const urgent = ['payment', 'damaged', 'wrong_item', 'missing_item'].includes(b.category);
      const t = await this.insert(c, {
        channel: 'app', party, userId: u.sub, callerName: null, callerPhone: null, link,
        category: b.category, priority: urgent ? 'high' : 'normal', subject: b.subject, description: b.description,
        assignedTo: null, createdBy: u.sub,
        storeId: party === 'business' ? (link?.store_id ?? u.storeIds?.[0] ?? null) : undefined,
        riderId: party === 'rider' ? (u.riderId ?? null) : undefined,
      });
      return { id: t.id, ticketNumber: t.ticket_number, dueAt: t.due_at };
    });
  }

  @Roles('customer', 'rider', 'vendor') @Get('support/tickets/mine')
  async mine(@CurrentUser() u: AuthUser) {
    const r = await this.db.query(
      `SELECT t.id, t.ticket_number, t.category, t.status, t.subject, t.created_at, t.resolved_at, t.resolution,
              o.order_number, sb.booking_number
       FROM support_tickets t LEFT JOIN orders o ON o.id = t.order_id LEFT JOIN service_bookings sb ON sb.id = t.booking_id
       WHERE t.created_by = $1 ORDER BY t.created_at DESC LIMIT 50`, [u.sub]);
    return r.rows;
  }

  @Roles('customer', 'rider', 'vendor') @Get('support/tickets/:id')
  async myOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    const t = await this.db.one(
      `SELECT t.id, t.ticket_number, t.category, t.status, t.subject, t.description, t.created_at, t.resolved_at, t.resolution,
              o.order_number, sb.booking_number
       FROM support_tickets t LEFT JOIN orders o ON o.id = t.order_id LEFT JOIN service_bookings sb ON sb.id = t.booking_id
       WHERE t.id = $1 AND t.created_by = $2`, [id, u.sub]);
    if (!t) throw new NotFoundException();
    // Staff names and internal notes stay inside the company.
    const ev = await this.db.query(
      `SELECT e.kind, e.body, e.created_at, CASE WHEN e.actor_user_id = $2 THEN ${tSql('you', 'آپ')} ELSE 'SAB KUCH' END AS by
       FROM ticket_events e WHERE e.ticket_id = $1 AND NOT e.internal AND e.kind IN ('created','reply') ORDER BY e.id`, [id, u.sub]);
    return { ...t, messages: ev.rows };
  }

  @Roles('customer', 'rider', 'vendor') @Post('support/tickets/:id/reply')
  async myReply(@Param('id', ParseUUIDPipe) id: string, @Body() raw: unknown, @CurrentUser() u: AuthUser) {
    const b = z.object({ body: text(1000) }).parse(raw);
    return this.db.tx(async (c) => {
      const t = await this.db.one(`SELECT id, status FROM support_tickets WHERE id = $1 AND created_by = $2 FOR UPDATE`, [id, u.sub], c);
      if (!t) throw new NotFoundException();
      if (t.status === 'closed') throw new ForbiddenException(tt('This complaint is closed. Write a new complaint.', 'یہ شکایت بند ہو چکی ہے۔ نئی شکایت لکھیں۔'));
      const n = await this.db.one(`SELECT count(*)::int AS n FROM ticket_events WHERE ticket_id = $1 AND actor_user_id = $2`, [id, u.sub], c);
      if (n.n > 40) throw new HttpException(tt('Too many messages. Call the helpline.', 'بہت زیادہ پیغام۔ ہیلپ لائن پر کال کریں۔'), 429);
      await this.db.query(`INSERT INTO ticket_events (ticket_id, actor_user_id, kind, body, internal) VALUES ($1,$2,'reply',$3,FALSE)`,
        [id, u.sub, b.body], c);
      await this.db.query(
        `UPDATE support_tickets SET updated_at = NOW(), status = CASE WHEN status IN ('waiting','resolved') THEN 'open' ELSE status END,
                resolved_at = CASE WHEN status = 'resolved' THEN NULL ELSE resolved_at END WHERE id = $1`, [id], c);
      return { ok: true };
    });
  }

  // ---------------------------------------------------------------- helpers
  private async findByNumber(num: string, c: any) {
    const n = num.trim().toUpperCase();
    return this.db.one(
      `SELECT 'order' AS kind, o.id, o.customer_id, o.store_id, o.rider_id, r.user_id AS rider_user_id
       FROM orders o LEFT JOIN riders r ON r.id = o.rider_id WHERE o.order_number = $1
       UNION ALL
       SELECT 'booking', b.id, b.customer_id, b.store_id, NULL, NULL FROM service_bookings b WHERE b.booking_number = $1
       LIMIT 1`, [n], c);
  }

  private async insert(c: any, t: {
    channel: string; party: string; userId: string | null; callerName: string | null; callerPhone: string | null;
    link: any; category: string; priority: (typeof PRIORITIES)[number]; subject: string; description: string;
    assignedTo: string | null; createdBy: string; storeId?: string | null; riderId?: string | null;
  }) {
    const row = await this.db.one(
      `INSERT INTO support_tickets (ticket_number, channel, party, user_id, caller_name, caller_phone, order_id, booking_id,
                                    store_id, rider_id, category, priority, subject, description, assigned_to, due_at, created_by)
       VALUES (next_ticket_number(), $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14, NOW() + make_interval(hours => $15::int), $16)
       RETURNING id, ticket_number, due_at`,
      [t.channel, t.party, t.userId, t.callerName, t.callerPhone,
       t.link?.kind === 'order' ? t.link.id : null, t.link?.kind === 'booking' ? t.link.id : null,
       t.storeId !== undefined ? t.storeId : (t.link?.store_id ?? null),
       t.riderId !== undefined ? t.riderId : (t.link?.rider_id ?? null),
       t.category, t.priority, t.subject, t.description, t.assignedTo, SLA_HOURS[t.priority], t.createdBy], c);
    await this.db.query(`INSERT INTO ticket_events (ticket_id, actor_user_id, kind, body, internal) VALUES ($1,$2,'created',$3,FALSE)`,
      [row.id, t.createdBy, t.description], c);
    await this.outbox.emit(c, 'ticket.created', { ticket: row.ticket_number, party: t.party, category: t.category, priority: t.priority });
    return row;
  }
}
