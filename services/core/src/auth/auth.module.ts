import { Module } from '@nestjs/common';
import { AuthController } from './auth.controller.js';
import { OtpService } from './otp.service.js';
import { TokensService } from './tokens.service.js';

@Module({ controllers: [AuthController], providers: [OtpService, TokensService], exports: [OtpService, TokensService] })
export class AuthModule {}
