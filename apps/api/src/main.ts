import 'reflect-metadata';
import { ArgumentsHost, Catch, ExceptionFilter } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ZodError } from 'zod';
import { AppModule } from './app.module';
import { env } from './config/env';
import { RealtimeGateway } from './modules/realtime/realtime.gateway';
import { RealtimeService } from './modules/realtime/realtime.service';

/** zod validation errors -> 400 with field details */
@Catch(ZodError)
class ZodFilter implements ExceptionFilter {
  catch(e: ZodError, host: ArgumentsHost) {
    host.switchToHttp().getResponse().status(400).json({ statusCode: 400, message: 'Validation failed', issues: e.issues });
  }
}

async function bootstrap() {
  const origins = env.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean);
  const app = await NestFactory.create(AppModule, { cors: origins.length ? { origin: origins, credentials: true } : true });
  // Behind one proxy hop (Railway etc.): take the address that proxy saw, not a client-supplied header.
  (app.getHttpAdapter().getInstance() as { set(k: string, v: unknown): void }).set('trust proxy', 1);
  app.setGlobalPrefix('v1');
  app.useGlobalFilters(new ZodFilter());
  app.enableShutdownHooks();
  await app.listen(env.PORT, '0.0.0.0');

  // Hand the socket server to the typed emitter used by domain services.
  // For >1 API instance add @socket.io/redis-adapter to the gateway server here.
  app.get(RealtimeService).attach(app.get(RealtimeGateway).server as any);
}
bootstrap();
