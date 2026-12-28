/**
 * One driver at a time: an offer round walks the ranked candidates in order,
 * giving each a time-limited offer, until one accepts or the list is exhausted.
 * The round is a pure value; persistence and the atomic claim live in the service.
 */
export type OfferOutcome = 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | 'LOST';

export interface OfferAttempt {
  offerId: string;
  driverId: string;
  /** Null while the offer is open. */
  outcome: OfferOutcome | null;
  offeredAtMs: number;
  expiresAtMs: number;
  settledAtMs: number | null;
}

export type RoundStatus = 'open' | 'matched' | 'exhausted';

export interface OfferRound {
  tripId: string;
  /** Distinguishes rounds for the same trip (reassignment, retry) so offer ids never collide. */
  tag: string;
  candidateIds: string[];
  ttlMs: number;
  status: RoundStatus;
  attempts: OfferAttempt[];
}

export class OfferRoundError extends Error {
  constructor(
    public readonly code: 'NO_OPEN_OFFER' | 'WRONG_DRIVER' | 'ROUND_CLOSED',
    message: string,
  ) {
    super(message);
    this.name = 'OfferRoundError';
  }
}

/** URL-safe and unique across rounds: `<trip>.r<tag>o<index>`. Never use `#` — clients cut it as a fragment. */
export const offerIdFor = (tripId: string, index: number, tag = '0') => `${tripId}.r${tag}o${index}`;

export function currentOffer(round: OfferRound): OfferAttempt | null {
  const last = round.attempts[round.attempts.length - 1];
  return last && last.outcome === null ? last : null;
}

/** Opens a round and makes the first offer immediately. */
export function openRound(tripId: string, candidateIds: string[], ttlMs: number, nowMs: number, tag = '0'): OfferRound {
  if (!/^[a-z0-9]{1,8}$/.test(tag)) throw new Error('round tag must be 1–8 lowercase alphanumeric characters');
  if (!Number.isSafeInteger(ttlMs) || ttlMs <= 0) throw new Error('ttlMs must be a positive integer');
  const base: OfferRound = { tripId, tag, candidateIds, ttlMs, status: candidateIds.length ? 'open' : 'exhausted', attempts: [] };
  return candidateIds.length ? advance(base, nowMs) : base;
}

function advance(round: OfferRound, nowMs: number): OfferRound {
  const index = round.attempts.length;
  if (index >= round.candidateIds.length) return { ...round, status: 'exhausted' };
  const attempt: OfferAttempt = {
    offerId: offerIdFor(round.tripId, index, round.tag),
    driverId: round.candidateIds[index],
    outcome: null,
    offeredAtMs: nowMs,
    expiresAtMs: nowMs + round.ttlMs,
    settledAtMs: null,
  };
  return { ...round, attempts: [...round.attempts, attempt], status: 'open' };
}

/** Closes an expired offer and moves on. Safe to call when nothing is due. */
export function expireIfStale(round: OfferRound, nowMs: number): OfferRound {
  const open = currentOffer(round);
  if (!open || nowMs < open.expiresAtMs) return round;
  const attempts = round.attempts.map((a) => (a.offerId === open.offerId ? { ...a, outcome: 'EXPIRED' as const, settledAtMs: open.expiresAtMs } : a));
  return advance({ ...round, attempts }, nowMs);
}

/** Records the driver's decision (or that the claim was lost to a race) and continues the chain. */
export function settle(round: OfferRound, driverId: string, outcome: Exclude<OfferOutcome, 'EXPIRED'>, nowMs: number): OfferRound {
  const open = currentOffer(round);
  if (!open) throw new OfferRoundError(round.status === 'matched' ? 'ROUND_CLOSED' : 'NO_OPEN_OFFER', 'no open offer on this round');
  if (open.driverId !== driverId) throw new OfferRoundError('WRONG_DRIVER', 'offer is held by another driver');
  const attempts = round.attempts.map((a) => (a.offerId === open.offerId ? { ...a, outcome, settledAtMs: nowMs } : a));
  if (outcome === 'ACCEPTED') return { ...round, attempts, status: 'matched' };
  return advance({ ...round, attempts }, nowMs);
}

/** Number of drivers who have been offered so far, for "no driver found" reporting. */
export const attemptsMade = (round: OfferRound) => round.attempts.length;
