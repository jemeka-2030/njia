import { Currency } from '../money/money.js';
import { EntryDraft, JournalEntry, LedgerError, validateEntry } from './journal.js';

export interface Balance {
  debitMinor: number;
  creditMinor: number;
  /** debits − credits: positive for asset/expense-like accounts, negative for liability-like ones. */
  netMinor: number;
}

/**
 * The ledger contract. Postings are append-only: the only way to correct an
 * entry is a reversing entry. The SQL implementation in services/core must
 * pass the same tests as the in-memory one.
 */
export interface Ledger {
  post(draft: EntryDraft): JournalEntry;
  reverse(entryId: string, reversalDraft: Omit<EntryDraft, 'lines' | 'reversalOf'>, reason: string): JournalEntry;
  balance(accountRef: string, currency: Currency): Balance;
  get(id: string): JournalEntry | null;
  byKey(idempotencyKey: string): JournalEntry | null;
  forSource(sourceType: string, sourceId: string): JournalEntry[];
  /** Sum of every net balance — must always be zero. */
  trialBalance(currency: Currency): number;
}

function sameMoney(a: JournalEntry, b: EntryDraft): boolean {
  return a.description === b.description && a.currency === b.currency && a.sourceType === b.sourceType && a.sourceId === b.sourceId && JSON.stringify(a.lines) === JSON.stringify(b.lines);
}

export function reversedLines(entry: JournalEntry) {
  return entry.lines.map((l) => ({ account: l.account, debitMinor: l.creditMinor, creditMinor: l.debitMinor }));
}

export class InMemoryLedger implements Ledger {
  private sequence = 0;
  private readonly entries = new Map<string, JournalEntry>();
  private readonly byKeyIndex = new Map<string, JournalEntry>();

  post(draft: EntryDraft): JournalEntry {
    validateEntry(draft);
    const existing = this.byKeyIndex.get(draft.idempotencyKey);
    if (existing) {
      if (sameMoney(existing, draft)) return existing; // idempotent replay
      throw new LedgerError('DUPLICATE_KEY', `idempotency key '${draft.idempotencyKey}' already used with different content`);
    }
    if (this.entries.has(draft.id)) throw new LedgerError('DUPLICATE_KEY', `entry id '${draft.id}' already exists`);
    const entry: JournalEntry = { ...draft, lines: draft.lines.map((l) => ({ ...l })), sequence: ++this.sequence, reversalOf: null, reversedBy: null };
    entry.lines.forEach((line) => Object.freeze(line));
    Object.freeze(entry.lines);
    this.entries.set(entry.id, Object.freeze(entry) as JournalEntry);
    this.byKeyIndex.set(entry.idempotencyKey, this.entries.get(entry.id)!);
    return this.entries.get(entry.id)!;
  }

  reverse(entryId: string, draft: Omit<EntryDraft, 'lines' | 'reversalOf'>, reason: string): JournalEntry {
    const original = this.entries.get(entryId);
    if (!original) throw new LedgerError('UNKNOWN_ENTRY', `no entry '${entryId}'`);
    if (original.reversedBy !== null) throw new LedgerError('ALREADY_REVERSED', `entry '${entryId}' was already reversed by '${original.reversedBy}'`);
    if (original.reversalOf !== null) throw new LedgerError('NOT_REVERSIBLE', 'a reversal cannot be reversed');
    const posted = this.post({ ...draft, currency: original.currency, lines: reversedLines(original), description: `${draft.description} (reversal of ${entryId}: ${reason})` });
    const entry: JournalEntry = Object.freeze({ ...posted, lines: posted.lines, reversalOf: original.id });
    this.entries.set(entry.id, entry);
    this.entries.set(original.id, Object.freeze({ ...original, reversedBy: entry.id }));
    return entry;
  }

  balance(accountRef: string, currency: Currency): Balance {
    let debitMinor = 0;
    let creditMinor = 0;
    for (const e of this.entries.values()) {
      if (e.currency !== currency) continue;
      for (const l of e.lines) {
        if (l.account !== accountRef) continue;
        debitMinor += l.debitMinor;
        creditMinor += l.creditMinor;
      }
    }
    return { debitMinor, creditMinor, netMinor: debitMinor - creditMinor };
  }

  get(id: string): JournalEntry | null {
    return this.entries.get(id) ?? null;
  }

  byKey(idempotencyKey: string): JournalEntry | null {
    return this.byKeyIndex.get(idempotencyKey) ?? null;
  }

  forSource(sourceType: string, sourceId: string): JournalEntry[] {
    return [...this.entries.values()].filter((e) => e.sourceType === sourceType && e.sourceId === sourceId);
  }

  trialBalance(currency: Currency): number {
    let net = 0;
    for (const e of this.entries.values()) {
      if (e.currency !== currency) continue;
      for (const l of e.lines) net += l.debitMinor - l.creditMinor;
    }
    return net;
  }
}
