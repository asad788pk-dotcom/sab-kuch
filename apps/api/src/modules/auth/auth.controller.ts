import { Body, Controller, Post } from '@nestjs/common';
import { z } from 'zod';
import { Public } from '../../common/auth/decorators';
import { AuthService } from './auth.service';

const RequestOtp = z.object({ phone: z.string() });
const VerifyOtp = z.object({ phone: z.string(), code: z.string().regex(/^\d{6}$/), deviceId: z.string().optional() });

@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}

  @Public() @Post('otp/request')
  request(@Body() body: unknown) {
    return this.auth.requestOtp(RequestOtp.parse(body).phone);
  }

  @Public() @Post('otp/verify')
  verify(@Body() body: unknown) {
    const b = VerifyOtp.parse(body);
    return this.auth.verifyOtp(b.phone, b.code, b.deviceId);
  }

  @Public() @Post('refresh')
  refresh(@Body() body: { refreshToken: string }) {
    return this.auth.refresh(body.refreshToken);
  }
}
