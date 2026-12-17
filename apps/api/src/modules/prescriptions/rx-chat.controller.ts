import {
  BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, ParseUUIDPipe, Post,
  UploadedFiles, UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor } from '@nestjs/platform-express';
import { assertStoreAccess } from '../../common/auth/auth.guard';
import { assertStoreKind } from '../../common/auth/store-kind';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Roles } from '../../common/auth/decorators';
import { DatabaseService } from '../../database/database.service';
import { RealtimeService } from '../realtime/realtime.service';
import { AUDIO_TYPES, StorageService } from '../storage/storage.service';
import { MAX_PHOTO, PHOTO_TYPES } from '../photos/photo-chat.controller';
import { t as tt } from '../../common/i18n';

type Sender = 'customer' | 'store';
type ChatFiles = { audio?: Express.Multer.File[]; photo?: Express.Multer.File[] } | undefined;
const MAX_AUDIO = 3 * 1024 * 1024; // about 3 minutes of voice

/**
 * Chat about one prescription between the customer and one pharmacy (text and voice messages),
 * e.g. "poora course chahiye ya 3 din ka?". Opens once the pharmacy has accepted the prescription.
 *   customer: GET/POST /prescriptions/:id/chat/:storeId
 *   pharmacy: GET/POST /pharmacy/:storeId/rx-requests/:id/chat
 * POST is multipart/form-data: body (text), audio (file) + audioSec, and/or photo (file: a picture of the box,
 * a skin problem, or one saved from the internet).
 */
@Controller()
export class RxChatController {
  constructor(private db: DatabaseService, private rt: RealtimeService, private storage: StorageService) {}

  @Roles('customer') @Get('prescriptions/:id/chat/:storeId')
  async customerRead(@Param('id', ParseUUIDPipe) id: string, @Param('storeId', ParseUUIDPipe) storeId: string, @CurrentUser() u: AuthUser) {
    await this.thread(id, storeId, { customerId: u.sub });
    return this.list(id, storeId, 'customer');
  }

  @Roles('customer') @Post('prescriptions/:id/chat/:storeId')
  @UseInterceptors(FileFieldsInterceptor([{ name: 'audio', maxCount: 1 }, { name: 'photo', maxCount: 1 }], { limits: { fileSize: MAX_PHOTO } }))
  async customerSend(@Param('id', ParseUUIDPipe) id: string, @Param('storeId', ParseUUIDPipe) storeId: string,
                     @Body() b: { body?: string; audioSec?: string }, @UploadedFiles() f: ChatFiles, @CurrentUser() u: AuthUser) {
    const t = await this.thread(id, storeId, { customerId: u.sub });
    return this.send(t, 'customer', u.sub, b, f?.audio?.[0], f?.photo?.[0]);
  }

  @Roles('vendor') @Get('pharmacy/:storeId/rx-requests/:id/chat')
  async storeRead(@Param('storeId', ParseUUIDPipe) storeId: string, @Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser) {
    assertStoreAccess(u, storeId);
    await assertStoreKind(this.db, storeId, ['rx']);
    await this.thread(id, storeId, {});
    return this.list(id, storeId, 'store');
  }

  @Roles('vendor') @Post('pharmacy/:storeId/rx-requests/:id/chat')
  @UseInterceptors(FileFieldsInterceptor([{ name: 'audio', maxCount: 1 }, { name: 'photo', maxCount: 1 }], { limits: { fileSize: MAX_PHOTO } }))
  async storeSend(@Param('storeId', ParseUUIDPipe) storeId: string, @Param('id', ParseUUIDPipe) id: string,
                  @Body() b: { body?: string; audioSec?: string }, @UploadedFiles() f: ChatFiles, @CurrentUser() u: AuthUser) {
    assertStoreAccess(u, storeId);
    await assertStoreKind(this.db, storeId, ['rx']);
    const t = await this.thread(id, storeId, {});
    return this.send(t, 'store', u.sub, b, f?.audio?.[0], f?.photo?.[0]);
  }

