import { Body, Controller, HttpCode, Post } from '@nestjs/common';
import { Public } from '../common/auth.decorators.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { OtpRequestSchema, OtpVerifySchema, RefreshSchema } from './auth.schemas.js';
import { OtpService } from './otp.service.js';
import { TokensService } from './tokens.service.js';

@Controller('v1/auth')
export class AuthController {
  constructor(
    private readonly otp: OtpService,
    private readonly tokens: TokensService,
  ) {}

  @Public()
  @HttpCode(202)
  @Post('otp/request')
  async requestOtp(@Body(new ZodPipe(OtpRequestSchema)) body: { phone: string; role: 'passenger' | 'driver'; inviteCode?: string }) {
    const r = await this.otp.request(body.phone, body.role, body.inviteCode);
    return { ...r, message: 'We sent a 4-digit code to your phone.' };
  }

  @Public()
  @HttpCode(200)
  @Post('otp/verify')
  async verifyOtp(@Body(new ZodPipe(OtpVerifySchema)) body: { phone: string; code: string; deviceId: string; platform: string }) {
    const user = await this.otp.verify(body.phone, body.code);
    const pair = await this.tokens.issue(user.id, user.role, body.deviceId);
    return { user: { id: user.id, phone: user.phone, role: user.role }, ...pair };
  }

  @Public()
  @HttpCode(200)
  @Post('refresh')
  async refresh(@Body(new ZodPipe(RefreshSchema)) body: { refreshToken: string }) {
    return this.tokens.rotate(body.refreshToken);
  }

  @Public()
  @HttpCode(204)
  @Post('logout')
  async logout(@Body(new ZodPipe(RefreshSchema)) body: { refreshToken: string }) {
    await this.tokens.logout(body.refreshToken);
  }
}
