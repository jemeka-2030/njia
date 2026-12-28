import { Currency, mulBps, roundHalfUp } from '../money/money.js';
import { FareRule, TripClass, isHourInWindow } from './fare-rules.js';

export type FareLineCode =
  | 'BASE'
  | 'DISTANCE'
  | 'TIME'
  | 'NIGHT'
  | 'WAITING'
  | 'DISCOUNT'
  | 'MINIMUM_FARE'
  | 'BOOKING_LEVY';

export interface FareLine {
  code: FareLineCode;
  label: string;
  /** Positive for charges, negative for discounts. Never zero. */
  amountMinor: number;
}

export interface FareInput {
  distanceMeters: number;
  durationSeconds: number;
  /** ISO date-time the ride starts — decides time-window surcharges. */
  startedAt: string;
  waitingMinutes?: number;
  /** IANA zone used for the clock. Defaults to Nairobi. */
  timeZone?: string;
}

/** The itemised receipt behind every quote and every final fare. */
export interface FareBreakdown {
  currency: Currency;
  tripClass: TripClass;
  ruleVersion: number;
  lines: FareLine[];
  /** Ride fare (after minimum and discounts) — the part a driver's fee applies to. */
  rideMinor: number;
  levyMinor: number;
  totalMinor: number;
}

export class FareInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'FareInputError';
  }
}

/** Local hour (0–23) of an ISO date-time in a zone. */
export function localHour(iso: string, timeZone = 'Africa/Nairobi'): number {
  const hour = new Intl.DateTimeFormat('en-GB', { timeZone, hour: 'numeric', hourCycle: 'h23' }).format(new Date(iso));
  const h = Number.parseInt(hour, 10);
  if (Number.isNaN(h)) throw new FareInputError(`cannot read hour for ${iso}`);
  return h;
}

/**
 * Deterministic fare computation. Every line is rounded half-up to whole cents;
 * the total is the sum of the lines, so a receipt always adds up.
 */
export function computeFare(rule: FareRule, tripClass: TripClass, input: FareInput): FareBreakdown {
  if (!Number.isFinite(input.distanceMeters) || input.distanceMeters < 0) throw new FareInputError('distanceMeters must be ≥ 0');
  if (!Number.isFinite(input.durationSeconds) || input.durationSeconds < 0) throw new FareInputError('durationSeconds must be ≥ 0');
  if (Number.isNaN(Date.parse(input.startedAt))) throw new FareInputError('startedAt must be an ISO date-time');
  const waiting = input.waitingMinutes ?? 0;
  if (!Number.isFinite(waiting) || waiting < 0) throw new FareInputError('waitingMinutes must be ≥ 0');
  const cls = rule.classes[tripClass];
  if (!cls) throw new FareInputError(`unknown trip class ${tripClass}`);

  const mult = cls.multiplierBps;
  const km = input.distanceMeters / 1000;
  const minutes = input.durationSeconds / 60;
  const lines: FareLine[] = [];
  const push = (code: FareLineCode, label: string, amountMinor: number) => {
    if (amountMinor !== 0) lines.push({ code, label, amountMinor });
  };

  const base = mulBps(rule.baseFareMinor, mult);
  const distance = roundHalfUp((rule.perKmMinor * mult * km) / 10000);
  const time = roundHalfUp((rule.perMinuteMinor * mult * minutes) / 10000);
  push('BASE', 'Base fare', base);
  push('DISTANCE', `Distance · ${km.toFixed(1)} km`, distance);
  push('TIME', `Time · ${Math.ceil(minutes)} min`, time);
  let ride = base + distance + time;

  if (rule.night && isHourInWindow(localHour(input.startedAt, input.timeZone), rule.night.startHour, rule.night.endHour)) {
    const night = mulBps(ride, rule.night.percentBps);
    push('NIGHT', `Night ${String(rule.night.startHour).padStart(2, '0')}:00–${String(rule.night.endHour).padStart(2, '0')}:00`, night);
    ride += night;
  }

  if (rule.waiting && waiting > rule.waiting.freeMinutes) {
    const waitingMinor = roundHalfUp((rule.waiting.perMinuteMinor * mult * (waiting - rule.waiting.freeMinutes)) / 10000);
    push('WAITING', `Waiting · ${Math.ceil(waiting - rule.waiting.freeMinutes)} min`, waitingMinor);
    ride += waitingMinor;
  }

  if (rule.discountBps) {
    const discount = mulBps(ride, rule.discountBps);
    push('DISCOUNT', 'Promotion', -discount);
    ride -= discount;
  }

  if (ride < rule.minimumFareMinor) {
    const topUp = rule.minimumFareMinor - ride;
    push('MINIMUM_FARE', 'Minimum fare', topUp);
    ride += topUp;
  }

  push('BOOKING_LEVY', 'Booking levy', rule.bookingLevyMinor);
  const levyMinor = rule.bookingLevyMinor;

  return {
    currency: rule.currency,
    tripClass,
    ruleVersion: rule.version,
    lines,
    rideMinor: ride,
    levyMinor,
    totalMinor: ride + levyMinor,
  };
}

export const sumLines = (lines: FareLine[]): number => lines.reduce((sum, l) => sum + l.amountMinor, 0);
