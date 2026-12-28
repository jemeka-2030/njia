import { Quote, createQuote, quoteFingerprint, validateQuote } from './quote.js';
import { explainFareChange } from './adjustments.js';
import { DriverTerms, settleTrip, validateDriverTerms } from './driver-settlement.js';
import { driverTerms, sampleRule } from '../testing/fixtures.js';

const issuedAt = new Date('2026-12-28T10:00:00Z');
const origin = { lat: -1.2921, lng: 36.8219, name: 'Quickmart East Gate', stageId: 'stage_westlands_01' };
const destination = { lat: -1.3192, lng: 36.8139, name: 'Karen' };

const make = (over: Partial<Parameters<typeof createQuote>[0]> = {}): Quote =>
  createQuote({
    id: 'q_1',
    rule: sampleRule,
    tripClass: 'tatu',
    origin,
    destination,
    estimate: { distanceMeters: 15200, durationSeconds: 2100, provider: 'mock' },
    startedAt: '2026-12-28T14:00:00+03:00',
    issuedAt,
    ...over,
  });
const request = (q: Quote) => ({ tripClass: q.tripClass, origin: q.origin, destination: q.destination, stops: q.stops });

describe('createQuote — the receipt before the ride', () => {
  it('is itemised, versioned and expires after the rule TTL', () => {
    const q = make();
    expect(q.ruleVersion).toBe(1);
    expect(q.breakdown.lines.map((l) => l.code)).toEqual(['BASE', 'DISTANCE', 'TIME', 'BOOKING_LEVY']);
    expect(q.totalMinor).toBe(30000 + 55 * 15.2 * 100 + 15 * 35 * 100 + 1000);
    expect(q.expiresAt).toBe(new Date(issuedAt.getTime() + 600_000).toISOString());
  });

  it('has a stable fingerprint that changes if anything is edited', () => {
    const q = make();
    expect(q.fingerprint).toBe(quoteFingerprint(q));
    expect(q.fingerprint).toMatch(/^[0-9a-f]{64}$/);
    expect(quoteFingerprint({ ...q, totalMinor: q.totalMinor - 100 })).not.toBe(q.fingerprint);
    expect(quoteFingerprint({ ...q, estimate: { ...q.estimate, distanceMeters: q.estimate.distanceMeters + 500 } })).not.toBe(q.fingerprint);
  });

  it('ignores sub-metre coordinate noise when fingerprinting', () => {
    const a = make();
    const b = make({ origin: { ...origin, lat: origin.lat + 1e-7, lng: origin.lng - 1e-7 } });
    expect(b.fingerprint).toBe(a.fingerprint);
  });

  it('refuses more stops than the rule allows', () => {
    expect(() => make({ stops: [origin, origin, destination] })).toThrow(/stops/);
  });
});

describe('validateQuote — the booking gate', () => {
  it('accepts a fresh quote for the active rule', () => {
    const q = make();
    expect(validateQuote(q, sampleRule, request(q), new Date('2026-12-28T10:05:00Z'))).toEqual({ ok: true });
  });

  it('rejects an expired quote at the exact expiry instant', () => {
    const q = make();
    expect(validateQuote(q, sampleRule, request(q), new Date(q.expiresAt))).toEqual({ ok: false, reason: 'QUOTE_EXPIRED' });
  });

  it('rejects a quote whose rule version is no longer active', () => {
    const q = make();
    expect(validateQuote(q, { ...sampleRule, version: 2 }, request(q), new Date('2026-12-28T10:05:00Z'))).toEqual({ ok: false, reason: 'QUOTE_OUTDATED' });
  });

  it('rejects a tampered quote', () => {
    const q = make();
    const tampered = { ...q, totalMinor: q.totalMinor - 50000 };
    expect(validateQuote(tampered, sampleRule, request(tampered), new Date('2026-12-28T10:05:00Z'))).toEqual({ ok: false, reason: 'QUOTE_TAMPERED' });
  });

  it('rejects when the passenger changed class or pickup', () => {
    const q = make();
    expect(validateQuote(q, sampleRule, { ...request(q), tripClass: 'bora' }, issuedAt)).toEqual({ ok: false, reason: 'QUOTE_MISMATCH' });
    expect(validateQuote(q, sampleRule, { ...request(q), origin: { ...origin, lat: -1.3 } }, issuedAt)).toEqual({ ok: false, reason: 'QUOTE_MISMATCH' });
    expect(validateQuote(q, sampleRule, { ...request(q), stops: [origin] }, issuedAt)).toEqual({ ok: false, reason: 'QUOTE_MISMATCH' });
  });
});

