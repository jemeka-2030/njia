import { EntryDraft, JournalEntry, LedgerError, validateEntry } from './journal.js';
import { Balance, InMemoryLedger, reversedLines } from './ledger.js';
import { PLATFORM_REVENUE, PROVIDER_CLEARING, driverCashReceivable, driverPayable, parseAccount } from './accounts.js';
import { cashSettlementEntry, driverPosition, payoutEntry, refundEntry, tripCompletionEntry } from './postings.js';

const AT = '2026-12-28T10:00:00.000Z';
const draft = (over: Partial<EntryDraft> = {}): EntryDraft => ({
  id: 'je_1',
  idempotencyKey: 'k1',
  occurredAt: AT,
  description: 'test entry',
  currency: 'KES',
  sourceType: 'test',
  sourceId: 's1',
  lines: [
    { account: PROVIDER_CLEARING, debitMinor: 1000, creditMinor: 0 },
    { account: PLATFORM_REVENUE, debitMinor: 0, creditMinor: 1000 },
  ],
  ...over,
});

describe('validateEntry', () => {
  it('accepts a balanced two-line entry', () => {
    expect(() => validateEntry(draft())).not.toThrow();
  });

  it.each([
    ['a single line', { lines: [{ account: 'a', debitMinor: 10, creditMinor: 0 }] }],
    ['unbalanced lines', { lines: [{ account: 'a', debitMinor: 10, creditMinor: 0 }, { account: 'b', debitMinor: 0, creditMinor: 9 }] }],
    ['a zero entry', { lines: [{ account: 'a', debitMinor: 0, creditMinor: 0 }, { account: 'b', debitMinor: 0, creditMinor: 0 }] }],
    ['a negative amount', { lines: [{ account: 'a', debitMinor: -10, creditMinor: 0 }, { account: 'b', debitMinor: 0, creditMinor: -10 }] }],
    ['a fractional amount', { lines: [{ account: 'a', debitMinor: 10.5, creditMinor: 0 }, { account: 'b', debitMinor: 0, creditMinor: 10.5 }] }],
    ['both sides on one line', { lines: [{ account: 'a', debitMinor: 10, creditMinor: 10 }] }],
    ['a missing account', { lines: [{ account: '', debitMinor: 10, creditMinor: 0 }, { account: 'b', debitMinor: 0, creditMinor: 10 }] }],
  ])('rejects %s', (_label, over) => {
    expect(() => validateEntry(draft(over as Partial<EntryDraft>))).toThrow(LedgerError);
  });

  it('names the failure code', () => {
    expect(() => validateEntry(draft({ lines: [{ account: 'a', debitMinor: 10, creditMinor: 0 }] }))).toThrow(/at least two lines/);
    expect(() => validateEntry(draft({ lines: [{ account: 'a', debitMinor: 10, creditMinor: 0 }, { account: 'b', debitMinor: 0, creditMinor: 9 }] }))).toThrow(/debits 10 ≠ credits 9/);
  });
});

const cash: EntryDraft = tripCompletionEntry({ tripId: 't1', paymentMethod: 'cash', totalMinor: 116000, platformFeeMinor: 11600, driverId: 'd1', at: AT });

