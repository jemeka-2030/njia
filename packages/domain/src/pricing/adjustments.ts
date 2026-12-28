import { Currency, mulBps } from '../money/money';
import { FareRule } from './fare-rules';
import { FareBreakdown, FareInput, computeFare } from './calculator';
import { Quote } from './quote';

export interface FareChangeLine {
  code: string;
  label: string;
  quotedMinor: number;
  actualMinor: number;
  deltaMinor: number;
}

/** "Why your fare changed" — shown line by line after a trip, never silently. */
export interface FareChange {
  quotedMinor: number;
  actualMinor: number;
  deltaMinor: number;
  lines: FareChangeLine[];
  /** True when the change exceeds tolerance and needs an explicit passenger-facing explanation. */
  requiresExplanation: boolean;
}

/**
 * Recomputes the fare from the actual route and diffs it against the quote.
 * toleranceBps: changes within this share of the quote are reported but not flagged.
 */
export function explainFareChange(quote: Quote, actual: FareInput, rule: FareRule, toleranceBps = 0): FareChange {
  const actualBreakdown = computeFare(rule, quote.tripClass, actual);
  const byCode = new Map<string, FareChangeLine>();
  for (const l of quote.breakdown.lines) {
    byCode.set(l.code, { code: l.code, label: l.label, quotedMinor: l.amountMinor, actualMinor: 0, deltaMinor: 0 });
  }
  for (const l of actualBreakdown.lines) {
    const existing = byCode.get(l.code) ?? { code: l.code, label: l.label, quotedMinor: 0, actualMinor: 0, deltaMinor: 0 };
    existing.actualMinor += l.amountMinor;
    existing.label = l.label;
    byCode.set(l.code, existing);
  }
  const lines = [...byCode.values()].map((l) => ({ ...l, deltaMinor: l.actualMinor - l.quotedMinor }));
  const quotedMinor = quote.breakdown.totalMinor;
  const deltaMinor = actualBreakdown.totalMinor - quotedMinor;
  return {
    quotedMinor,
    actualMinor: actualBreakdown.totalMinor,
    deltaMinor,
    lines,
    requiresExplanation: Math.abs(deltaMinor) > mulBps(quotedMinor, toleranceBps),
  };
}
