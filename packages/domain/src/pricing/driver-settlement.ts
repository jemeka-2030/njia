import { Currency, mulBps } from '../money/money.js';

/**
 * Platform terms are contractual (Kenya's 18 % cap is currently unenforceable
 * after [2026] KEHC 13383) and must be shown to the driver before accepting a trip.
 */
export interface DriverTerms {
  platformFeeBps: number;
  fixedFeeMinor: number;
  effectiveFrom: string;
  termsVersion: number;
}

export interface Settlement {
  currency: Currency;
  grossMinor: number;
  platformFeeMinor: number;
  driverNetMinor: number;
  termsVersion: number;
}

export class TermsError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TermsError';
  }
}

export function validateDriverTerms(terms: DriverTerms): DriverTerms {
  if (!Number.isSafeInteger(terms.platformFeeBps) || terms.platformFeeBps < 0 || terms.platformFeeBps >= 10000) {
    throw new TermsError('platformFeeBps must be 0–9999');
  }
  if (!Number.isSafeInteger(terms.fixedFeeMinor) || terms.fixedFeeMinor < 0) throw new TermsError('fixedFeeMinor must be a non-negative integer');
  if (!Number.isSafeInteger(terms.termsVersion) || terms.termsVersion < 1) throw new TermsError('termsVersion must be ≥ 1');
  return terms;
}

/** "Take-home first": the driver's net is the hero number, computed, never typed in. */
export function settleTrip(totalMinor: number, currency: Currency, terms: DriverTerms): Settlement {
  if (!Number.isSafeInteger(totalMinor) || totalMinor < 0) throw new TermsError('totalMinor must be a non-negative integer');
  const platformFeeMinor = Math.min(totalMinor, mulBps(totalMinor, terms.platformFeeBps) + terms.fixedFeeMinor);
  return { currency, grossMinor: totalMinor, platformFeeMinor, driverNetMinor: totalMinor - platformFeeMinor, termsVersion: terms.termsVersion };
}
