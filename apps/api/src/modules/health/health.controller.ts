import { Controller, Get, HttpException, HttpStatus } from '@nestjs/common';
import { InjectQueue } from '@nestjs/bullmq';
import { Queue } from 'bullmq';
import { Public } from '../../common/auth/decorators';
import { env } from '../../config/env';
import { DatabaseService } from '../../database/database.service';

/** GET /v1/health : used by the host to decide if a new deploy is ready. 503 when DB or Redis is down. */
@Controller('health')
export class HealthController {
  constructor(private db: DatabaseService, @InjectQueue('ocr') private ocrQueue: Queue) {}

  @Public()
  @Get()
  async check() {
    const out = { status: 'ok', db: 'down', redis: 'down', ocr: env.GEMINI_API_KEY ? 'gemini' : 'not-configured',
      testServer: !!env.TEST_LOGIN_CODE, appLogin: env.APP_LOGIN, time: new Date().toISOString() };
    try {
      const r = await this.db.one<{ postgis: string }>('SELECT postgis_version() AS postgis');
      if (r) out.db = 'ok';
    } catch { /* stays down */ }
    try {
      const client = await this.ocrQueue.client;
      if ((await (client as unknown as { ping(): Promise<string> }).ping()) === 'PONG') out.redis = 'ok';
    } catch { /* stays down */ }
    if (out.db !== 'ok' || out.redis !== 'ok') {
      out.status = 'degraded';
      throw new HttpException(out, HttpStatus.SERVICE_UNAVAILABLE);
    }
    return out;
  }
}
