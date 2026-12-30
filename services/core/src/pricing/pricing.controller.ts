import { Body, Controller, Get, HttpCode, Post } from '@nestjs/common';
import { FareRule } from '@njia/domain';
import { Roles } from '../common/auth.decorators.js';
import type { RequestWithUser } from '../common/auth.guards.js';
import { Req } from '@nestjs/common';
import { PricingService, QuoteRequestSchema } from './pricing.service.js';
import { ZodPipe } from '../common/zod.pipe.js';

@Controller('v1')
export class PricingController {
  constructor(private readonly pricing: PricingService) {}

  @Roles('passenger')
  @HttpCode(200)
  @Post('quotes')
  quote(@Req() req: RequestWithUser, @Body(new ZodPipe(QuoteRequestSchema)) body: unknown) {
    return this.pricing.quote(req.user!, body as never);
  }

  @Get('fare-rules/active')
  activeRule(): Promise<FareRule> {
    return this.pricing.activeRule();
  }

  /** The seeded Stages with their zones — the destination picker's data. */
  @Get('stages')
  stages() {
    return this.pricing.stages();
  }
}
