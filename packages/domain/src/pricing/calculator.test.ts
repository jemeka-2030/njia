import { FareLineCode, computeFare, localHour, sumLines } from './calculator.js';
import { sampleRule } from '../testing/fixtures.js';
import { FareRule, isFareRuleActive, validateFareRule } from './fare-rules.js';
import { FareRuleError } from './fare-rules.js';

const DAY = '2026-12-01T14:00:00+03:00';
const input = (over: Partial<Parameters<typeof computeFare>[2]> = {}) => ({ distanceMeters: 10000, durationSeconds: 1200, startedAt: DAY, ...over });
const line = (b: ReturnType<typeof computeFare>, code: FareLineCode) => b.lines.find((l) => l.code === code)?.amountMinor;

describe('computeFare — itemised receipt', () => {
  it('charges base + distance + time for Tatu and adds the levy', () => {
    const b = computeFare(sampleRule, 'tatu', input());
    expect(b.rideMinor).toBe(30000 + 55000 + 30000);
    expect(b.levyMinor).toBe(1000);
    expect(b.totalMinor).toBe(116000);
    expect(b.lines.map((l) => l.code)).toEqual(['BASE', 'DISTANCE', 'TIME', 'BOOKING_LEVY']);
  });

  it('the lines always add up to the total', () => {
    for (const cls of ['tatu', 'jamaa', 'bora'] as const) {
      for (const d of [0, 500, 4321, 18300, 42000]) {
        const b = computeFare(sampleRule, cls, input({ distanceMeters: d, durationSeconds: d / 7 }));
        expect(sumLines(b.lines)).toBe(b.totalMinor);
        expect(Number.isSafeInteger(b.totalMinor)).toBe(true);
      }
    }
  });

  it('applies the class multiplier to base, distance and time — not to the levy', () => {
    const b = computeFare(sampleRule, 'jamaa', input());
    expect(line(b, 'BASE')).toBe(40500);
    expect(line(b, 'DISTANCE')).toBe(74250);
    expect(line(b, 'TIME')).toBe(40500);
    expect(line(b, 'BOOKING_LEVY')).toBe(1000);
  });

  it('rounds half-up to whole cents, never bank-rounds', () => {
    // 55.00 × 12.345 km = 678.975 → 67898 (not 67897)
    expect(line(computeFare(sampleRule, 'tatu', input({ distanceMeters: 12345 })), 'DISTANCE')).toBe(67898);
  });

  it('adds the night surcharge inside the window (22:00–05:00 Nairobi) and not outside', () => {
    const night = computeFare(sampleRule, 'tatu', input({ startedAt: '2026-12-01T23:30:00+03:00' }));
    expect(line(night, 'NIGHT')).toBe(17250);
    expect(night.totalMinor).toBe(133250);
    expect(line(computeFare(sampleRule, 'tatu', input({ startedAt: '2026-12-02T04:59:00+03:00' })), 'NIGHT')).toBe(17250);
    expect(line(computeFare(sampleRule, 'tatu', input({ startedAt: '2026-12-02T05:00:00+03:00' })), 'NIGHT')).toBeUndefined();
    expect(line(computeFare(sampleRule, 'tatu', input({ startedAt: '2026-12-01T21:59:00+03:00' })), 'NIGHT')).toBeUndefined();
  });

  it('the night window follows Nairobi local time whatever the offset', () => {
    // 20:30 UTC on 1 Dec is 23:30 in Nairobi → night. 11:30 UTC on 2 Dec is 14:30 → day.
    expect(line(computeFare(sampleRule, 'tatu', input({ startedAt: '2026-12-01T20:30:00Z' })), 'NIGHT')).toBe(17250);
    expect(line(computeFare(sampleRule, 'tatu', input({ startedAt: '2026-12-02T11:30:00Z' })), 'NIGHT')).toBeUndefined();
  });

  it('tops up to the minimum fare on very short trips', () => {
    const b = computeFare(sampleRule, 'tatu', input({ distanceMeters: 500, durationSeconds: 120 }));
    expect(b.rideMinor).toBe(50000);
    expect(line(b, 'MINIMUM_FARE')).toBe(50000 - (30000 + 2750 + 3000));
    expect(b.totalMinor).toBe(51000);
  });

  it('charges waiting only beyond the free minutes', () => {
    const b = computeFare(sampleRule, 'tatu', input({ waitingMinutes: 8 }));
    expect(line(b, 'WAITING')).toBe(5 * 2000);
    expect(line(computeFare(sampleRule, 'tatu', input({ waitingMinutes: 3 })), 'WAITING')).toBeUndefined();
  });

  it('applies a promotion to the ride fare only', () => {
    const b = computeFare({ ...sampleRule, discountBps: 1000 }, 'tatu', input());
    expect(line(b, 'DISCOUNT')).toBe(-11500);
    expect(b.rideMinor).toBe(103500);
    expect(b.totalMinor).toBe(104500);
  });

  it('never emits a zero line', () => {
    const b = computeFare({ ...sampleRule, baseFareMinor: 0, bookingLevyMinor: 0 }, 'tatu', input({ distanceMeters: 0 }));
    expect(b.lines.every((l) => l.amountMinor !== 0)).toBe(true);
  });

  it('rejects impossible inputs instead of pricing them', () => {
    expect(() => computeFare(sampleRule, 'tatu', input({ distanceMeters: -1 }))).toThrow(/distanceMeters/);
    expect(() => computeFare(sampleRule, 'tatu', input({ durationSeconds: Number.NaN }))).toThrow(/durationSeconds/);
    expect(() => computeFare(sampleRule, 'tatu', input({ startedAt: 'soon' }))).toThrow(/startedAt/);
  });
});

describe('localHour', () => {
  it('returns 0–23 for midnight in Nairobi and respects a given zone', () => {
    expect(localHour('2026-12-01T21:15:00Z')).toBe(0);
    expect(localHour('2026-12-01T21:15:00Z', 'UTC')).toBe(21);
    expect(localHour('2026-12-01T12:59:00Z', 'Pacific/Kiritimati')).toBe(2);
  });
});

describe('validateFareRule', () => {
  it('accepts the sample rule and rejects malformed versions with a code', () => {
    expect(validateFareRule(sampleRule)).toBe(sampleRule);
    const bad: FareRule[] = [
      { ...sampleRule, classes: { ...sampleRule.classes, jamaa: { multiplierBps: 13500, seats: 2, label: 'x' } } },
      { ...sampleRule, perKmMinor: -1 },
      { ...sampleRule, quoteTtlSeconds: 10 },
      { ...sampleRule, night: { startHour: 5, endHour: 5, percentBps: 100 } },
      { ...sampleRule, discountBps: 10000 },
      { ...sampleRule, effectiveFrom: 'nope' },
    ];
    for (const rule of bad) expect(() => validateFareRule(rule)).toThrow(FareRuleError);
  });

  it('is active only inside its effective window', () => {
    expect(isFareRuleActive(sampleRule, new Date('2026-12-28T10:00:00Z'))).toBe(true);
    expect(isFareRuleActive(sampleRule, new Date('2026-11-01T10:00:00Z'))).toBe(false);
    const limited = { ...sampleRule, effectiveTo: '2026-12-31T00:00:00.000Z' };
    expect(isFareRuleActive(limited, new Date('2026-12-31T00:00:00.000Z'))).toBe(false);
  });
});