describe('InMemoryLedger — append-only double entry', () => {

  it('posts with a monotonic sequence and balances to zero', () => {
    const l = new InMemoryLedger();
    const e1 = l.post(draft());
    const e2 = l.post(draft({ id: 'je_2', idempotencyKey: 'k2' }));
    expect(e1.sequence).toBe(1);
    expect(e2.sequence).toBe(2);
    expect(l.trialBalance('KES')).toBe(0);
    expect(l.balance(PROVIDER_CLEARING, 'KES')).toEqual<Balance>({ debitMinor: 2000, creditMinor: 0, netMinor: 2000 });
    expect(l.balance(PLATFORM_REVENUE, 'KES').netMinor).toBe(-2000);
  });

  it('is idempotent: replaying the same key and content returns the original', () => {
    const l = new InMemoryLedger();
    const e = l.post(draft());
    expect(l.post(draft())).toBe(e);
    expect(l.byKey('k1')).toBe(e);
    expect(l.trialBalance('KES')).toBe(0);
  });

  it('refuses the same key with different content', () => {
    const l = new InMemoryLedger();
    l.post(draft());
    expect(() => l.post(draft({ description: 'different' }))).toThrow(LedgerError);
    expect(() => l.post(draft({ description: 'different' }))).toThrow(/already used with different content/);
    expect(() => l.post(draft({ id: 'je_x', idempotencyKey: 'k2', lines: [{ account: 'a', debitMinor: 1, creditMinor: 0 }] }))).toThrow(/at least two lines/);
  });

  it('cannot post an unbalanced entry even once', () => {
    const l = new InMemoryLedger();
    expect(() => l.post(draft({ lines: [{ account: 'a', debitMinor: 10, creditMinor: 0 }, { account: 'b', debitMinor: 0, creditMinor: 5 }] }))).toThrow(/debits 10 ≠ credits 5/);
    expect(l.get('je_1')).toBeNull();
  });

  it('reverses with a mirrored entry and forbids double reversal', () => {
    const l = new InMemoryLedger();
    const e = l.post(draft());
    const rev = l.reverse(e.id, { id: 'je_rev', idempotencyKey: 'k_rev', occurredAt: AT, description: 'refund', currency: 'KES', sourceType: 'refund', sourceId: 'r1' }, 'customer complaint');
    expect(rev.lines).toEqual(reversedLines(e));
    expect(rev.reversalOf).toBe(e.id);
    expect(l.get(e.id)?.reversedBy).toBe(rev.id);
    expect(l.trialBalance('KES')).toBe(0);
    expect(l.balance(PROVIDER_CLEARING, 'KES').netMinor).toBe(0);
    expect(() => l.reverse(e.id, { id: 'je_rev2', idempotencyKey: 'k_rev2', occurredAt: AT, description: 'x', currency: 'KES', sourceType: 'r', sourceId: 'r2' }, 'again')).toThrow(/already reversed/);
    expect(() => l.reverse(rev.id, { id: 'je_rev3', idempotencyKey: 'k_rev3', occurredAt: AT, description: 'x', currency: 'KES', sourceType: 'r', sourceId: 'r3' }, 'x')).toThrow(/cannot be reversed/);
    expect(() => l.reverse('nope', { id: 'x', idempotencyKey: 'k', occurredAt: AT, description: '', currency: 'KES', sourceType: '', sourceId: '' }, '')).toThrow(/no entry/);
  });

  it('returns entries that cannot be mutated', () => {
    const l = new InMemoryLedger();
    const e = l.post(draft());
    expect(Object.isFrozen(e)).toBe(true);
    expect(Object.isFrozen(e.lines)).toBe(true);
    expect(() => { (l.get('je_1') as JournalEntry).reversedBy = 'x'; }).toThrow();
  });

  it('lists entries by source', () => {
    const l = new InMemoryLedger();
    l.post(draft());
    l.post(draft({ id: 'je_2', idempotencyKey: 'k2', sourceId: 's2' }));
    expect(l.forSource('test', 's1').map((e) => e.id)).toEqual(['je_1']);
    expect(l.forSource('test', 's2').map((e) => e.id)).toEqual(['je_2']);
    expect(l.forSource('other', 's1')).toEqual([]);
  });

  it('keeps currencies separate', () => {
    const l = new InMemoryLedger();
    l.post(draft());
    l.post(draft({ id: 'je_2', idempotencyKey: 'k2', currency: 'UGX' as never }));
    expect(l.balance(PROVIDER_CLEARING, 'KES').netMinor).toBe(1000);
    expect(l.balance(PROVIDER_CLEARING, 'UGX' as never).netMinor).toBe(1000);
    expect(l.trialBalance('KES')).toBe(0);
  });
});

