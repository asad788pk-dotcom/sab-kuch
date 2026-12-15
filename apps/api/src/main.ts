import 'reflect-metadata';
import { ArgumentsHost, Catch, ExceptionFilter, HttpException } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ZodError } from 'zod';
import { AppModule } from './app.module';
import { corsOrigins, env } from './config/env';
import { rateLimit, securityHeaders } from './common/security/http-guards';
import { langMiddleware, translate } from './common/i18n';
import { RealtimeGateway } from './modules/realtime/realtime.gateway';
import { RealtimeService } from './modules/realtime/realtime.service';

/** zod validation errors -> 400 with field details */
@Catch(ZodError)
class ZodFilter implements ExceptionFilter {
  catch(e: ZodError, host: ArgumentsHost) {
    const issues = e.issues.map((i) => ({ ...i, message: translate(i.message) }));
    host.switchToHttp().getResponse().status(400).json({ statusCode: 400, message: translate('Validation failed'), issues });
  }
}

/** Error messages in the language the app asked for (X-Lang). Same reply shape as Nest's own. */
@Catch(HttpException)
class LangFilter implements ExceptionFilter {
  catch(e: HttpException, host: ArgumentsHost) {
    const status = e.getStatus();
    const r = e.getResponse();
    const body: Record<string, unknown> = typeof r === 'string' ? { statusCode: status, message: r } : { ...(r as object) };
    const m = body.message;
    if (typeof m === 'string') body.message = translate(m);
    else if (Array.isArray(m)) body.message = m.map((x) => (typeof x === 'string' ? translate(x) : x));
    host.switchToHttp().getResponse().status(status).json(body);
  }
}

async function bootstrap() {
  const origins = corsOrigins;
  const app = await NestFactory.create(AppModule, { cors: origins.length ? { origin: origins, credentials: true } : true });
  if (!origins.length && env.NODE_ENV === 'production' && !env.DEV_OTP_INBOX) {
    console.warn('[SECURITY] CORS_ORIGINS is empty: any website may call this API. Set it to the panel addresses.');
  }
  const http = app.getHttpAdapter().getInstance() as { set(k: string, v: unknown): void; disable(k: string): void };
  // Only behind a real proxy (Railway: TRUST_PROXY=1) take the client address from X-Forwarded-For.
  // Trusting it without a proxy let anyone fake their address and dodge the per-address limits.
  http.set('trust proxy', env.TRUST_PROXY || false);
  http.disable('x-powered-by');
  app.use(langMiddleware);
  app.use(securityHeaders);
  app.use(rateLimit({ name: 'all', max: env.RATE_LIMIT_PER_MIN, windowSec: 60 }));
  app.use(rateLimit({
    name: 'otp_verify', max: env.OTP_VERIFY_PER_IP_10MIN, windowSec: 600,
    match: (r) => r.method === 'POST' && r.path === '/v1/auth/otp/verify',
  }));
  app.use(rateLimit({
    name: 'app_password', max: env.APP_LOGIN_PER_IP_10MIN, windowSec: 600,
    match: (r) => r.method === 'POST' && r.path === '/v1/auth/password/login',
  }));
  // Making a new account needs no login: a few per network address per hour.
  app.use(rateLimit({
    name: 'signup', max: env.SIGNUP_PER_IP_HOUR, windowSec: 3600,
    match: (r) => r.method === 'POST' && r.path === '/v1/auth/signup',
  }));
  app.use(rateLimit({
    name: 'staff_login', max: env.STAFF_LOGIN_PER_IP_10MIN, windowSec: 600,
    match: (r) => r.method === 'POST' && /^\/v1\/staff\/(login|setup)/.test(r.path),
  }));
  // Tester problem reports need no login, so keep each network address to a few per hour.
  app.use(rateLimit({
    name: 'feedback', max: 30, windowSec: 3600,
    match: (r) => r.method === 'POST' && r.path === '/v1/feedback',
  }));
  // Orders from businesses' own websites (API key) and their SAB KUCH order page: a few per address.
  app.use(rateLimit({
    name: 'external_orders', max: 60, windowSec: 600,
    match: (r) => r.method === 'POST' && r.path === '/v1/external/orders',
  }));
  app.use(rateLimit({
    name: 'order_page', max: 10, windowSec: 600,
    match: (r) => r.method === 'POST' && r.path.startsWith('/v1/w/'),
  }));
  // Complaints from the apps: a person can't flood the call center (each account is also capped to 5 open).
  app.use(rateLimit({
    name: 'support_tickets', max: 40, windowSec: 3600,
    match: (r) => r.method === 'POST' && r.path.startsWith('/v1/support/tickets'),
  }));
  // Sheets are heavy: a few a minute per address.
  app.use(rateLimit({
    name: 'exports', max: 30, windowSec: 60,
    match: (r) => r.method === 'GET' && (r.path.startsWith('/v1/admin/export/') || r.query?.format === 'csv'),
  }));
  app.setGlobalPrefix('v1');
  app.useGlobalFilters(new LangFilter(), new ZodFilter());
  app.enableShutdownHooks();
  await app.listen(env.PORT, '0.0.0.0');

  // Hand the socket server to the typed emitter used by domain services.
  // For >1 API instance add @socket.io/redis-adapter to the gateway server here.
  app.get(RealtimeService).attach(app.get(RealtimeGateway).server as any);
}
bootstrap();
