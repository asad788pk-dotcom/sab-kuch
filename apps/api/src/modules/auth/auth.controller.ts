import { BadRequestException, Body, Controller, Get, NotFoundException, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { env } from '../../config/env';
import { z } from 'zod';
import { Public } from '../../common/auth/decorators';
import { AuthService } from './auth.service';
import { AppPasswordService } from './app-password.service';
import { t as tt } from '../../common/i18n';

const RequestOtp = z.object({ phone: z.string().max(20) });
const PasswordLogin = z.object({ phone: z.string().max(20), password: z.string().min(1).max(128), deviceId: z.string().max(200).optional() });
const SignUp = z.object({
  phone: z.string().max(20), password: z.string().min(1).max(128), fullName: z.string().max(120),
  code: z.string().regex(/^\d{6}$/).optional(), source: z.enum(['app', 'web', 'partner', 'rider']).optional(),
  deviceId: z.string().max(200).optional(),
});
const VerifyOtp = z.object({ phone: z.string().max(20), code: z.string().regex(/^\d{6}$/), deviceId: z.string().max(200).optional() });

@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService, private passwords: AppPasswordService) {}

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

  /** Mobile number + password (APP_LOGIN = password | both). The office sets the password in the admin panel. */
  @Public() @Post('password/login')
  passwordLogin(@Body() body: unknown, @Req() req: Request) {
    const b = PasswordLogin.parse(body);
    return this.passwords.login(b.phone, b.password, b.deviceId, req.ip?.replace(/^::ffff:/, ''));
  }

  /** New account: number + name + password (+ SMS code when the server sends codes). Then the full form in the app. */
  @Public() @Post('signup')
  signup(@Body() body: unknown, @Req() req: Request) {
    const r = SignUp.safeParse(body);
    if (!r.success) throw new BadRequestException({ message: tt('Enter number, name and password', 'نمبر، نام اور پاس ورڈ لکھیں'), field: String(r.error.issues[0]?.path[0] ?? '') });
    return this.passwords.signup(r.data, req.ip?.replace(/^::ffff:/, ''));
  }

  @Public() @Post('refresh')
  refresh(@Body() body: { refreshToken?: unknown } | undefined, @Req() req: Request) {
    return this.auth.refresh(body?.refreshToken, req.ip);
  }
}