describe('postings — a trip from cash to payout', () => {
  it('cash trip: driver holds the fare and owes only the platform fee', () => {
    const l = new InMemoryLedger();
    l.post(cash);
    expect(l.balance(driverCashReceivable('d1'), 'KES').netMinor).toBe(116000);
    expect(l.balance(driverPayable('d1'), 'KES').netMinor).toBe(-104400);
    expect(l.balance(PLATFORM_REVENUE, 'KES').netMinor).toBe(-11600);
    expect(l.trialBalance('KES')).toBe(0);
    expect(driverPosition(l, 'd1')).toEqual({ payableMinor: 104400, cashHeldMinor: 116000, positionMinor: -11600 });
  });

  it('mpesa trip: the platform owes the driver the net and can pay it out', () => {
    const l = new InMemoryLedger();
    l.post(tripCompletionEntry({ tripId: 't1', paymentMethod: 'mpesa', totalMinor: 116000, platformFeeMinor: 11600, driverId: 'd1', at: AT }));
    expect(driverPosition(l, 'd1').positionMinor).toBe(104400);
    l.post(payoutEntry({ payoutId: 'po1', driverId: 'd1', amountMinor: 104400, at: AT }));
    expect(driverPosition(l, 'd1').positionMinor).toBe(0);
    // The clearing account still holds the platform's share, awaiting settlement to the bank.
    expect(l.balance(PROVIDER_CLEARING, 'KES').netMinor).toBe(11600);
    expect(l.balance(PLATFORM_REVENUE, 'KES').netMinor).toBe(-11600);
    expect(l.trialBalance('KES')).toBe(0);
  });

  it('cash settlement clears what the driver collected and a refund unwinds a trip', () => {
    const l = new InMemoryLedger();
    l.post(cash);
    l.post(cashSettlementEntry({ driverId: 'd1', amountMinor: 11600, reference: 'ref_1', at: AT }));
    // After handing in exactly the fee, the driver's net position is zero.
    expect(driverPosition(l, 'd1')).toEqual({ payableMinor: 104400, cashHeldMinor: 104400, positionMinor: 0 });
    l.post(refundEntry({ tripId: 't1', refundId: 'rf1', driverId: 'd1', totalMinor: 116000, platformFeeMinor: 11600, at: AT }));
    expect(l.balance(PLATFORM_REVENUE, 'KES').netMinor).toBe(0);
    // Fee received in cash (+11600) and the full refund paid out through the provider (−116000).
    expect(l.balance(PROVIDER_CLEARING, 'KES').netMinor).toBe(11600 - 116000)
    expect(l.trialBalance('KES')).toBe(0);
  });

  it('a driver who mixed cash and M-Pesa trips nets off correctly', () => {
    const l = new InMemoryLedger();
    l.post(cash);
    l.post(tripCompletionEntry({ tripId: 't2', paymentMethod: 'mpesa', totalMinor: 65000, platformFeeMinor: 6500, driverId: 'd1', at: AT }));
    l.post(tripCompletionEntry({ tripId: 't3', paymentMethod: 'mpesa', totalMinor: 90000, platformFeeMinor: 9000, driverId: 'd1', at: AT }));
    const p = driverPosition(l, 'd1');
    expect(p.payableMinor).toBe(104400 + 58500 + 81000);
    expect(p.cashHeldMinor).toBe(116000);
    expect(p.positionMinor).toBe(127900);
    expect(l.trialBalance('KES')).toBe(0);
  });

  it('rejects splits that do not add up', () => {
    expect(() => tripCompletionEntry({ tripId: 't', paymentMethod: 'cash', totalMinor: 100, platformFeeMinor: 101, driverId: 'd', at: AT })).toThrow(/non-negative integers/);
    expect(() => payoutEntry({ payoutId: 'p', driverId: 'd', amountMinor: 0, at: AT })).toThrow(/positive integer/);
  });

  it('parses account references', () => {
    expect(parseAccount('driver_payable:d1')).toEqual({ type: 'driver_payable', key: 'd1' });
    expect(parseAccount('platform_revenue')).toEqual({ type: 'platform_revenue', key: null });
    expect(() => parseAccount('slush_fund:x')).toThrow(/unknown account type/);
  });
});

