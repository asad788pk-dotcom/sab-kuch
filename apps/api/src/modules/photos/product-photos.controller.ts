import {
  BadRequestException, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post, Req, Res, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { assertStoreAccess } from '../../common/auth/auth.guard';
import type { AuthUser } from '../../common/auth/auth.types';
import { CurrentUser, Public, Roles } from '../../common/auth/decorators';
import { env } from '../../config/env';
import { StorageService } from '../storage/storage.service';
import { MAX_PHOTO, PHOTO_TYPES } from './photo-chat.controller';
import { t as tt } from '../../common/i18n';

/** A product picture: a photo the shop uploaded (/v1/pub/products/...) or an internet picture's https address. */
export const productPhoto = z.string().trim().max(800).refine(
  (v) => /^\/v1\/pub\/products\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(publicPath(v)) || /^https?:\/\/[^\s]+$/i.test(v),
  tt('The picture link is not valid (start with https://, or add the picture here).', 'تصویر کا لنک درست نہیں (https:// سے شروع ہو، یا یہیں سے تصویر لگائیں)۔'));

/** A full link to one of our own product photos -> its /v1/pub/... path (other links unchanged). */
function publicPath(v: string) {
  const base = env.PUBLIC_API_URL.replace(/\/+$/, '');
  return base && v.startsWith(base + '/v1/pub/') ? v.slice(base.length) : v;
}

/**
 * Product photos ("apni cheezon ki tasveerein"). Products are for everybody to see, so unlike prescriptions and
 * chat photos these are public pictures: only files under products/ are ever served here, without a login.
 *   POST /my/businesses/:id/product-photos  (partner panel, multipart "photo") -> { url }
 *   GET  /pub/products/<store>/<file>       (anyone: the apps and panels show it)
 */
@Controller()
export class ProductPhotosController {
  constructor(private storage: StorageService) {}

  @Roles('vendor') @Post('my/businesses/:id/product-photos')
  @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: MAX_PHOTO } }))
  async upload(@Param('id', ParseUUIDPipe) id: string, @UploadedFile() photo: Express.Multer.File | undefined, @CurrentUser() u: AuthUser) {
    assertStoreAccess(u, id);
    if (!photo) throw new BadRequestException(tt('Choose a picture.', 'تصویر چنیں۔'));
    const mime = photo.mimetype.split(';')[0].trim();
    if (!PHOTO_TYPES.includes(mime)) throw new BadRequestException(tt('Only pictures (JPG, PNG or WEBP) can be added.', 'صرف تصویر (JPG، PNG یا WEBP) لگ سکتی ہے۔'));
    const key = await this.storage.put(`products/${id}`, photo.buffer, mime);
    const path = `/v1/pub/${key}`;
    return { url: env.PUBLIC_API_URL ? env.PUBLIC_API_URL.replace(/\/+$/, '') + path : path };
  }

  @Public() @Get('pub/*')
  async get(@Req() req: Request, @Res() res: Response) {
    const key = decodeURIComponent(req.path.replace(/^\/v1\/pub\//, ''));
    if (!/^products\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(key)) throw new NotFoundException();
    let file;
    try { file = await this.storage.get(key); } catch { throw new NotFoundException(); }
    res.setHeader('content-type', file.mimeType);
    res.setHeader('cache-control', 'public, max-age=86400');
    res.send(file.data);
  }
}
