import { Currency } from '../money/money.js';
import { FareRule } from '../pricing/fare-rules.js';

export type { FareRule };

/** Shared, realistic Nairobi-ish values. Illustrative only — real fares come from the Fare Studio. */
export const sampleRule: FareRule = {
  id: 'nairobi-standard',
  version: 1,
  currency: 'KES' as Currency,
  effectiveFrom: '2026-12-01T00:00:00.000Z',
  baseFareMinor: 30000,
  perKmMinor: 5500,
  perMinuteMinor: 1500,
  minimumFareMinor: 50000,
  bookingLevyMinor: 1000,
  classes: {
    tatu: { multiplierBps: 10000, seats: 3, label: 'Tatu' },
    jamaa: { multiplierBps: 13500, seats: 6, label: 'Jamaa' },
    bora: { multiplierBps: 16000, seats: 3, label: 'Bora' },
  },
  night: { startHour: 22, endHour: 5, percentBps: 1500 },
  waiting: { freeMinutes: 3, perMinuteMinor: 2000 },
  quoteTtlSeconds: 600,
  maxStops: 2,
};

export const driverTerms = { platformFeeBps: 1000, fixedFeeMinor: 0, effectiveFrom: '2026-12-01T00:00:00.000Z', termsVersion: 1 };
