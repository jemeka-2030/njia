import { createHmac, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { Request } from 'express';
import { z } from 'zod';
import { AuthUser } from '../common/auth.decorators.js';
import { badRequest, conflict, forbidden, notFound, unauthorized } from '../common/errors.js';
import { newId } from '../common/ids.js';
import { ConfigService } from '../config/env.js';
import { DB } from '../db/db.js';
import type { Db } from '../db/db.js';

import { TripsService } from '../trips/trips.service.js';
import { PaymentProvider } from './payment.provider.js';
import { PayoutsService } from './payouts.service.js';

export const WebhookSchema = z.object({
  /** Which provider flow the callback settles: a passenger collection or a driver payout. */
  kind: z.enum(['collection', 'payout']).default('collection'),
  providerTransactionId: z.string().min(6),
  status: z.enum(['SUCCESS', 'FAILED']),
  failureReason: z.string().max(200).optional(),
});

export interface IntentRow {
  id: string;
  trip_id: string;
  passenger_id: string;
  provider: string;
  method: string;
  amount_minor: number;
  currency: string;
  status: 'pending' | 'paid' | 'failed' | 'cancelled';
  provider_transaction_id: string | null;
}

export interface RequestWithRawBody extends Request {
  rawBody?: Buffer;
}

/**
 * Payments: intents are created here; money only moves on a *verified*
 * provider callback. The same callback delivered twice does the same (nothing) twice.
 */
@Injectable()
export class PaymentsService {
  private readonly logger = new Logger(PaymentsService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly provider: PaymentProvider,
    private readonly trips: TripsService,
    private readonly payouts: PayoutsService,
    private readonly config: ConfigService,
  ) {}

  /** Starts an M-Pesa collection for a completed trip. */
  async initiate(user: AuthUser, tripId: string): Promise<Record<string, unknown>> {
    return this.db.tx(async (q) => {
      const trip = (await q<{ id: string; passenger_id: string; payment_method: string; payment_state: string; final_breakdown: { totalMinor: number } | null }>('select * from trips where id = $1 for update', [tripId])).rows[0];
      if (!trip) throw notFound('Trip');
      if (trip.passenger_id !== user.userId) throw forbidden('NOT_PARTICIPANT', 'This trip is not yours.');
      if (trip.payment_method !== 'mpesa') throw conflict('NOT_MPESA_TRIP', 'This trip is paid in cash.');
      if (!trip.final_breakdown) throw conflict('TRIP_NOT_COMPLETED', 'You can pay once the trip is complete.');
      if (trip.payment_state === 'paid' || trip.payment_state === 'pending') throw conflict('ALREADY_PAID', 'This trip is already paid or awaiting confirmation.');
      const intentId = newId('pay');
      const providerIntent = await this.provider.createIntent({
        intentId,
        amountMinor: trip.final_breakdown.totalMinor,
        currency: 'KES',
        reference: tripId,
        phone: (await q<{ phone: string }>('select phone from users where id = $1', [user.userId])).rows[0]?.phone ?? null,
      });
      await q(
        'insert into payment_intents (id, trip_id, passenger_id, provider, method, amount_minor, currency, status, provider_transaction_id) values ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [intentId, tripId, user.userId, this.provider.name, 'mpesa', trip.final_breakdown.totalMinor, 'KES', 'pending', providerIntent.providerTransactionId],
      );
      await this.trips.setPaymentState(q, tripId, 'pending', { intentId });
      return {
        intentId,
        amountMinor: trip.final_breakdown.totalMinor,
        currency: 'KES',
        status: 'pending',
        instructions: 'Enter your M-Pesa PIN when prompted.',
      };
    });
  }

  verifySignature(rawBody: Buffer, signature: string | undefined): boolean {
    if (!signature) return false;
    const expected = createHmac('sha256', this.config.get('PAYMENT_WEBHOOK_SECRET')).update(rawBody).digest('hex');
    const a = Buffer.from(signature, 'hex');
    const b = Buffer.from(expected, 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
  }

  /** Handles a provider callback: raw body signed with HMAC-SHA256 in `x-njia-signature`. */
  async handleWebhook(provider: string, rawBody: Buffer, signature: string | undefined): Promise<Record<string, unknown>> {
    if (provider !== this.provider.name) throw notFound('Payment provider');
    if (!this.verifySignature(rawBody, signature)) throw unauthorized('BAD_SIGNATURE', 'Invalid webhook signature.');
    let body: unknown;
    try {
      body = JSON.parse(rawBody.toString('utf8'));
    } catch {
      // A correctly signed body that is not JSON is a provider bug, not ours — say so plainly.
      throw badRequest('VALIDATION', 'Malformed callback.');
    }
    const parsed = WebhookSchema.safeParse(body);
    if (!parsed.success) throw badRequest('VALIDATION', 'Malformed callback.');
    const { kind, providerTransactionId, status } = parsed.data;
    await this.db.query('insert into payment_events (provider, provider_transaction_id, status, payload) values ($1, $2, $3, $4::jsonb)', [provider, providerTransactionId, status, rawBody.toString('utf8')]);
    if (kind === 'payout') return this.payouts.settleCallback(providerTransactionId, status, parsed.data.failureReason);
    return this.db.tx(async (q) => {
      const intent = (await q<IntentRow>('select * from payment_intents where provider_transaction_id = $1 for update', [providerTransactionId])).rows[0];
      if (!intent) throw notFound('Payment');
      if (intent.status !== 'pending') return { received: true, duplicate: true, status: intent.status };
      if (status === 'SUCCESS') {
        await q("update payment_intents set status = 'paid', updated_at = now() where id = $1", [intent.id]);
        await this.trips.setPaymentState(q, intent.trip_id, 'paid', { intentId: intent.id, providerTransactionId });
        await this.trips.postMpesaCompletion(q, intent.trip_id);
        this.logger.log(`payment ${intent.id} verified for trip ${intent.trip_id}`);
        return { received: true, status: 'paid' };
      }
      await q("update payment_intents set status = 'failed', failure_reason = $2, updated_at = now() where id = $1", [intent.id, parsed.data.failureReason ?? 'FAILED']);
      await this.trips.setPaymentState(q, intent.trip_id, 'failed', { intentId: intent.id, reason: parsed.data.failureReason ?? 'FAILED' });
      return { received: true, status: 'failed' };
    });
  }
}
