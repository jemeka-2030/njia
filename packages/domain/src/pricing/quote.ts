import { createHash } from 'node:crypto';
import { Currency } from '../money/money';
import { FareRule, TripClass, isFareRuleActive } from './fare-rules';
import { FareBreakdown, FareInput, computeFare } from './calculator';

export interface Place {
  lat: number;
  lng: number;
  name?: string;
  /** Set when the pickup is a verified Njia Stage. */
  stageId?: string;
}

export interface RouteEstimate {
  distanceMeters: number;
  durationSeconds: number;
  /** Which map provider produced the estimate. */
  provider: string;
}

export interface QuoteCore {
  ruleId: string;
  ruleVersion: number;
  currency: Currency;
  tripClass: TripClass;
  origin: Place;
  destination: Place;
  stops: Place[];
  estimate: RouteEstimate;
  breakdown: FareBreakdown;
  totalMinor: number;
}

/** "The receipt before the ride": itemised, versioned and time-limited. */
export interface Quote extends QuoteCore {
  id: string;
  issuedAt: string;
  expiresAt: string;
  fingerprint: string;
}

const round5 = (n: number) => Math.round(n * 1e5) / 1e5;

/** Canonical place: 5 decimals (~1 m) so identical points always hash alike. */
function canonicalPlace(p: Place) {
  return { lat: round5(p.lat), lng: round5(p.lng), stageId: p.stageId ?? null };
}

/** SHA-256 of the canonical quote core. Stored with the quote and checked at booking. */
export function quoteFingerprint(core: QuoteCore): string {
  const canonical = {
    ruleId: core.ruleId,
    ruleVersion: core.ruleVersion,
    currency: core.currency,
    tripClass: core.tripClass,
    origin: canonicalPlace(core.origin),
    destination: canonicalPlace(core.destination),
    stops: core.stops.map(canonicalPlace),
    estimate: { d: Math.round(core.estimate.distanceMeters), t: Math.round(core.estimate.durationSeconds) },
    totalMinor: core.totalMinor,
    lines: core.breakdown.lines.map((l) => [l.code, l.amountMinor]),
  };
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

export interface CreateQuoteParams {
  id: string;
  rule: FareRule;
  tripClass: TripClass;
  origin: Place;
  destination: Place;
  stops?: Place[];
  estimate: RouteEstimate;
  /** ISO date-time. */
  startedAt: string;
  issuedAt: Date;
}

export function createQuote(p: CreateQuoteParams): Quote {
  const stops = p.stops ?? [];
  if (stops.length > p.rule.maxStops) throw new Error(`at most ${p.rule.maxStops} stops allowed`);
  if (p.estimate.distanceMeters < 0 || p.estimate.durationSeconds < 0) throw new Error('estimate must be non-negative');
  const breakdown = computeFare(p.rule, p.tripClass, {
    distanceMeters: p.estimate.distanceMeters,
    durationSeconds: p.estimate.durationSeconds,
    startedAt: p.startedAt,
  });
  const core: QuoteCore = {
    ruleId: p.rule.id,
    ruleVersion: p.rule.version,
    currency: p.rule.currency,
    tripClass: p.tripClass,
    origin: p.origin,
    destination: p.destination,
    stops,
    estimate: p.estimate,
    breakdown,
    totalMinor: breakdown.totalMinor,
  };
  const expiresMs = p.issuedAt.getTime() + p.rule.quoteTtlSeconds * 1000;
  return {
    ...core,
    id: p.id,
    issuedAt: p.issuedAt.toISOString(),
    expiresAt: new Date(expiresMs).toISOString(),
    fingerprint: quoteFingerprint(core),
  };
}

export type QuoteRejection = 'QUOTE_EXPIRED' | 'QUOTE_OUTDATED' | 'QUOTE_TAMPERED' | 'QUOTE_MISMATCH';

export interface QuoteRequest {
  tripClass: TripClass;
  origin: Place;
  destination: Place;
  stops: Place[];
}

/**
 * The gate at booking. A quote is usable only when it is unexpired, was made
 * with the currently active rule version, is intact, and matches what the
 * passenger is asking for.
 */
export function validateQuote(
  quote: Quote,
  activeRule: FareRule,
  request: QuoteRequest,
  now: Date,
): { ok: true } | { ok: false; reason: QuoteRejection } {
  if (now.getTime() >= Date.parse(quote.expiresAt)) return { ok: false, reason: 'QUOTE_EXPIRED' };
  if (quote.ruleId !== activeRule.id || quote.ruleVersion !== activeRule.version || !isFareRuleActive(activeRule, now)) {
    return { ok: false, reason: 'QUOTE_OUTDATED' };
  }
  if (quote.fingerprint !== quoteFingerprint(quote)) return { ok: false, reason: 'QUOTE_TAMPERED' };
  const same = (a: Place, b: Place) => round5(a.lat) === round5(b.lat) && round5(a.lng) === round5(b.lng) && (a.stageId ?? null) === (b.stageId ?? null);
  if (
    request.tripClass !== quote.tripClass ||
    !same(request.origin, quote.origin) ||
    !same(request.destination, quote.destination) ||
    request.stops.length !== quote.stops.length
  ) {
    return { ok: false, reason: 'QUOTE_MISMATCH' };
  }
  return { ok: true };
}
