# ADR 0004 — Append-only double-entry ledger inside Postgres

**Status:** accepted · **Date:** 2026-12-28

## Decision
Money movements are `journal_entries` + `journal_lines` (integer minor units). A unique `idempotency_key` makes posting replay-safe; **triggers forbid UPDATE/DELETE**; a **deferred constraint trigger** requires each entry's debits to equal its credits at commit. Corrections are reversing entries linked by `reversal_of`. The platform never sets a payment to paid without a verified provider callback.

## Consequences
- An operator cannot "edit" a transaction; the audit trail is the table.
- The in-memory ledger and the SQL ledger share the same posting rules (`packages/domain/src/ledger`).
