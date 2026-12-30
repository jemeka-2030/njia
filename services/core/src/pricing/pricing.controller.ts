import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import { FareRule } from '@njia/domain';
import { Roles } from '../common/auth.decorators.js';
import type { RequestWithUser } from '../common/auth.guards.js';
import { PricingService, QuoteRequestSchema } from './pricing.service.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { z } from 'zod';

/** The Fare Studio's new version: every field of a rule except the ones the
 * server owns (id, version, the window it closes). */
const ScheduleRuleSchema = z.object({
  effectiveFrom: z.string().datetime(),
  currency: z.literal('KES'),
  baseFareMinor: z.number().int().nonnegative(),
  perKmMinor: z.number().int().nonnegative(),
  perMinuteMinor: z.number().int().nonnegative(),
  minimumFareMinor: z.number().int().nonnegative(),
  bookingLevyMinor: z.number().int().nonnegative(),
  classes: z.record(z.enum(['tatu', 'jamaa', 'bora']), z.object({
    multiplierBps: z.number().int().nonnegative(),
    seats: z.number().int().positive(),
    label: z.string().min(1).max(40),
  })),
  night: z.object({
    startHour: z.number().int().min(0).max(23),
    endHour: z.number().int().min(0).max(23),
    percentBps: z.number().int().nonnegative(),
  }).optional(),
  waiting: z.object({
    freeMinutes: z.number().int().nonnegative(),
    perMinuteMinor: z.number().int().nonnegative(),
  }).optional(),
  discountBps: z.number().int().nonnegative().max(10000).optional(),
  quoteTtlSeconds: z.number().int().min(30).max(600),
  maxStops: z.number().int().min(0).max(5),
});

const RollbackSchema = z.object({
  effectiveFrom: z.string().datetime().optional(),
});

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

  // ---------- Fare Studio (admin) ----------

  @Roles('admin')
  @Get('admin/fare-rules')
  versions() {
    return this.pricing.fareRuleVersions();
  }

  @Roles('admin')
  @HttpCode(201)
  @Post('admin/fare-rules')
  schedule(@Req() req: RequestWithUser, @Body(new ZodPipe(ScheduleRuleSchema)) body: unknown) {
    return this.pricing.scheduleRule(req.user!, body as Record<string, unknown>);
  }

  @Roles('admin')
  @HttpCode(200)
  @Post('admin/fare-rules/rollback')
  rollback(@Req() req: RequestWithUser, @Body(new ZodPipe(RollbackSchema)) body: { effectiveFrom?: string }) {
    return this.pricing.rollbackRule(req.user!, body);
  }
}
