# ADR 0002 — The server owns the trip state machine

**Status:** accepted · **Date:** 2026-12-28

## Decision
A trip's status changes only through `applyCommand()` in `packages/domain/src/trip/transitions.ts`, driven by an explicit transition table `(from, command, to)`. Every change is persisted together with an immutable `trip_events` row and an outbox row in **one transaction with the trip row locked**. Apps render the last server event; they never decide state.

- Reassignment is a *transition back to `SEARCHING`* (event `trip.reassigned`), not a status.
- `PAYMENT_PENDING` and incidents are flags, separate from trip status — a trip can complete while unpaid.
- The pickup PIN is verified on `START_TRIP`; three wrong attempts lock the trip at `DRIVER_ARRIVED` for support.

## Consequences
- Illegal transitions are impossible to persist, not merely discouraged.
- Event replay (`GET /v1/trips/:id/events?after=seq`) gives reconnecting apps a consistent history.
