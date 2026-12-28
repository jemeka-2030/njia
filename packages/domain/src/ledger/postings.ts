import { Currency } from '../money/money.js';
import { EntryDraft } from './journal.js';
import { Balance, Ledger } from './ledger.js';
import { PROVIDER_CLEARING, PLATFORM_REVENUE, driverCashReceivable, driverPayable } from './accounts.js';

export type TripPaymentMethod = 'cash' | 'mpesa';

/** The driver's net and the platform's fee must add up to the fare. */
export function assertSplits(totalMinor: number, platformFeeMinor: number): number {
  const net = totalMinor - platformFeeMinor;
  if (!Number.isSafeInteger(totalMinor) || !Number.isSafeInteger(platformFeeMinor) || totalMinor < 0 || platformFeeMinor < 0 || net < 0) {
    throw new Error('fare, fee and net must be non-negative integers');
  }
  return net;
}

/**
 * Recognises a completed trip.
 *  - mpesa: the provider collected the fare from the passenger → platform clearing is debited.
 *  - cash:  the driver holds the fare → the driver's cash receivable is debited.
 * Platform revenue and the driver's payable are credited in both cases.
 */
export function tripCompletionEntry(p: {
  tripId: string;
  paymentMethod: TripPaymentMethod;
  totalMinor: number;
  platformFeeMinor: number;
  driverId: string;
  at: string;
  currency?: Currency;
  paymentReference?: string;
}): EntryDraft {
  const net = assertSplits(p.totalMinor, p.platformFeeMinor);
  const receivable = p.paymentMethod === 'cash' ? driverCashReceivable(p.driverId) : PROVIDER_CLEARING;
  return {
    id: `je_trip_${p.tripId}`,
    idempotencyKey: `trip:${p.tripId}:completion`,
    occurredAt: p.at,
    description: p.paymentMethod === 'cash' ? 'Trip completed, paid cash (driver holds fare)' : 'Trip completed, paid M-Pesa',
    currency: p.currency ?? 'KES',
    sourceType: 'trip',
    sourceId: p.tripId,
    lines: [
      { account: receivable, debitMinor: p.totalMinor, creditMinor: 0 },
      { account: PLATFORM_REVENUE, debitMinor: 0, creditMinor: p.platformFeeMinor },
      { account: driverPayable(p.driverId), debitMinor: 0, creditMinor: net },
    ],
  };
}

/** Cash the driver hands in (via M-Pesa or an agent) settles what they collected. */
export function cashSettlementEntry(p: { driverId: string; amountMinor: number; reference: string; at: string }): EntryDraft {
  if (!Number.isSafeInteger(p.amountMinor) || p.amountMinor <= 0) throw new Error('amount must be a positive integer');
  return {
    id: `je_cashsettle_${p.reference}`,
    idempotencyKey: `cash-settlement:${p.reference}`,
    occurredAt: p.at,
    description: 'Driver cash settlement',
    currency: 'KES',
    sourceType: 'cash_settlement',
    sourceId: p.reference,
    lines: [
      { account: PROVIDER_CLEARING, debitMinor: p.amountMinor, creditMinor: 0 },
      { account: driverCashReceivable(p.driverId), debitMinor: 0, creditMinor: p.amountMinor },
    ],
  };
}

/** Money leaves the platform to the driver (M-Pesa B2C). */
export function payoutEntry(p: { payoutId: string; driverId: string; amountMinor: number; at: string }): EntryDraft {
  if (!Number.isSafeInteger(p.amountMinor) || p.amountMinor <= 0) throw new Error('amount must be a positive integer');
  return {
    id: `je_payout_${p.payoutId}`,
    idempotencyKey: `payout:${p.payoutId}`,
    occurredAt: p.at,
    description: 'Driver payout',
    currency: 'KES',
    sourceType: 'payout',
    sourceId: p.payoutId,
    lines: [
      { account: driverPayable(p.driverId), debitMinor: p.amountMinor, creditMinor: 0 },
      { account: PROVIDER_CLEARING, debitMinor: 0, creditMinor: p.amountMinor },
    ],
  };
}

/** Passenger refund: the driver's net and the platform fee are taken back and returned via the provider. */
export function refundEntry(p: { tripId: string; refundId: string; driverId: string; totalMinor: number; platformFeeMinor: number; at: string }): EntryDraft {
  const net = assertSplits(p.totalMinor, p.platformFeeMinor);
  return {
    id: `je_refund_${p.refundId}`,
    idempotencyKey: `refund:${p.refundId}`,
    occurredAt: p.at,
    description: 'Refund to passenger',
    currency: 'KES',
    sourceType: 'refund',
    sourceId: p.refundId,
    lines: [
      { account: driverPayable(p.driverId), debitMinor: net, creditMinor: 0 },
      { account: PLATFORM_REVENUE, debitMinor: p.platformFeeMinor, creditMinor: 0 },
      { account: PROVIDER_CLEARING, debitMinor: 0, creditMinor: p.totalMinor },
    ],
  };
}

/**
 * What the platform owes the driver right now, net of cash they collected.
 * Positive = payout is due. Negative = the driver owes the platform (cash collected).
 */
export function driverPosition(ledger: Ledger, driverId: string, currency: Currency = 'KES'): { payableMinor: number; cashHeldMinor: number; positionMinor: number } {
  const payableBalance: Balance = ledger.balance(driverPayable(driverId), currency);
  const cashBalance: Balance = ledger.balance(driverCashReceivable(driverId), currency);
  const payableMinor = payableBalance.creditMinor - payableBalance.debitMinor;
  const cashHeldMinor = cashBalance.debitMinor - cashBalance.creditMinor;
  return { payableMinor, cashHeldMinor, positionMinor: payableMinor - cashHeldMinor };
}

