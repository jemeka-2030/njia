import { LedgerError, payoutEntry, tripCompletionEntry } from '@njia/domain';
import { createDb } from '../src/db/db.js';
import { SqlLedger } from '../src/ledger/sql-ledger.js';
import { freshSchema } from './app.js';
import { testDbUrl } from './db.js';

const AT = '2026-12-28T10:00:00.000Z';
const cash = tripCompletionEntry({ tripId: 't1', paymentMethod: 'cash', totalMinor: 116000, platformFeeMinor: 11600, driverId: 'd1', at: AT });

describe('SQL ledger — Postgres enforces what the in-memory ledger promises', () => {
  const db = createDb(testDbUrl(), 2);
  const ledger = new SqlLedger(db);
  beforeAll(async () => {
    await freshSchema();
  });
  afterAll(() => db.close());

  it('posts a balanced entry with a sequence and readable balances', async () => {
    const e = await ledger.post(cash);
    expect(e.sequence).toBeGreaterThanOrEqual(1);
    expect((await ledger.balance('driver_cash_receivable:d1', 'KES')).netMinor).toBe(116000);
    expect((await ledger.balance('driver_payable:d1', 'KES')).netMinor).toBe(-104400);
    expect((await ledger.balance('platform_revenue', 'KES')).netMinor).toBe(-11600);
    expect(await ledger.trialBalance('KES')).toBe(0);
    expect(await ledger.byKey(cash.idempotencyKey)).toMatchObject({ id: cash.id });
    expect((await ledger.forSource('trip', 't1')).length).toBe(1);
  });

  it('is idempotent on the idempotency key and rejects a different entry under the same key', async () => {
    const first = await ledger.post(cash);
    expect((await ledger.post(cash)).id).toBe(first.id);
    await expect(ledger.post({ ...cash, description: 'different' })).rejects.toThrow(LedgerError);
    await expect(ledger.post({ ...cash, description: 'different' })).rejects.toThrow(/already used with different content/);
    expect((await ledger.forSource('trip', 't1')).length).toBe(1);
  });

  it('refuses to post an unbalanced entry', async () => {
    await expect(
      ledger.post({ ...cash, id: 'je_bad', idempotencyKey: 'bad', lines: [{ account: 'a', debitMinor: 10, creditMinor: 0 }, { account: 'b', debitMinor: 0, creditMinor: 5 }] }),
    ).rejects.toThrow(/debits 10 ≠ credits 5/);
  });

  it('rejects an unbalanced entry inserted directly in SQL at commit time', async () => {
    await expect(
      db.tx(async (q) => {
        await q("insert into journal_entries (id, idempotency_key, occurred_at, description, currency, source_type, source_id) values ('je_raw', 'raw', now(), 'raw', 'KES', 'test', 'x')");
        await q("insert into journal_lines (entry_id, line_no, account, debit_minor, credit_minor) values ('je_raw', 1, 'a', 10, 0), ('je_raw', 2, 'b', 0, 4)");
      }),
    ).rejects.toThrow(/unbalanced/);
    const left = await db.query("select count(*)::int as n from journal_entries where id = 'je_raw'");
    expect(left.rows[0].n).toBe(0);
  });

  it('is append-only: UPDATE and DELETE are blocked by triggers', async () => {
    await expect(db.query("update journal_entries set description = 'edited' where id = $1", [cash.id])).rejects.toThrow(/append-only/);
    await expect(db.query('delete from journal_lines where entry_id = $1', [cash.id])).rejects.toThrow(/append-only/);
    await expect(db.query('delete from journal_entries where id = $1', [cash.id])).rejects.toThrow(/append-only/);
    expect(await ledger.trialBalance('KES')).toBe(0);
  });

  it('reverses with a mirrored entry, linked both ways, exactly once', async () => {
    const payout = await ledger.post(payoutEntry({ payoutId: 'po1', driverId: 'd1', amountMinor: 1000, at: AT }));
    const rev = await ledger.reverse(payout.id, { id: 'je_rev_po1', idempotencyKey: 'rev:po1', occurredAt: AT, description: 'reversal', currency: 'KES', sourceType: 'payout', sourceId: 'po1' }, 'operator correction');
    expect(rev.reversalOf).toBe(payout.id);
    expect((await ledger.get(rev.id))?.reversalOf).toBe(payout.id);
    const linked = await db.query('select id from journal_entries where reversal_of = $1', [payout.id]);
    expect(linked.rowCount).toBe(1);
    await expect(ledger.reverse(payout.id, { id: 'je_rev_po1_b', idempotencyKey: 'rev:po1b', occurredAt: AT, description: 'again', currency: 'KES', sourceType: 'payout', sourceId: 'po1' }, 'again')).rejects.toThrow(/already reversed/);
    await expect(ledger.reverse(rev.id, { id: 'je_rev_rev', idempotencyKey: 'rev:rev', occurredAt: AT, description: 'x', currency: 'KES', sourceType: 'payout', sourceId: 'po1' }, 'x')).rejects.toThrow(/cannot be reversed/);
    expect(await ledger.trialBalance('KES')).toBe(0);
  });
});
