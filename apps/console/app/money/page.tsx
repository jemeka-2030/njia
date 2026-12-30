'use client';

import { useEffect, useState } from 'react';
import { ApiError, getUser, post } from '../../lib/api';
import { usePoll } from '../../lib/use-poll';
import { clockOf, formatKes, shortId, timeAgo } from '../../lib/money';

interface PayoutRow {
  id: string;
  driver_id: string;
  driver_phone: string;
  amount_minor: number;
  currency: string;
  status: 'requested' | 'pending' | 'paid' | 'failed';
  provider_transaction_id: string | null;
  failure_reason: string | null;
  created_at: string;
  initiated_by_phone: string;
}

interface LedgerAccount {
  account: string;
  debitMinor: number;
  creditMinor: number;
  netMinor: number;
  lines: number;
}

export default function MoneyDesk() {
  const [role, setRole] = useState<string | null>(null);
  useEffect(() => setRole(getUser()?.role ?? null), []);
  const maySee = role === 'admin' || role === 'finance';
  const payouts = usePoll<{ count: number; payouts: PayoutRow[] }>(maySee ? '/v1/admin/payouts' : null, 8000);
  const ledger = usePoll<{ currency: string; accounts: LedgerAccount[]; trialBalanceMinor: number; balanced: boolean }>(maySee ? '/v1/admin/ledger' : null, 8000);

  const [refundTrip, setRefundTrip] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [payoutDriver, setPayoutDriver] = useState('');
  const [payoutAmount, setPayoutAmount] = useState('');
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionOk, setActionOk] = useState<string | null>(null);

  const run = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    setActionError(null);
    setActionOk(null);
    try {
      await fn();
      setActionOk(done);
      payouts.reload();
      ledger.reload();
    } catch (e) {
      setActionError(e instanceof ApiError ? `${e.code}: ${e.message}` : 'The core is not answering.');
    } finally {
      setBusy(false);
    }
  };

  if (!maySee) {
    return (
      <section>
        <h1>Money desk</h1>
        <p className="hint">Admin and finance only.</p>
      </section>
    );
  }

  return (
    <section>
      <h1>
        Money desk <small>{ledger.data ? `trial balance ${formatKes(ledger.data.trialBalanceMinor)} · ${ledger.data.balanced ? 'balanced' : 'OUT OF BALANCE'}` : 'loading…'}</small>
      </h1>
      <div className="ribbon" aria-hidden="true">
        <i style={{ width: '80%' }} />
      </div>
      {actionError ? <p className="error">{actionError}</p> : null}
      {actionOk ? <p className="ok-note">{actionOk}</p> : null}

      <h2>Refund a trip</h2>
      <form
        className="panel"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await post('/v1/admin/refunds', { tripId: refundTrip.trim(), reason: refundReason.trim() });
            setRefundTrip('');
            setRefundReason('');
          }, 'Refund posted; the trip is marked refunded.');
        }}
      >
        <label>
          Trip id
          <input value={refundTrip} onChange={(e) => setRefundTrip(e.target.value)} placeholder="trip_…" required />
        </label>
        <label>
          Reason (goes to the audit log)
          <input value={refundReason} onChange={(e) => setRefundReason(e.target.value)} placeholder="Overcharged; passenger complained" minLength={3} maxLength={200} required />
        </label>
        <button className="primary" type="submit" disabled={busy || !refundTrip.trim() || refundReason.trim().length < 3}>
          Refund
        </button>
        <p className="hint">M-Pesa trips that are paid, only. Cash trips are refunded out of band.</p>
      </form>

      <h2>Pay a driver out</h2>
      <form
        className="panel"
        onSubmit={(e) => {
          e.preventDefault();
          void run(async () => {
            await post('/v1/admin/payouts', { driverId: payoutDriver.trim(), ...(payoutAmount.trim() ? { amountMinor: Number(payoutAmount) } : {}) });
            setPayoutDriver('');
            setPayoutAmount('');
          }, 'Payout requested; it settles only on the signed provider callback.');
        }}
      >
        <label>
          Driver id
          <input value={payoutDriver} onChange={(e) => setPayoutDriver(e.target.value)} placeholder="user_…" required />
        </label>
        <label>
          Amount (minor units — leave empty for everything they are owed)
          <input value={payoutAmount} onChange={(e) => setPayoutAmount(e.target.value)} placeholder="e.g. 125000 = KSh 1,250" inputMode="numeric" />
        </label>
        <button className="primary" type="submit" disabled={busy || !payoutDriver.trim()}>
          Request payout
        </button>
      </form>

      <h2>The payout queue</h2>
      {payouts.error ? <p className="error">{payouts.error}</p> : null}
      {payouts.data ? (
        <div className="table">
          <table>
            <thead>
              <tr>
                <th>Payout</th>
                <th>Driver</th>
                <th>Amount</th>
                <th>Status</th>
                <th>Provider reference</th>
                <th>Requested by</th>
                <th>When</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {payouts.data.payouts.map((p) => (
                <tr key={p.id}>
                  <td>
                    <code>{shortId(p.id)}</code>
                  </td>
                  <td>
                    {p.driver_phone}
                    <div className="hint">
                      <code>{p.driver_id.slice(5, 15)}…</code>
                    </div>
                  </td>
                  <td className="num">{formatKes(p.amount_minor)}</td>
                  <td>
                    <span className={`chip${p.status === 'paid' ? ' ok' : p.status === 'failed' ? ' alarm' : ' warn'}`}>{p.status}</span>
                    {p.failure_reason ? <div className="hint">{p.failure_reason}</div> : null}
                  </td>
                  <td className="hint">
                    <code>{p.provider_transaction_id ?? '—'}</code>
                  </td>
                  <td className="hint">{p.initiated_by_phone}</td>
                  <td className="hint" title={p.created_at}>
                    {clockOf(p.created_at)} · {timeAgo(p.created_at)}
                  </td>
                  <td>
                    {p.status === 'requested' ? (
                      <button
                        type="button"
                        className="primary"
                        disabled={busy}
                        onClick={() =>
                          void run(async () => {
                            await post(`/v1/admin/payouts/${p.id}/approve`, {});
                          }, `Payout ${p.id.slice(7, 15)}… approved; the B2C transfer started — money moves only on the signed callback.`)
                        }
                      >
                        Approve
                      </button>
                    ) : (
                      <span className="hint">—</span>
                    )}
                  </td>
                </tr>
              ))}
              {payouts.data.payouts.length === 0 ? (
                <tr>
                  <td colSpan={8} className="hint" style={{ textAlign: 'center', padding: '2rem' }}>
                    No payouts yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>
      ) : null}

      <h2>The ledger</h2>
      {ledger.data ? (
        <div className="table">
          <table>
            <thead>
              <tr>
                <th>Account</th>
                <th>Debit</th>
                <th>Credit</th>
                <th>Net</th>
                <th>Lines</th>
              </tr>
            </thead>
            <tbody>
              {ledger.data.accounts.map((a) => (
                <tr key={a.account}>
                  <td>
                    <code>{a.account}</code>
                  </td>
                  <td className="num">{formatKes(a.debitMinor)}</td>
                  <td className="num">{formatKes(a.creditMinor)}</td>
                  <td className="num">{formatKes(a.netMinor)}</td>
                  <td className="num">{a.lines}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}
