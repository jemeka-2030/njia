import { Currency } from '../money/money.js';

/** Ride classes — Njia's own names. Tatu = 3 seats, Jamaa = family/XL, Bora = premium. */
export const TRIP_CLASSES = ['tatu', 'jamaa', 'bora'] as const;
export type TripClass = (typeof TRIP_CLASSES)[number];

export function isTripClass(value: unknown): value is TripClass {
  return typeof value === 'string' && (TRIP_CLASSES as readonly string[]).includes(value);
}

export interface ClassRule {
  multiplierBps: number;
  seats: number;
  label: string;
}

/** e.g. 22:00–05:00. Wraps midnight when end < start. */
export interface NightRule {
  startHour: number;
  endHour: number;
  percentBps: number;
}

export interface WaitingRule {
  freeMinutes: number;
  perMinuteMinor: number;
}

/**
 * A versioned fare rule. The Fare Studio activates versions centrally;
 * quotes record the version they were computed with.
 */
export interface FareRule {
  id: string;
  version: number;
  currency: Currency;
  effectiveFrom: string;
  effectiveTo?: string;
  baseFareMinor: number;
  perKmMinor: number;
  perMinuteMinor: number;
  minimumFareMinor: number;
  bookingLevyMinor: number;
  classes: Record<TripClass, ClassRule>;
  night?: NightRule;
  waiting?: WaitingRule;
  /** Promotion as basis points off the ride fare (not off the levy). */
  discountBps?: number;
  quoteTtlSeconds: number;
  maxStops: number;
}

export class FareRuleError extends Error {
  constructor(
    public readonly code: 'INVALID' | 'NOT_ACTIVE',
    message: string,
  ) {
    super(message);
    this.name = 'FareRuleError';
  }
}

function nonNeg(v: number, what: string) {
  if (!Number.isSafeInteger(v) || v < 0) throw new FareRuleError('INVALID', `${what} must be a non-negative integer, got ${v}`);
}

/** Validates structure. Call before use and when a new version is loaded. */
export function validateFareRule(rule: FareRule): FareRule {
  if (!rule.id || !Number.isSafeInteger(rule.version) || rule.version < 1) throw new FareRuleError('INVALID', 'id and a positive integer version are required');
  if (rule.currency !== 'KES') throw new FareRuleError('INVALID', `unsupported currency ${rule.currency}`);
  if (Number.isNaN(Date.parse(rule.effectiveFrom))) throw new FareRuleError('INVALID', 'effectiveFrom must be an ISO date');
  if (rule.effectiveTo !== undefined && Number.isNaN(Date.parse(rule.effectiveTo))) throw new FareRuleError('INVALID', 'effectiveTo must be an ISO date');
  if (rule.effectiveTo !== undefined && Date.parse(rule.effectiveTo) <= Date.parse(rule.effectiveFrom)) throw new FareRuleError('INVALID', 'effectiveTo must be after effectiveFrom');
  for (const k of ['baseFareMinor', 'perKmMinor', 'perMinuteMinor', 'minimumFareMinor', 'bookingLevyMinor'] as const) nonNeg(rule[k], k);
  if (rule.quoteTtlSeconds < 30 || !Number.isSafeInteger(rule.quoteTtlSeconds)) throw new FareRuleError('INVALID', 'quoteTtlSeconds must be an integer ≥ 30');
  if (!Number.isSafeInteger(rule.maxStops) || rule.maxStops < 0) throw new FareRuleError('INVALID', 'maxStops must be a non-negative integer');
  for (const cls of TRIP_CLASSES) {
    const c = rule.classes[cls];
    if (!c) throw new FareRuleError('INVALID', `missing class ${cls}`);
    if (!Number.isSafeInteger(c.multiplierBps) || c.multiplierBps <= 0) throw new FareRuleError('INVALID', `class ${cls} multiplierBps must be a positive integer`);
    if (!Number.isSafeInteger(c.seats) || c.seats < 1) throw new FareRuleError('INVALID', `class ${cls} seats must be ≥ 1`);
  }
  if (rule.classes.jamaa.seats <= rule.classes.tatu.seats) throw new FareRuleError('INVALID', 'jamaa must seat more than tatu');
  if (rule.night) {
    const { startHour, endHour, percentBps } = rule.night;
    if (![startHour, endHour].every((h) => Number.isInteger(h) && h >= 0 && h < 24) || startHour === endHour) throw new FareRuleError('INVALID', 'night window needs two distinct hours 0–23');
    if (!Number.isSafeInteger(percentBps) || percentBps < 0) throw new FareRuleError('INVALID', 'night percentBps must be a non-negative integer');
  }
  if (rule.waiting) {
    if (!Number.isSafeInteger(rule.waiting.freeMinutes) || rule.waiting.freeMinutes < 0) throw new FareRuleError('INVALID', 'waiting.freeMinutes must be a non-negative integer');
    nonNeg(rule.waiting.perMinuteMinor, 'waiting.perMinuteMinor');
  }
  if (rule.discountBps !== undefined && (!Number.isSafeInteger(rule.discountBps) || rule.discountBps < 0 || rule.discountBps >= 10000)) {
    throw new FareRuleError('INVALID', 'discountBps must be 0–9999');
  }
  return rule;
}

export function isHourInWindow(hour: number, startHour: number, endHour: number): boolean {
  const h = ((hour % 24) + 24) % 24;
  return startHour < endHour ? h >= startHour && h < endHour : h >= startHour || h < endHour;
}

/** True when the rule is the active version at `at` (inclusive start, exclusive end). */
export function isFareRuleActive(rule: FareRule, at: Date): boolean {
  const t = at.getTime();
  if (t < Date.parse(rule.effectiveFrom)) return false;
  return rule.effectiveTo === undefined || t < Date.parse(rule.effectiveTo);
}
