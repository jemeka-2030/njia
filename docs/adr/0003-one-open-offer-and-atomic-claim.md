# ADR 0003 — One open offer per driver, atomic acceptance

**Status:** accepted · **Date:** 2026-12-28

## Decision
Dispatch offers a trip to **one driver at a time** (a ranked chain with a TTL), and a driver holds **at most one open offer** and **at most one active trip**. Enforcement is layered:

1. Candidate search excludes drivers with an open offer, an active trip, expired documents, a rest lock or a stale location.
2. Acceptance runs `UPDATE drivers SET active_trip_id = … WHERE … AND active_trip_id IS NULL AND online` — zero rows means the claim was lost (`409 OFFER_LOST` / `DRIVER_BUSY`).
3. Postgres refuses violations outright: unique indexes `trips_one_active_per_driver`, `trips_one_active_per_passenger`, `offers_one_open_per_driver`.

Offer ids are `<trip>.r<tag>o<index>` — URL-safe (never `#`) and unique across rounds (the tag is random per round).

## Consequences
- Two passengers can never be assigned the same driver; a double-tapped accept wins once (verified by tests).
- A passenger who cannot be served is told so (`NO_DRIVER`) immediately and may retry.
