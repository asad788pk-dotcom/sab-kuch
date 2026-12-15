import {
  BadRequestException, Body, Controller, ForbiddenException, Get, HttpException, HttpStatus, NotFoundException, Param,
  ParseUUIDPipe, Post, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { assertStoreAccess } from '../../common/auth/auth.guard';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Perm, Roles } from '../../common/auth/decorators';
import { DatabaseService } from '../../database/database.service';
import { BookingsService } from '../platform/bookings.service';
import { RealtimeService } from '../realtime/realtime.service';
import { StorageService } from '../storage/storage.service';
import { t as tt } from '../../common/i18n';

type Topic = 'booking' | 'order' | 'shop';
type Side = 'customer' | 'store' | 'office';
const TOPICS: Topic[] = ['booking', 'order', 'shop'];
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'];
export const MAX_PHOTO = 8 * 1024 * 1024;

/** One conversation as one side sees it. storeId = the business the messages are between (null: not yet). */
interface Thread {
  topic: Topic; topicId: string; customerId: string; storeId: string | null;
  /** Business side reading a job it has only been offered: sees the customer's photos, can't write yet. */
  readOnly?: boolean;
  title: string; subtitle?: string | null;
}

/**
 * Photos and text between a customer and a business ("tasveer bhejein"), about:
 *   booking : a service job (plumber, electrician ...). Before a provider takes it, the customer's photos are
 *             shown to every provider that is offered the job, so he knows what he is going to.
 *   order   : an order from a shop or pharmacy ("yeh wala chahiye", "dabba toota hua aaya").
 *   shop    : a question to a shop before ordering ("yeh cheez aap ke paas hai?" with a picture from the internet).
 * Each message can carry text, one photo (camera / gallery / a saved internet picture) and an internet link.
 *   customer : GET/POST /chat/:topic/:id          (shop: id = the shop's id)
 *   business : GET      /partner/:storeId/chats    (the list, newest first, with unread counts)
 *              GET/POST /partner/:storeId/chat/:topic/:id   (shop: id = the thread id from the list)
 *   office   : GET      /admin/chat/:topic/:id     (to settle a complaint; read only)
 * POST is multipart/form-data: body (text), photo (file) and/or link (http/https address).
 * Privacy stays as everywhere: the customer sees "Plumber #4F2A", the business the customer's first name.
 */
@Controller()
export class PhotoChatController {
  constructor(private db: DatabaseService, private rt: RealtimeService, private storage: StorageService,
              private bookings: BookingsService) {}

  // ------------------------------------------------------------------ customer
  @Roles('customer') @Get('chat/:topic/:id')
  async customerRead(@Param('topic') topic: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    const t = await this.forCustomer(topicOf(topic), id, u.sub, false);
    if (!t) return { thread: { topic, title: await this.shopTitle(id), canSend: true }, messages: [] };   // shop question not asked yet
    return { thread: this.head(t, true), messages: await this.list(t, 'customer') };
  }