  /** The pharmacy must have this prescription and have accepted it; the customer must own it. */
  private async thread(requestId: string, storeId: string, who: { customerId?: string }) {
    const t = await this.db.one(
      `SELECT r.id AS request_id, r.customer_id, b.store_id, b.accepted_at, s.store_name
       FROM prescription_requests r JOIN prescription_broadcasts b ON b.request_id = r.id AND b.store_id = $2
       JOIN stores s ON s.id = b.store_id WHERE r.id = $1`, [requestId, storeId]);
    if (!t) throw new NotFoundException();
    if (who.customerId && t.customer_id !== who.customerId) throw new ForbiddenException();
    if (!t.accepted_at) throw new ForbiddenException(tt('The pharmacy has not accepted the prescription yet.', 'فارمیسی نے ابھی نسخہ قبول نہیں کیا۔'));
    return t as { request_id: string; customer_id: string; store_id: string; store_name: string };
  }

  private async list(requestId: string, storeId: string, reader: Sender) {
    // Opening the chat marks the other side's messages as read.
    await this.db.query(
      `UPDATE rx_messages SET read_at = NOW() WHERE request_id = $1 AND store_id = $2 AND sender <> $3 AND read_at IS NULL`,
      [requestId, storeId, reader]);
    const r = await this.db.query(
      `SELECT id::text, sender, body, audio_key, audio_sec, image_key, created_at FROM rx_messages
       WHERE request_id = $1 AND store_id = $2 ORDER BY rx_messages.id LIMIT 200`, [requestId, storeId]);
    return Promise.all(r.rows.map((m) => this.out(m)));
  }

  private async send(t: { request_id: string; customer_id: string; store_id: string }, sender: Sender, userId: string,
                     b: { body?: string; audioSec?: string }, audio?: Express.Multer.File, photo?: Express.Multer.File) {
    const body = (b.body ?? '').trim().slice(0, 1000) || null;
    if (!body && !audio && !photo) throw new BadRequestException(tt('Write something, or send a voice message or picture.', 'کچھ لکھیں، آواز کا پیغام یا تصویر بھیجیں۔'));
    if (audio && audio.size > MAX_AUDIO) throw new BadRequestException(tt('The voice message is too long (up to 3 minutes).', 'آواز کا پیغام بہت لمبا ہے (3 منٹ تک)۔'));
    let imageKey: string | null = null;
    if (photo) {
      const mime = photo.mimetype.split(';')[0].trim();
      if (!PHOTO_TYPES.includes(mime)) throw new BadRequestException(tt('Only pictures (JPG, PNG or WEBP) can be added.', 'صرف تصویر (JPG، PNG یا WEBP) لگ سکتی ہے۔'));
      imageKey = await this.storage.put(`chat/${t.request_id}`, photo.buffer, mime);
    }
    let audioKey: string | null = null;
    if (audio) {
      const mime = audio.mimetype.split(';')[0].trim();
      if (!AUDIO_TYPES.includes(mime)) throw new BadRequestException(tt('This audio file cannot be played.', 'یہ آواز کی فائل نہیں چل سکتی۔'));
      audioKey = await this.storage.put(`chat/${t.request_id}`, audio.buffer, mime);
    }
    const sec = Math.max(0, Math.min(600, Math.round(Number(b.audioSec) || 0))) || null;
    const m = await this.db.one(
      `INSERT INTO rx_messages (request_id, store_id, sender, user_id, body, audio_key, audio_sec, image_key)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id::text, sender, body, audio_key, audio_sec, image_key, created_at`,
      [t.request_id, t.store_id, sender, userId, body, audioKey, audio ? sec : null, imageKey]);
    const message = await this.out(m);
    this.rt.toUser(t.customer_id, 'rx.chat', { requestId: t.request_id, storeId: t.store_id, message });
    this.rt.toStore(t.store_id, 'rx.chat', { requestId: t.request_id, storeId: t.store_id, message });
    return message;
  }

  private async out(m: { id: string; sender: Sender; body: string | null; audio_key: string | null; audio_sec: number | null; image_key?: string | null; created_at: Date | string }) {
    return {
      id: m.id, sender: m.sender, body: m.body, audio_sec: m.audio_sec,
      audio_url: m.audio_key ? await this.storage.signedUrl(m.audio_key, 3600) : null,
      image_url: m.image_key ? await this.storage.signedUrl(m.image_key, 3600) : null,
      created_at: new Date(m.created_at).toISOString(),
    };
  }
}
