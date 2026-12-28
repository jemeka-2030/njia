# ADR 0005 — The pickup PIN is derived, never stored

**Status:** accepted · **Date:** 2026-12-28

## Decision
`pin = HMAC(secret, tripId) mod 10000`. The server stores only `hashPin(pin, tripId)` for verification and can recompute the PIN for the passenger on demand (`GET /v1/trips/:id` for the passenger only). Drivers never receive the PIN.

## Consequences
- No plaintext PIN at rest, no storage round-trip, no collision handling.
- The PIN is stable for the trip's life and useless for any other trip.
