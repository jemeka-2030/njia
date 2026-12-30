import { Controller, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { z } from 'zod';
import { Roles } from '../common/auth.decorators.js';
import type { RequestWithUser } from '../common/auth.guards.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { DispatchService } from './dispatch.service.js';
import { TripsService } from '../trips/trips.service.js';

const OfferId = z.string().regex(/^trip_[a-z0-9]{6,24}\.r[a-z0-9]{1,8}o\d{1,3}$/);

@Controller('v1')
export class DispatchController {
  constructor(
    private readonly dispatch: DispatchService,
    private readonly trips: TripsService,
  ) {}

  @Roles('driver')
  @Get('driver/offer')
  offer(@Req() req: RequestWithUser) {
    return this.dispatch.currentOfferFor(req.user!.userId);
  }

  /** The atomic claim. 409 OFFER_CLOSED when another driver or another trip got there first. */
  @Roles('driver')
  @HttpCode(200)
  @Post('offers/:offerId/accept')
  accept(@Req() req: RequestWithUser, @Param('offerId', new ZodPipe(OfferId)) offerId: string) {
    return this.dispatch.acceptOffer(req.user!.userId, offerId).then((trip) => ({ trip: this.trips.presentForDriver(trip) }));
  }

  @Roles('driver')
  @HttpCode(200)
  @Post('offers/:offerId/decline')
  decline(@Req() req: RequestWithUser, @Param('offerId', new ZodPipe(OfferId)) offerId: string) {
    return this.dispatch.declineOffer(req.user!.userId, offerId);
  }
}
