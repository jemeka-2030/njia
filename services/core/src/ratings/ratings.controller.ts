import { Body, Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { z } from 'zod';
import { Roles } from '../common/auth.decorators.js';
import type { RequestWithUser } from '../common/auth.guards.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { RatingsService, RateTripSchema } from './ratings.service.js';

const Id = z.string().regex(/^trip_[a-z0-9]{6,24}$/);

@Controller('v1')
export class RatingsController {
  constructor(private readonly ratings: RatingsService) {}

  /** One rating per side, on a completed trip. The rater's role picks the direction. */
  @HttpCode(201)
  @Post('trips/:tripId/rating')
  rate(@Req() req: RequestWithUser, @Param('tripId', new ZodPipe(Id)) tripId: string, @Body(new ZodPipe(RateTripSchema)) body: unknown) {
    return this.ratings.rate(req.user!, tripId, body as never);
  }

  @Get('trips/:tripId/rating')
  forTrip(@Req() req: RequestWithUser, @Param('tripId', new ZodPipe(Id)) tripId: string) {
    return this.ratings.forTrip(req.user!, tripId);
  }
}
