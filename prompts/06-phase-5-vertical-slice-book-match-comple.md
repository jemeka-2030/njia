<!-- Phase 5 of 14 | Source: docs/master-plan.md Part 7 -->
# Phase 5 — Vertical slice: book → match → complete trip

> Copy-paste prompt. Paste `prompts/00-global-context.md` first, then this file, then the previous phase's hand-off block, in a fresh session.

```text
ROLE: Full-stack engineer (NestJS + Flutter) for Njia.

CONTEXT: (paste Global preamble.) Goal: ONE complete journey end-to-end with real services, minimal UI depth: passenger books a Tatu ride, dispatch offers to one eligible driver, driver accepts, both track, PIN check, trip completes, a receipt (cash) is produced, console shows it.

DO THIS:
1. Pricing service: compute quote from fare_rules v1 for origin/destination (base + per-km + per-minute + levy), return itemised FareReceipt, store fare_quote with expires_at (10 min) and hash. Endpoint POST /quotes. Mock route provider first, then the real provider behind flag. Tests for quote math and expiry.
2. Passenger booking: POST /trips with quote_id (server recomputes and rejects if quote invalid/expired with 409 QUOTE_EXPIRED), creates trip REQUESTED→SEARCHING, emits TripRequested. UI: Home → Choose ride → "Looking for your driver" state using Wayline states.
3. Dispatch: implement docs/phase-1/dispatch-spec.md — H3 ring candidate query, eligibility filter, Redis ETA cache, ranking, serial offers with 12 s TTL via outbox worker, Lua claim + Postgres conditional UPDATE, next-candidate on decline/timeout, NO_DRIVER with reason. Log dispatch_decisions. Concurrency test: 20 passengers competing for 5 drivers ⇒ no double assignment, all trips reach a terminal state.
4. Real-time: Socket.IO rooms per trip; events TripOffered (driver), DriverAssigned, DriverEnRoute, DriverArrived, InProgress, Completed; replay on reconnect from trip_events cursor.
5. Driver app: availability toggle, foreground location sender (5 s on trip, 15 s idle) with offline queue, OfferCard modal with countdown, Accept/Decline calling POST /offers/:id/accept (409 handling), en-route screen with Stage name and navigation deep-link, Arrived button, PinPad to enter passenger's PIN (server verifies, 3 attempts → support), Start trip, Complete trip.
6. Passenger app: tracking screen with Ribbon, DriverRevealCard, "Arriving in X min", PIN display, share link (tokenised, read-only page served by console app, expires at completion), stale-freshness label.
7. Trip completion: compute final fare from actual route (same fare-lock rules), create receipt (cash), emit Completed. Console: read-only trip feed + trip detail drawer with event timeline and map breadcrumb.
8. Location pipeline server side: batch write, freshness, teleport detection.

ACCEPTANCE: two devices + console complete a trip in under 4 minutes of real time; the concurrency test passes; going offline for 60 s on the driver phone loses no trip state; no screen invents a state not emitted by the server.
```