  @Roles('customer') @Post('chat/:topic/:id')
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: MAX_PHOTO } }))
  async customerSend(@Param('topic') topic: string, @Param('id', ParseUUIDPipe) id: string, @Body() b: Payload,
                     @UploadedFile() photo: Express.Multer.File | undefined, @CurrentUser() u: AuthUser) {
    const t = (await this.forCustomer(topicOf(topic), id, u.sub, true))!;
    return this.send(t, 'customer', u.sub, b, photo);
  }

  // ------------------------------------------------------------------ business (partner panel)
  @Roles('vendor') @Get('partner/:storeId/chats')
  async inbox(@Param('storeId', ParseUUIDPipe) storeId: string, @CurrentUser() u: AuthUser) {
    assertStoreAccess(u, storeId);
    const r = await this.db.query(
      `WITH threads AS (
         SELECT 'shop'::text AS topic, sc.id AS topic_id, sc.customer_id, NULL::text AS number FROM shop_chats sc WHERE sc.store_id = $1
         UNION
         SELECT 'order', o.id, o.customer_id, o.order_number FROM orders o
          WHERE o.store_id = $1 AND EXISTS (SELECT 1 FROM chat_messages m WHERE m.topic = 'order' AND m.topic_id = o.id)
         UNION
         SELECT 'booking', b.id, b.customer_id, b.booking_number FROM service_bookings b
          WHERE b.store_id = $1 AND EXISTS (SELECT 1 FROM chat_messages m WHERE m.topic = 'booking' AND m.topic_id = b.id)
       )
       SELECT t.topic, t.topic_id AS id, t.number, split_part(COALESCE(cu.full_name, 'Customer'), ' ', 1) AS customer_name,
              last.body AS last_body, (last.image_key IS NOT NULL) AS last_is_photo, last.sender AS last_sender, last.created_at AS last_at,
              (SELECT count(*)::int FROM chat_messages m WHERE m.topic = t.topic AND m.topic_id = t.topic_id
                 AND m.sender = 'customer' AND m.read_at IS NULL AND (m.store_id IS NULL OR m.store_id = $1)) AS unread
       FROM threads t JOIN users cu ON cu.id = t.customer_id
       JOIN LATERAL (SELECT body, image_key, sender, created_at FROM chat_messages m
                     WHERE m.topic = t.topic AND m.topic_id = t.topic_id AND (m.store_id IS NULL OR m.store_id = $1)
                     ORDER BY m.id DESC LIMIT 1) last ON TRUE
       ORDER BY last.created_at DESC LIMIT 100`, [storeId]);
    return r.rows;
  }

  @Roles('vendor') @Get('partner/:storeId/chat/:topic/:id')
  async storeRead(@Param('storeId', ParseUUIDPipe) storeId: string, @Param('topic') topic: string,
                  @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    assertStoreAccess(u, storeId);
    const t = await this.forStore(topicOf(topic), id, storeId);
    return { thread: this.head(t, false), messages: await this.list(t, 'store') };
  }

  @Roles('vendor') @Post('partner/:storeId/chat/:topic/:id')
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: MAX_PHOTO } }))
  async storeSend(@Param('storeId', ParseUUIDPipe) storeId: string, @Param('topic') topic: string, @Param('id', ParseUUIDPipe) id: string,
                  @Body() b: Payload, @UploadedFile() photo: Express.Multer.File | undefined, @CurrentUser() u: AuthUser) {
    assertStoreAccess(u, storeId);
    const t = await this.forStore(topicOf(topic), id, storeId);
    if (t.readOnly) throw new ForbiddenException(tt('Accept the job first, then you can reply to the customer.', 'پہلے کام قبول کریں، پھر کسٹمر کو جواب دے سکتے ہیں۔'));
    return this.send(t, 'store', u.sub, b, photo);
  }

  // ------------------------------------------------------------------ office (complaints)
  @Perm('orders.view') @Get('admin/chat/:topic/:id')
  async officeRead(@Param('topic') topic: string, @Param('id', ParseUUIDPipe) id: string) {
    const tp = topicOf(topic);
    const r = await this.db.query(
      `SELECT m.id::text, m.sender, m.body, m.image_key, m.link_url, m.created_at, m.store_id
       FROM chat_messages m WHERE m.topic = $1 AND m.topic_id = $2 ORDER BY m.id LIMIT 300`, [tp, id]);
    return Promise.all(r.rows.map((m) => this.out(m)));
  }

  // ------------------------------------------------------------------ who may see what
  private async forCustomer(topic: Topic, id: string, customerId: string, forSend: boolean): Promise<Thread | null> {
    if (topic === 'booking') {
      const b = await this.db.one(
        `SELECT b.customer_id, b.store_id, b.booking_number, b.status, partner_alias(b.store_id) AS alias, v.provider_label
         FROM service_bookings b JOIN verticals v ON v.id = b.vertical_id WHERE b.id = $1`, [id]);
      if (!b || b.customer_id !== customerId) throw new NotFoundException();
      return { topic, topicId: id, customerId, storeId: b.store_id, title: b.store_id ? b.alias : tt(`${b.provider_label || 'Provider'} (nobody has taken it yet)`, `${b.provider_label || 'Provider'} (ابھی کسی نے نہیں لیا)`), subtitle: b.booking_number };
    }
    if (topic === 'order') {
      const o = await this.db.one(
        `SELECT customer_id, store_id, order_number, partner_alias(COALESCE(original_store_id, store_id)) AS alias FROM orders WHERE id = $1`, [id]);
      if (!o || o.customer_id !== customerId) throw new NotFoundException();
      return { topic, topicId: id, customerId, storeId: o.store_id, title: o.alias, subtitle: o.order_number };
    }
    // shop: id is the shop. The thread is made on the first message.
    const s = await this.db.one(`SELECT id, partner_alias(id) AS alias FROM stores WHERE id = $1 AND is_verified`, [id]);
    if (!s) throw new NotFoundException(tt('This shop was not found.', 'یہ دکان نہیں ملی۔'));
    let c = await this.db.one(`SELECT id FROM shop_chats WHERE customer_id = $1 AND store_id = $2`, [customerId, id]);
    if (!c && !forSend) return null;
    c ??= await this.db.one(
      `INSERT INTO shop_chats (customer_id, store_id) VALUES ($1, $2)
       ON CONFLICT (customer_id, store_id) DO UPDATE SET last_message_at = shop_chats.last_message_at RETURNING id`, [customerId, id]);
    return { topic, topicId: c.id, customerId, storeId: id, title: s.alias };
  }

  private async forStore(topic: Topic, id: string, storeId: string): Promise<Thread> {
    if (topic === 'booking') {
      const b = await this.db.one(
        `SELECT b.customer_id, b.store_id, b.booking_number, b.status, split_part(COALESCE(cu.full_name,'Customer'),' ',1) AS who
         FROM service_bookings b JOIN users cu ON cu.id = b.customer_id WHERE b.id = $1`, [id]);
      if (!b) throw new NotFoundException();
      if (b.store_id === storeId) return { topic, topicId: id, customerId: b.customer_id, storeId, title: b.who, subtitle: b.booking_number };
      // Not his job (yet): only a job he is being offered right now, and only to look.
      const offered = !b.store_id && (await this.bookings.openFor(storeId)).some((x: { id: string }) => x.id === id);
      if (!offered) throw new ForbiddenException();
      return { topic, topicId: id, customerId: b.customer_id, storeId: null, readOnly: true, title: b.who, subtitle: b.booking_number };
    }
    if (topic === 'order') {
      const o = await this.db.one(
        `SELECT o.customer_id, o.store_id, o.order_number, split_part(COALESCE(cu.full_name,'Customer'),' ',1) AS who
         FROM orders o JOIN users cu ON cu.id = o.customer_id WHERE o.id = $1`, [id]);
      if (!o) throw new NotFoundException();
      if (o.store_id !== storeId) throw new ForbiddenException();
      return { topic, topicId: id, customerId: o.customer_id, storeId, title: o.who, subtitle: o.order_number };
    }
    const c = await this.db.one(
      `SELECT sc.customer_id, split_part(COALESCE(cu.full_name,'Customer'),' ',1) AS who
       FROM shop_chats sc JOIN users cu ON cu.id = sc.customer_id WHERE sc.id = $1 AND sc.store_id = $2`, [id, storeId]);
    if (!c) throw new NotFoundException();
    return { topic, topicId: id, customerId: c.customer_id, storeId, title: c.who, subtitle: tt('Question (before ordering)', 'سوال (آرڈر سے پہلے)') };
  }

  private async shopTitle(storeId: string) {
    return (await this.db.one(`SELECT partner_alias($1) AS a`, [storeId]))?.a ?? tt('Shop', 'دکان');
  }

  private head(t: Thread, customer: boolean) {
    return { topic: t.topic, id: t.topicId, title: t.title, subtitle: t.subtitle ?? null, canSend: customer || !t.readOnly };
  }

  // ------------------------------------------------------------------ reading and sending
  private async list(t: Thread, reader: Side) {
    // A business sees the customer's messages to it and those sent before any business took the job.
    const mine = reader === 'customer' ? '' : 'AND (m.store_id IS NULL OR m.store_id = $3)';
    const args: unknown[] = [t.topic, t.topicId];
    if (reader !== 'customer') args.push(t.storeId ?? '00000000-0000-0000-0000-000000000000');
    if (!t.readOnly) {
      await this.db.query(
        `UPDATE chat_messages m SET read_at = NOW() WHERE m.topic = $1 AND m.topic_id = $2 AND m.read_at IS NULL
           AND m.sender <> '${reader}' ${mine}`, args);
    }
    const r = await this.db.query(
      `SELECT m.id::text, m.sender, m.body, m.image_key, m.link_url, m.created_at FROM chat_messages m
       WHERE m.topic = $1 AND m.topic_id = $2 ${mine} ORDER BY m.id LIMIT 300`, args);
    return Promise.all(r.rows.map((m) => this.out(m)));
  }

  private async send(t: Thread, sender: Side, userId: string, b: Payload, photo?: Express.Multer.File) {
    const body = String(b?.body ?? '').trim().slice(0, 1000) || null;
    const link = cleanLink(b?.link);
    if (!body && !photo && !link) throw new BadRequestException(tt('Write something, add a picture or a link.', 'کچھ لکھیں، تصویر لگائیں یا لنک ڈالیں۔'));
    // Plenty for a real conversation, too little to flood a shop.
    const recent = await this.db.one(
      `SELECT count(*)::int AS n FROM chat_messages WHERE user_id = $1 AND created_at > NOW() - INTERVAL '1 minute'`, [userId]);
    if (recent.n >= 20) throw new HttpException(tt('Messages are going too fast. Send a little later.', 'بہت تیزی سے پیغام جا رہے ہیں۔ تھوڑی دیر بعد بھیجیں۔'), HttpStatus.TOO_MANY_REQUESTS);
    let imageKey: string | null = null;
    if (photo) {
      const mime = photo.mimetype.split(';')[0].trim();
      if (!PHOTO_TYPES.includes(mime)) throw new BadRequestException(tt('Only pictures (JPG, PNG or WEBP) can be added.', 'صرف تصویر (JPG، PNG یا WEBP) لگ سکتی ہے۔'));
      imageKey = await this.storage.put(`chat-photos/${t.topic}/${t.topicId}`, photo.buffer, mime);
    }
    const m = await this.db.one(
      `INSERT INTO chat_messages (topic, topic_id, customer_id, store_id, sender, user_id, body, image_key, link_url)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id::text, sender, body, image_key, link_url, created_at`,
      [t.topic, t.topicId, t.customerId, t.storeId, sender, userId, body, imageKey, link]);
    if (t.topic === 'shop') await this.db.query(`UPDATE shop_chats SET last_message_at = NOW() WHERE id = $1`, [t.topicId]);
    const message = await this.out(m);
    const ev = { topic: t.topic, topicId: t.topicId, storeId: t.storeId, message };
    this.rt.toUser(t.customerId, 'chat.message', ev);
    if (t.storeId) this.rt.toStore(t.storeId, 'chat.message', ev);
    return message;
  }

  private async out(m: { id: string; sender: Side; body: string | null; image_key: string | null; link_url: string | null; created_at: Date | string }) {
    return {
      id: m.id, sender: m.sender, body: m.body, link_url: m.link_url,
      image_url: m.image_key ? await this.storage.signedUrl(m.image_key, 3600) : null,
      created_at: new Date(m.created_at).toISOString(),
    };
  }
}

interface Payload { body?: string; link?: string }

function topicOf(t: string): Topic {
  if (!TOPICS.includes(t as Topic)) throw new NotFoundException();
  return t as Topic;
}

/** An internet address someone pasted: http(s) only, no passwords inside, shown as a link (never fetched by us). */
export function cleanLink(v: unknown): string | null {
  const s = String(v ?? '').trim();
  if (!s) return null;
  let u: URL;
  try { u = new URL(s); } catch { throw new BadRequestException(tt('Link is not valid (must start with https://).', 'لنک درست نہیں (https:// سے شروع ہونا چاہیے)۔')); }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || s.length > 800) {
    throw new BadRequestException(tt('Link is not valid (must start with https://).', 'لنک درست نہیں (https:// سے شروع ہونا چاہیے)۔'));
  }
  return u.toString();
}
