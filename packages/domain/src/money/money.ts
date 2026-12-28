/**
 * Money is stored as integer minor units (cents). Floats never reach storage.
 * Basis points (bps) express rates: 10000 bps = 100 %.
 */
export type Currency = 'KES';

export class MoneyError extends Error {
  constructor(
    public readonly code: 'NOT_INTEGER' | 'NEGATIVE' | 'CURRENCY_MISMATCH',
    message: string,
  ) {
    super(message);
    this.name = 'MoneyError';
  }
}

export type Minor = number;

/** Throws unless the value is a safe integer (allow negative for ledger lines). */
export function assertMinor(value: number, what = 'amount'): Minor {
  if (!Number.isSafeInteger(value)) throw new MoneyError('NOT_INTEGER', `${what} must be an integer number of minor units, got ${value}`);
  return value;
}

export function assertNonNegativeMinor(value: number, what = 'amount'): Minor {
  assertMinor(value, what);
  if (value < 0) throw new MoneyError('NEGATIVE', `${what} must not be negative, got ${value}`);
  return value;
}

export const BPS_WHOLE = 10000;

/** Rounds half away from zero: 2.5 → 3, −2.5 → −3. */
export function roundHalfUp(value: number): number {
  return value < 0 ? -Math.floor(Math.abs(value) + 0.5) : Math.floor(value + 0.5);
}

/** x × bps / 10000, rounded half-up. */
export function mulBps(x: number, bps: number): number {
  return roundHalfUp((x * bps) / BPS_WHOLE);
}

/** "KSh 650" / "KSh 1,250" from minor units. */
export function formatMoney(minor: number, currency: Currency = 'KES'): string {
  assertMinor(minor);
  const sign = minor < 0 ? '−' : '';
  const whole = Math.floor(Math.abs(minor) / 100);
  const cents = Math.abs(minor) % 100;
  const grouped = whole.toLocaleString('en-KE');
  return cents === 0 ? `${sign}KSh ${grouped}` : `${sign}KSh ${grouped}.${String(cents).padStart(2, '0')}`;
}

/** Splits minor units for display: { sign, whole: "650", cents: "00" }. */
export function splitMoney(minor: number): { sign: '' | '−'; whole: string; cents: string } {
  assertMinor(minor);
  return {
    sign: minor < 0 ? '−' : '',
    whole: String(Math.floor(Math.abs(minor) / 100)),
    cents: String(Math.abs(minor) % 100).padStart(2, '0'),
  };
}
