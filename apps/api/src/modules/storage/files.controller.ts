import { Controller, ForbiddenException, Get, NotFoundException, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../../common/auth/decorators';
import { StorageService } from './storage.service';
import { t as tt } from '../../common/i18n';

/** GET /v1/files/<key>?exp=&sig= : serves a private file only with a valid, unexpired signature. */
@Controller('files')
export class FilesController {
  constructor(private storage: StorageService) {}

  @Public()
  @Get('*')
  async get(@Req() req: Request, @Query('exp') exp: string, @Query('sig') sig: string, @Res() res: Response) {
    const key = decodeURIComponent(req.path.replace(/^\/v1\/files\//, ''));
    if (!this.storage.verify(key, Number(exp), sig ?? '')) throw new ForbiddenException(tt('The link has expired.', 'لنک پرانا ہو گیا۔'));
    let file;
    try { file = await this.storage.get(key); } catch { throw new NotFoundException(); }
    res.setHeader('content-type', file.mimeType);
    res.setHeader('cache-control', 'private, max-age=300');
    res.send(file.data);
  }
}
