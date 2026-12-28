# ADR 0007 — Persist the counter, commit, then raise the error

**Status:** accepted · **Date:** 2026-12-28

## Context
`Db.tx` rolls back on any throw. Writing "attempts = attempts + 1" and then throwing inside the same transaction **lost the write**. This silently disabled OTP brute-force limits, PIN lockout and refresh-token reuse revocation until end-to-end tests exposed it.

## Decision
Any flow that must persist a side effect before failing returns a failure value out of the transaction, lets it commit, and **throws after commit** (see `TokensService.redeem`, `OtpService.verify`, `TripsService.runCommand`).

## Consequence
Every such flow has an end-to-end test that asserts the counter survived the failure.
