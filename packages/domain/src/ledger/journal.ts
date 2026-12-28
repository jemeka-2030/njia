import { Currency } from '../money/money.js';

/** Exactly one side of a line is non-zero. Amounts are integer minor units. */
export interface JournalLine {
  account: string;
  debitMinor: number;
  creditMinor: number;
}

/** What a journal entry is posted against, e.g. sourceType 'trip', sourceId 'trip_1'. */
export interface JournalSource {
  sourceType: string;
  sourceId: string;
}

/** The caller supplies everything except the ledger sequence number. */
export interface EntryDraft extends JournalSource {
  id: string;
  /** Unique. Replaying the same key never posts twice. */
  idempotencyKey: string;
  occurredAt: string;
  description: string;
  currency: Currency;
  lines: JournalLine[];
}

export interface JournalEntry extends EntryDraft {
  /** Monotonic, assigned by the ledger. */
  sequence: number;
  /** Set when this entry reverses another. */
  reversalOf: string | null;
  /** Set when another entry reversed this one. */
  reversedBy: string | null;
}

export type LedgerErrorCode =
  | 'UNBALANCED'
  | 'DUPLICATE_KEY'
  | 'EMPTY'
  | 'BAD_LINE'
  | 'NEGATIVE_TOTAL'
  | 'UNKNOWN_ENTRY'
  | 'ALREADY_REVERSED'
  | 'NOT_REVERSIBLE';

export class LedgerError extends Error {
  constructor(
    public readonly code: LedgerErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'LedgerError';
  }
}

/**
 * Validates a draft before it is posted:
 * - at least two lines, no line with both sides, no negative or non-integer amounts;
 * - total debits equal total credits and are positive;
 * - one currency (mixed-currency entries are not allowed).
 */
export function validateEntry(draft: EntryDraft): void {
  if (draft.lines.length < 2) throw new LedgerError('EMPTY', 'an entry needs at least two lines');
  let debit = 0;
  let credit = 0;
  for (const l of draft.lines) {
    if (!l.account) throw new LedgerError('BAD_LINE', 'every line needs an account');
    if (!Number.isSafeInteger(l.debitMinor) || !Number.isSafeInteger(l.creditMinor)) throw new LedgerError('BAD_LINE', 'amounts must be integers');
    if (l.debitMinor < 0 || l.creditMinor < 0) throw new LedgerError('BAD_LINE', 'amounts must not be negative');
    if ((l.debitMinor > 0) === (l.creditMinor > 0)) throw new LedgerError('BAD_LINE', 'exactly one side of a line must be non-zero');
    debit += l.debitMinor;
    credit += l.creditMinor;
  }
  if (debit <= 0) throw new LedgerError('NEGATIVE_TOTAL', 'an entry must move money');
  if (debit !== credit) throw new LedgerError('UNBALANCED', `debits ${debit} ≠ credits ${credit}`);
}
