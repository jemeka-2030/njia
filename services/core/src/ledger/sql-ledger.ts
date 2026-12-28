import { Balance, EntryDraft, JournalEntry, LedgerError, validateEntry } from '@njia/domain';
import type { Db, QueryFn, Tx } from '../db/db.js';


interface EntryRow {
  id: string;
  idempotency_key: string;
  /** bigint arrives as a string. */
  sequence: string;
  occurred_at: Date;
  description: string;
  currency: string;
  source_type: string;
  source_id: string;
  reversal_of: string | null;
  created_at: Date;
}

interface LineRow {
  line_no: number;
  account: string;
  debit_minor: string;
  credit_minor: string;
}

const toEntry = (row: EntryRow, lines: EntryDraft['lines']): JournalEntry => ({
  id: row.id,
  idempotencyKey: row.idempotency_key,
  sequence: Number(row.sequence),
  occurredAt: new Date(row.occurred_at).toISOString(),
  description: row.description,
  currency: row.currency as JournalEntry['currency'],
  sourceType: row.source_type,
  sourceId: row.source_id,
  lines,
  reversalOf: row.reversal_of,
  reversedBy: null,
});

const sameMoney = (a: JournalEntry, b: EntryDraft) =>
  a.description === b.description && a.currency === b.currency && a.sourceType === b.sourceType && a.sourceId === b.sourceId && JSON.stringify(a.lines) === JSON.stringify(b.lines);

async function loadLines(q: QueryFn, entryId: string): Promise<EntryDraft['lines']> {
  const lines = await q<LineRow>('select line_no, account, debit_minor, credit_minor from journal_lines where entry_id = $1 order by line_no', [entryId]);
  return lines.rows.map((l) => ({ account: l.account, debitMinor: Number(l.debit_minor), creditMinor: Number(l.credit_minor) }));
}

async function loadEntry(q: QueryFn, id: string): Promise<JournalEntry | null> {
  const res = await q<EntryRow>('select * from journal_entries where id = $1', [id]);
  if (!res.rowCount) return null;
  const lines = await loadLines(q, id);
  return { ...toEntry(res.rows[0], lines), lines: JSON.parse(JSON.stringify(lines)) };
}

/** Posts an entry inside an existing transaction. Idempotent on idempotencyKey. */
export async function postEntry(q: Tx, draft: EntryDraft, reversalOf: string | null = null): Promise<JournalEntry> {
  validateEntry(draft);
  const inserted = await q<EntryRow>(
    `insert into journal_entries (id, idempotency_key, occurred_at, description, currency, source_type, source_id, reversal_of)
     values ($1, $2, $3, $4, $5, $6, $7, $8)
     on conflict (idempotency_key) do nothing
     returning *`,
    [draft.id, draft.idempotencyKey, draft.occurredAt, draft.description, draft.currency, draft.sourceType, draft.sourceId, reversalOf],
  );
  if (inserted.rowCount === 0) {
    const existing = await q<EntryRow>('select * from journal_entries where idempotency_key = $1', [draft.idempotencyKey]);
    const existingEntry = toEntry(existing.rows[0], await loadLines(q, existing.rows[0].id));
    if (sameMoney(existingEntry, { ...draft, id: existingEntry.id })) return existingEntry;
    throw new LedgerError('DUPLICATE_KEY', `idempotency key '${draft.idempotencyKey}' already used with different content`);
  }
  const values: unknown[] = [];
  const params: unknown[] = [];
  draft.lines.forEach((l, i) => {
    const base = i * 5;
    values.push(`($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4}, $${base + 5})`);
    params.push(draft.id, i + 1, l.account, l.debitMinor, l.creditMinor);
  });
  // The CHECK constraint keeps exactly one side positive.
  await q(
    `insert into journal_lines (entry_id, line_no, account, debit_minor, credit_minor) values ${values.join(', ')}`,
    params,
  );
  const entry = toEntry(inserted.rows[0], draft.lines.map((l) => ({ ...l })));
  return entry;
}

/**
 * The SQL ledger passes the same contract as the in-memory one. Durability comes
 * from Postgres: unique idempotency key, append-only triggers, deferred balance constraint.
 */
export class SqlLedger {
  constructor(private readonly db: Db) {}

  post(draft: EntryDraft): Promise<JournalEntry> {
    return this.db.tx((q) => postEntry(q, draft));
  }

  async reverse(entryId: string, draft: Omit<EntryDraft, 'lines'>, reason: string): Promise<JournalEntry> {
    return this.db.tx(async (q) => {
      const original = await loadEntry(q, entryId);
      if (!original) throw new LedgerError('UNKNOWN_ENTRY', `no entry '${entryId}'`);
      const reversed = await q('select id from journal_entries where reversal_of = $1', [entryId]);
      if (reversed.rowCount) throw new LedgerError('ALREADY_REVERSED', `entry '${entryId}' was already reversed`);
      if (original.reversalOf !== null) throw new LedgerError('NOT_REVERSIBLE', 'a reversal cannot be reversed');
      const lines = original.lines.map((l) => ({ account: l.account, debitMinor: l.creditMinor, creditMinor: l.debitMinor }));
      return postEntry(
        q,
        { ...draft, currency: original.currency, lines, description: `${draft.description} (reversal of ${entryId}: ${reason})` },
        entryId,
      );
    });
  }

  async balance(accountRef: string, currency: string): Promise<Balance> {
    const res = await this.db.query<{ d: string | null; c: string | null }>(
      `select coalesce(sum(l.debit_minor), 0)::text as d, coalesce(sum(l.credit_minor), 0)::text as c
         from journal_lines l join journal_entries e on e.id = l.entry_id
        where l.account = $1 and e.currency = $2`,
      [accountRef, currency],
    );
    const debitMinor = Number(res.rows[0]?.d ?? 0);
    const creditMinor = Number(res.rows[0]?.c ?? 0);
    return { debitMinor, creditMinor, netMinor: debitMinor - creditMinor };
  }

  async get(id: string): Promise<JournalEntry | null> {
    return this.db.tx((q) => loadEntry(q, id));
  }

  async byKey(idempotencyKey: string): Promise<JournalEntry | null> {
    const res = await this.db.query<EntryRow>('select * from journal_entries where idempotency_key = $1', [idempotencyKey]);
    if (!res.rowCount) return null;
    return { ...toEntry(res.rows[0], await loadLines(this.db.query, res.rows[0].id)), reversedBy: null };
  }

  async forSource(sourceType: string, sourceId: string): Promise<JournalEntry[]> {
    const res = await this.db.query<EntryRow>('select * from journal_entries where source_type = $1 and source_id = $2 order by sequence', [sourceType, sourceId]);
    const out: JournalEntry[] = [];
    for (const row of res.rows) out.push(toEntry(row, await loadLines(this.db.query, row.id)));
    return out;
  }

  async trialBalance(currency: string): Promise<number> {
    const res = await this.db.query<{ d: string | null; c: string | null }>(
      `select coalesce(sum(l.debit_minor), 0)::text as d, coalesce(sum(l.credit_minor), 0)::text as c
         from journal_lines l join journal_entries e on e.id = l.entry_id where e.currency = $1`,
      [currency],
    );
    return Number(res.rows[0]?.d ?? 0) - Number(res.rows[0]?.c ?? 0);
  }
}
