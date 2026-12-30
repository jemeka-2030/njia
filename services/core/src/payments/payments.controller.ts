import { Body, Controller, HttpCode, Param, Post, Req } from '@nestjs/common';
import { z } from 'zod';
import { Public, Roles } from '../common/auth.decorators.js';
import type { RequestWithUser } from '../common/auth.guards.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { PaymentsService } from './payments.service.js';
import { PayoutsService } from './payouts.service.js';
import type { RequestWithRawBody } from './payments.service.js';

const TripId = z.string().regex(/^trip_[a-z0-9]{6,24}$/);
const DriverId = z.string().regex(/^user_[a-z0-9]{6,24}$/);

const RefundBody = z.object({
  tripId: TripId,
  reason: z.string().min(3, 'Give a reason; it goes to the audit log.').max(200),
});

const PayoutBody = z.object({
  driverId: DriverId,
  amountMinor: z.number().int().positive().optional(),
});

const PayoutId = z.string().regex(/^payout_[a-z0-9]{6,24}$/);

@Controller('v1')
export class PaymentsController {
  constructor(
    private readonly payments: PaymentsService,
    private readonly payouts: PayoutsService,
  ) {}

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

  /** Money desk: refund a paid M-Pesa trip, with a reason, into the audit log. */
  @Roles('admin', 'finance')
  @HttpCode(200)
  @Post('admin/refunds')
  refund(@Req() req: RequestWithUser, @Body(new ZodPipe(RefundBody)) body: { tripId: string; reason: string }) {
    return this.payouts.refund(req.user!, body);
  }

  /** Money desk: start a driver payout. The money leaves only on the provider callback. */
  @Roles('admin', 'finance')
  @HttpCode(201)
  @Post('admin/payouts')
  payout(@Req() req: RequestWithUser, @Body(new ZodPipe(PayoutBody)) body: { driverId: string; amountMinor?: number }) {
    return this.payouts.initiate(req.user!, body);
  }

  /** The approval that starts the B2C transfer for a driver's request. */
  @Roles('admin', 'finance')
  @HttpCode(200)
  @Post('admin/payouts/:payoutId/approve')
  approvePayout(@Req() req: RequestWithUser, @Param('payoutId', new ZodPipe(PayoutId)) payoutId: string) {
    return this.payouts.approve(req.user!, payoutId);
  }

  /** The driver asks for what they are owed; the money desk decides. */
  @Roles('driver')
  @HttpCode(201)
  @Post('driver/payouts')
  requestPayout(@Req() req: RequestWithUser) {
    return this.payouts.request(req.user!);
  }
}