describe('explainFareChange — why the fare changed', () => {
  const q = make();

  it('reports zero change for the same route', () => {
    const change = explainFareChange(q, { distanceMeters: 15200, durationSeconds: 2100, startedAt: '2026-12-28T14:00:00+03:00' }, sampleRule);
    expect(change.deltaMinor).toBe(0);
    expect(change.requiresExplanation).toBe(false);
    expect(change.lines.every((l) => l.deltaMinor === 0)).toBe(true);
  });

  it('explains a longer route line by line and flags it beyond tolerance', () => {
    const change = explainFareChange(q, { distanceMeters: 25200, durationSeconds: 3000, startedAt: '2026-12-28T14:00:00+03:00' }, sampleRule, 1000);
    const distance = change.lines.find((l) => l.code === 'DISTANCE')!;
    const time = change.lines.find((l) => l.code === 'TIME')!;
    expect(distance.deltaMinor).toBe(55 * 100 * 10); // 10 km × KSh 55
    expect(time.deltaMinor).toBe(15 * 100 * 15); // 15 min × KSh 15
    expect(change.deltaMinor).toBe(55000 + 22500);
    expect(change.quotedMinor).toBe(q.totalMinor);
    expect(change.actualMinor).toBe(q.totalMinor + change.deltaMinor);
    expect(change.requiresExplanation).toBe(true);
  });

  it('does not demand an explanation inside tolerance', () => {
    const change = explainFareChange(q, { distanceMeters: 15250, durationSeconds: 2100, startedAt: '2026-12-28T14:00:00+03:00' }, sampleRule, 1000);
    expect(change.deltaMinor).toBe(275); // 50 m × KSh 55/km
    expect(change.requiresExplanation).toBe(false);
  });

  it('shows a new line when the actual trip crossed into the night window', () => {
    const change = explainFareChange(q, { distanceMeters: 15200, durationSeconds: 2100, startedAt: '2026-12-28T22:10:00+03:00' }, sampleRule);
    expect(change.lines.find((l) => l.code === 'NIGHT')?.quotedMinor).toBe(0);
    expect(change.lines.find((l) => l.code === 'NIGHT')!.deltaMinor).toBeGreaterThan(0);
  });
});

describe('settleTrip — take-home first', () => {
  const terms: DriverTerms = driverTerms;

  it('computes the driver net from contractual terms', () => {
    const s = settleTrip(116000, 'KES', terms);
    expect(s).toEqual({ currency: 'KES', grossMinor: 116000, platformFeeMinor: 11600, driverNetMinor: 104400, termsVersion: 1 });
    expect(s.grossMinor - s.platformFeeMinor).toBe(s.driverNetMinor);
  });

  it('adds a fixed fee and never charges more than the fare', () => {
    expect(settleTrip(2000, 'KES', { ...terms, fixedFeeMinor: 500 }).platformFeeMinor).toBe(700);
    expect(settleTrip(100, 'KES', { ...terms, platformFeeBps: 9000, fixedFeeMinor: 50000 }).driverNetMinor).toBe(0);
  });

  it('rejects nonsense terms and amounts', () => {
    expect(() => validateDriverTerms({ ...terms, platformFeeBps: 10000 })).toThrow(/platformFeeBps/);
    expect(() => settleTrip(-1, 'KES', terms)).toThrow(/totalMinor/);
    expect(() => settleTrip(10.5, 'KES', terms)).toThrow(/totalMinor/);
  });
});
