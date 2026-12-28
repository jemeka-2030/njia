import { Controller, HttpCode, Param, Post, Req } from '@nestjs/common';
import { z } from 'zod';
import { Public, Roles } from '../common/auth.decorators.js';
import type { RequestWithUser } from '../common/auth.guards.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { PaymentsService } from './payments.service.js';
import type { RequestWithRawBody } from './payments.service.js';

const TripId = z.string().regex(/^trip_[a-z0-9]{6,24}$/);

@Controller('v1')
export class PaymentsController {
  constructor(private readonly payments: PaymentsService) {}

  @Roles('passenger')
  @HttpCode(201)
  @Post('trips/:tripId/pay')
  pay(@Req() req: RequestWithUser, @Param('tripId', new ZodPipe(TripId)) tripId: string) {
    return this.payments.initiate(req.user!, tripId);
  }

  /** Provider callbacks are public but must carry a valid HMAC signature over the raw body. */
  @Public()
  @HttpCode(200)
  @Post('webhooks/payments/:provider')
  webhook(@Param('provider') provider: string, @Req() req: RequestWithRawBody) {
    return this.payments.handleWebhook(provider, req.rawBody ?? Buffer.alloc(0), req.headers['x-njia-signature'] as string | undefined);
  }
}
