import { Inject, Injectable, Logger } from '@nestjs/common';
import { refundEntry, payoutEntry } from '@njia/domain';
import { AuthUser } from '../common/auth.decorators.js';
import { AuditService } from '../common/audit.js';
import { badRequest, conflict, notFound } from '../common/errors.js';
import { newId } from '../common/ids.js';
import { DB } from '../db/db.js';
import type { Db, Tx } from '../db/db.js';
import { postEntry } from '../ledger/sql-ledger.js';
import { TripsService } from '../trips/trips.service.js';
import { PaymentProvider } from './payment.provider.js';

export interface PayoutRow {
  id: string;
  driver_id: string;
  amount_minor: number;
  currency: string;
  status: 'pending' | 'paid' | 'failed';
  provider: string;
  provider_transaction_id: string | null;
  initiated_by: string;
}

/** What the ledger says the driver is owed, net of cash they hold. */
export async function driverPosition(q: Db['query'], driverId: string): Promise<{ payableMinor: number; cashHeldMinor: number; dueMinor: number }> {
  const res = await q<{ payable: string; cash: string }>(
    `select coalesce(sum(case when account like 'driver_payable%' then credit_minor - debit_minor else 0 end), 0)::text as payable,
            coalesce(sum(case when account like 'driver_cash_receivable%' then debit_minor - credit_minor else 0 end), 0)::text as cash
       from journal_lines where account like $1 or account like $2`,
    [`driver_payable:${driverId}`, `driver_cash_receivable:${driverId}`],
  );
  const payable = Number(res.rows[0]?.payable ?? 0);
  const cash = Number(res.rows[0]?.cash ?? 0);
  return { payableMinor: payable, cashHeldMinor: cash, dueMinor: payable - cash };
}

/**
 * The money desk: driver payouts and passenger refunds.
 *
 * A payout is requested here but the money only leaves on a *verified*
 * provider callback (the same rule as every other payment). A refund is
 * admin-initiated with a reason, takes back the driver net and the platform
 * fee, credits what the passenger is owed, and marks the trip refunded.
 * Both are audit-log records in the same transaction.
 */
@Injectable()
export class PayoutsService {
  private readonly logger = new Logger(PayoutsService.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly provider: PaymentProvider,
    private readonly trips: TripsService,
    private readonly audit: AuditService,
  ) {}

  /** Starts a payout to a driver. Amount defaults to everything they are owed. */
  async initiate(actor: AuthUser, input: { driverId: string; amountMinor?: number }): Promise<Record<string, unknown>> {
    return this.db.tx(async (q) => {
      const driver = (await q<{ user_id: string }>('select user_id from drivers where user_id = $1 for update', [input.driverId])).rows[0];
      if (!driver) throw notFound('Driver');
      const position = await driverPosition(q, input.driverId);
      if (position.dueMinor <= 0) throw conflict('NOTHING_DUE', 'This driver has no payout due. Net of the cash they hold, the platform owes them nothing.');
      const amountMinor = input.amountMinor ?? position.dueMinor;
      if (amountMinor <= 0) throw badRequest('VALIDATION', 'The payout amount must be positive.');
      if (amountMinor > position.dueMinor) {
        throw conflict('EXCEEDS_DUE', 'The payout exceeds what this driver is owed.', { dueMinor: position.dueMinor });
      }
      const payoutId = newId('payout');
      const providerPayout = await this.provider.createPayout({ payoutId, driverId: input.driverId, amountMinor, currency: 'KES' });
      await q(
        'insert into payouts (id, driver_id, amount_minor, currency, status, provider, provider_transaction_id, initiated_by) values ($1,$2,$3,$4,$5,$6,$7,$8)',
        [payoutId, input.driverId, amountMinor, 'KES', 'pending', this.provider.name, providerPayout.providerTransactionId, actor.userId],
      );
      await this.audit.write(q, {
        actor,
        action: 'payout.initiate',
        subjectType: 'payout',
        subjectId: payoutId,
        detail: { driverId: input.driverId, amountMinor, dueMinor: position.dueMinor, providerTransactionId: providerPayout.providerTransactionId },
      });
      return { payoutId, driverId: input.driverId, amountMinor, currency: 'KES', status: 'pending' };
    });
  }

  /** Verified provider callback for a payout. Idempotent: a duplicate changes nothing twice. */
  async settleCallback(providerTransactionId: string, status: 'SUCCESS' | 'FAILED', failureReason?: string): Promise<Record<string, unknown>> {
    return this.db.tx(async (q) => {
      const payout = (await q<PayoutRow>('select * from payouts where provider_transaction_id = $1 for update', [providerTransactionId])).rows[0];
      if (!payout) throw notFound('Payout');
      if (payout.status !== 'pending') return { received: true, duplicate: true, status: payout.status };
      if (status === 'FAILED') {
        await q("update payouts set status = 'failed', failure_reason = $2, updated_at = now() where id = $1", [payout.id, failureReason ?? 'FAILED']);
        await this.audit.write(q, { actor: null, action: 'payout.failed', subjectType: 'payout', subjectId: payout.id, detail: { providerTransactionId, reason: failureReason ?? 'FAILED' } });
        return { received: true, status: 'failed' };
      }
      const entry = await postEntry(q, payoutEntry({ payoutId: payout.id, driverId: payout.driver_id, amountMinor: payout.amount_minor, at: new Date().toISOString() }));
      await q("update payouts set status = 'paid', ledger_entry_id = $2, updated_at = now() where id = $1", [payout.id, entry.id]);
      await this.audit.write(q, { actor: null, action: 'payout.settled', subjectType: 'payout', subjectId: payout.id, detail: { providerTransactionId, ledgerEntryId: entry.id, amountMinor: payout.amount_minor } });
      this.logger.log(`payout ${payout.id} verified for driver ${payout.driver_id}`);
      return { received: true, status: 'paid' };
    });
  }

  /** Refunds a paid M-Pesa trip: takes back the driver net and the platform fee, credits the passenger. */
  async refund(actor: AuthUser, input: { tripId: string; reason: string }): Promise<Record<string, unknown>> {
    return this.db.tx(async (q: Tx) => {
      const trip = await this.trips.getRow(q, input.tripId, true);
      if (!trip) throw notFound('Trip');
      if (trip.payment_method !== 'mpesa') throw conflict('NOT_MPESA_TRIP', 'Cash trips are refunded out of band: the driver holds the money.');
      if (trip.payment_state !== 'paid') throw conflict('NOT_PAID', 'Only a paid trip can be refunded.');
      if (!trip.final_breakdown || !trip.settlement || !trip.driver_id) throw conflict('TRIP_NOT_COMPLETED', 'The trip has no final fare to refund.');
      const refundId = newId('refund');
      const entry = await postEntry(
        q,
        refundEntry({
          tripId: trip.id,
          refundId,
          driverId: trip.driver_id,
          totalMinor: trip.final_breakdown.totalMinor,
          platformFeeMinor: trip.settlement.platformFeeMinor,
          at: new Date().toISOString(),
        }),
      );
      await this.trips.setPaymentState(q, trip.id, 'refunded', { refundId, reason: input.reason });
      await this.audit.write(q, {
        actor,
        action: 'trip.refund',
        subjectType: 'trip',
        subjectId: trip.id,
        detail: { refundId, reason: input.reason, totalMinor: trip.final_breakdown.totalMinor, ledgerEntryId: entry.id },
      });
      return { refundId, tripId: trip.id, paymentState: 'refunded', totalMinor: trip.final_breakdown.totalMinor, currency: trip.final_breakdown.currency };
    });
  }
}
