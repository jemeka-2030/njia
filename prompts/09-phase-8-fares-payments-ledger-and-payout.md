<!-- Phase 8 of 14 | Source: docs/master-plan.md Part 7 -->
# Phase 8 — Fares, payments, ledger and payouts

> Copy-paste prompt. Paste `prompts/00-global-context.md` first, then this file, then the previous phase's hand-off block, in a fresh session.

```text
ROLE: Senior backend engineer with payments expertise (Njia).

CONTEXT: (paste Global preamble.)

DO THIS:
1. Ledger: double-entry accounts (platform_revenue, platform_cash_in_transit, driver_payable:{id}, passenger_wallet:{id}, payment_provider_clearing, refunds), journal_entries with idempotency_key unique constraint, postings immutable, reversal entries only. Invariant test: journal always balances per account per currency.
2. Fare Studio (console): versioned fare rules with effective_from, zone editor on map (zones and flat prices), surcharges (night, airport, tolls), waiting rules, promotions; simulation on 200 seeded historical trips with before/after table; scheduled activation; rollback to previous version; audit. Fare engine reads the active version with a 30 s cache — rules change without an app release.
3. Fare-lock adjustment explainer: after trip, server produces a delta report (route deviation, waiting time, stops) attached to the receipt; passenger sees "why your fare changed" lines.
4. Payment adapter: PaymentProvider interface with Daraja adapter (STK Push initiation, Result/Callback validation, signature check, status query, timeout strategy, B2C payout), aggregator adapter optional, cash handler. Webhook endpoint idempotent on provider transaction id; outbox → ledger posting → trip payment state PAID/FAILED/PENDING. Never "paid" without verification.
5. Passenger UI: payment method sheet (M-Pesa with saved number, cash), "pay" flow with honest pending state, retry, failure states; receipt marked accordingly.
6. Driver cash reconciliation: driver's cash trips reduce wallet payable; payout request = net due (platform owes) or cash-in-hand (driver owes) with a settlement flow; daily payout window; risk checks (velocity, new account).
7. Payouts: request → approval threshold → B2C → callback → ledger. Refunds: admin-initiated with reason, audit, reversal.
8. Money desk (console): transaction search, trip-payment drawer, refund modal with 2-step approval for amounts above threshold, payout queue, daily reconciliation report vs provider statement, discrepancy list.
9. Tests: duplicate callbacks, out-of-order callbacks, failed then reversed, timeout then success, refund of refund, ledger balance property test. Load test on webhook endpoint.

ACCEPTANCE: test payments, duplicates, reversals and refunds all yield correct balances in the ledger; no code path sets PAID without verified status; reconciliation report matches the provider sandbox statement; Fare Studio activation changes quotes within 60 s without deploys.
```
