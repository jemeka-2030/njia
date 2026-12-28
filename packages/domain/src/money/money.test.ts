import { assertMinor, assertNonNegativeMinor, formatMoney, mulBps, roundHalfUp, splitMoney, MoneyError } from './money.js';

describe('money', () => {
  it('rounds half away from zero', () => {
    expect(roundHalfUp(2.5)).toBe(3);
    expect(roundHalfUp(-2.5)).toBe(-3);
    expect(roundHalfUp(2.49999)).toBe(2);
    expect(roundHalfUp(0)).toBe(0);
  });

  it('applies basis points exactly', () => {
    expect(mulBps(116000, 1000)).toBe(11600);
    expect(mulBps(115000, 1500)).toBe(17250);
    expect(mulBps(1, 5000)).toBe(1);
    expect(mulBps(333, 3300)).toBe(110);
  });

  it('refuses non-integers and negatives where they are not allowed', () => {
    expect(() => assertMinor(10.5)).toThrow(MoneyError);
    expect(() => assertNonNegativeMinor(-1)).toThrow(MoneyError);
    expect(assertMinor(-1)).toBe(-1);
  });

  it('formats KSh without floating point', () => {
    expect(formatMoney(65000)).toBe('KSh 650');
    expect(formatMoney(125000)).toBe('KSh 1,250');
    expect(formatMoney(125050)).toBe('KSh 1,250.50');
    expect(formatMoney(-8500)).toBe('−KSh 85');
  });

  it('splits for big numerals', () => {
    expect(splitMoney(345000)).toEqual({ sign: '', whole: '3450', cents: '00' });
    expect(splitMoney(-125)).toEqual({ sign: '−', whole: '1', cents: '25' });
  });
});
