import { OfferRoundError, attemptsMade, currentOffer, offerIdFor, openRound, settle, expireIfStale } from './offer-chain.js';

const IDS = ['a', 'b', 'c'];
const TTL = 12_000;
const T0 = 1_000_000;

describe('offer round — one driver at a time', () => {
  it('opens with an offer to the top-ranked driver', () => {
    const r = openRound('trip_1', IDS, TTL, T0);
    expect(r.status).toBe('open');
    expect(currentOffer(r)).toMatchObject({ offerId: 'trip_1.r0o0', driverId: 'a', outcome: null, offeredAtMs: T0, expiresAtMs: T0 + TTL });
    expect(attemptsMade(r)).toBe(1);
  });

  it('a decline moves to the next candidate with a fresh timer', () => {
    const r = settle(openRound('trip_1', IDS, TTL, T0), 'a', 'DECLINED', T0 + 3_000);
    expect(r.attempts[0]).toMatchObject({ driverId: 'a', outcome: 'DECLINED', settledAtMs: T0 + 3_000 });
    expect(currentOffer(r)).toMatchObject({ driverId: 'b', offeredAtMs: T0 + 3_000, expiresAtMs: T0 + 3_000 + TTL });
  });

  it('an acceptance closes the round as matched', () => {
    const r = settle(settle(openRound('trip_1', IDS, TTL, T0), 'a', 'DECLINED', T0 + 1), 'b', 'ACCEPTED', T0 + 2);
    expect(r.status).toBe('matched');
    expect(currentOffer(r)).toBeNull();
    expect(r.attempts.map((a) => a.outcome)).toEqual(['DECLINED', 'ACCEPTED']);
  });

  it('runs out of candidates and ends exhausted', () => {
    let r = openRound('trip_1', IDS, TTL, T0);
    for (let i = 0; i < IDS.length; i++) r = expireIfStale(r, currentOffer(r)!.expiresAtMs);
    expect(r.status).toBe('exhausted');
    expect(r.attempts.map((a) => a.outcome)).toEqual(['EXPIRED', 'EXPIRED', 'EXPIRED']);
    expect(offerIdFor('trip_1', 2)).toBe('trip_1.r0o2');
  });

  it('an empty candidate list is exhausted immediately', () => {
    expect(openRound('trip_1', [], TTL, T0)).toMatchObject({ status: 'exhausted', attempts: [] });
  });

  it('a lost claim (race) behaves like a decline', () => {
    const r = settle(openRound('trip_1', IDS, TTL, T0), 'a', 'LOST', T0 + 1);
    expect(currentOffer(r)?.driverId).toBe('b');
    expect(r.attempts[0].outcome).toBe('LOST');
  });
});

describe('offer round — expiry', () => {
  it('does nothing before the deadline', () => {
    const r = openRound('trip_1', IDS, TTL, T0);
    expect(expireIfStale(r, T0 + TTL - 1)).toBe(r);
  });

  it('expires at the deadline and offers to the next driver', () => {
    const r = expireIfStale(openRound('trip_1', IDS, TTL, T0), T0 + TTL);
    expect(r.attempts[0]).toMatchObject({ outcome: 'EXPIRED', settledAtMs: T0 + TTL });
    expect(currentOffer(r)?.driverId).toBe('b');
  });

  it('cascades when a whole round has long since timed out', () => {
    // Each tick expires the offer open at that moment, so a stalled round drains one candidate per tick.
    const t1 = expireIfStale(openRound('trip_1', IDS, TTL, T0), T0 + 30_000);
    const t2 = expireIfStale(t1, T0 + 60_000);
    const r = expireIfStale(t2, T0 + 90_000);
    expect([t1.status, t2.status, r.status]).toEqual(['open', 'open', 'exhausted']);
  });

  it('is a no-op on a closed round', () => {
    const r = settle(openRound('trip_1', IDS, TTL, T0), 'a', 'ACCEPTED', T0 + 1);
    expect(expireIfStale(r, T0 + 10_000)).toBe(r);
  });
});

describe('offer round — guards', () => {
  it('only the driver holding the open offer can respond', () => {
    const r = openRound('trip_1', IDS, TTL, T0);
    expect(() => settle(r, 'b', 'ACCEPTED', T0 + 1)).toThrow(OfferRoundError);
    expect(() => settle(r, 'b', 'ACCEPTED', T0 + 1)).toThrow(/another driver/);
  });

  it('cannot settle twice', () => {
    const once = settle(openRound('trip_1', IDS, TTL, T0), 'a', 'DECLINED', T0 + 1);
    expect(() => settle(once, 'a', 'ACCEPTED', T0 + 2)).toThrow(/held by another driver/);
    const matched = settle(openRound('trip_1', IDS, TTL, T0), 'a', 'ACCEPTED', T0 + 1);
    expect(() => settle(matched, 'a', 'DECLINED', T0 + 2)).toThrow(OfferRoundError);
    expect(() => settle(matched, 'a', 'DECLINED', T0 + 2)).toThrow(/no open offer/);
  });

  it('rejects a nonsensical TTL and leaves rounds immutable', () => {
    expect(() => openRound('trip_1', IDS, 0, T0)).toThrow(/ttl/);
    expect(() => openRound('trip_1', IDS, TTL, T0, 'bad tag')).toThrow(/tag/);
    expect(currentOffer(openRound('trip_1', IDS, TTL, T0, 'ab12'))?.offerId).toBe('trip_1.rab12o0');
    const r = openRound('trip_1', IDS, TTL, T0);
    const before = JSON.stringify(r);
    settle(r, 'a', 'DECLINED', T0 + 1);
    expect(JSON.stringify(r)).toBe(before);
  });
});
