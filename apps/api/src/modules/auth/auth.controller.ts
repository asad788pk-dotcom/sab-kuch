import { Body, Controller, Get, NotFoundException, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { env } from '../../config/env';
import { z } from 'zod';
import { Public } from '../../common/auth/decorators';
import { AuthService } from './auth.service';

const RequestOtp = z.object({ phone: z.string().max(20) });
const VerifyOtp = z.object({ phone: z.string().max(20), code: z.string().regex(/^\d{6}$/), deviceId: z.string().max(200).optional() });

@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  @Public() @Post('otp/request')
  async request(@Body() body: unknown, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    try {
      return await this.auth.requestOtp(RequestOtp.parse(body).phone, req.ip?.replace(/^::ffff:/, ''));
    } catch (e) {
      const wait = (e as { getResponse?: () => { retryAfterSec?: number } }).getResponse?.()?.retryAfterSec;
      if (wait) res.setHeader('Retry-After', String(wait));
      throw e;
    }
  }

  /** Local testing only (DEV_OTP_INBOX=true): recent login codes as JSON, newest last. */
  @Public() @Get('dev/otp')
  devInbox() {
    if (!env.DEV_OTP_INBOX) throw new NotFoundException();
    return this.auth.devInbox;
  }

  @Public() @Post('otp/verify')
  verify(@Body() body: unknown, @Req() req: Request) {
    const b = VerifyOtp.parse(body);
    return this.auth.verifyOtp(b.phone, b.code, b.deviceId, req.ip);
  }

  @Public() @Post('refresh')
  refresh(@Body() body: { refreshToken?: unknown } | undefined, @Req() req: Request) {
    return this.auth.refresh(body?.refreshToken, req.ip);
  }
}
