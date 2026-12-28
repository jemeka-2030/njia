# Status

_Honest inventory: what exists, what is verified, what is not. Updated 2026-12-28._

## Verified by tests (run in CI on every push)

| Component | What it does | Verified by |
|---|---|---|
| `packages/design-tokens` | Wayline colour/type/space/motion tokens; four time-of-day moods; CSS + Dart generators | 40 tests: WCAG AA contrast for every mood, motion ≤ 250 ms, touch-target minimums, generator output equals committed Dart |
| `packages/domain` | Pure business rules: money, itemised fares, fingerprinted quotes, fare-change explanation, trip state machine, pickup PIN, eligibility, fair-queue ranking, offer chain, rest guard, double-entry ledger | 151 tests |
| `services/core` | NestJS 12 ESM API over PostgreSQL: OTP auth, rotating refresh tokens, drivers, GPS ingest, pricing, trips, dispatch, payments, ledger, real-time, outbox | 41 tests against a real embedded **PostgreSQL 18.7** |

### What the core tests prove (not just exercise)

- A trip walks every state from booking to completion; events are numbered and replayable; a Socket.IO subscriber receives them live.
- **Two trips can never land on one driver**: a double-tapped accept wins once, a driver holds at most one open offer, and Postgres refuses violations at the index level.
- Ineligible drivers (offline, expired document, rest-locked, stale GPS, unverified, busy) are never offered a trip.
- **Nothing is marked paid without a verified callback.** Wrong, missing or altered signatures are rejected; a duplicated callback changes nothing twice; the ledger balances to zero.
- **The ledger is append-only** (UPDATE/DELETE blocked by triggers) and **unbalanced entries are refused at commit**.
- **Auth counters survive their own failure**: OTP brute-force lock, PIN lockout and refresh-token family revocation.
- The **rest guard** blocks a driver who has done eight hours until four hours have passed, and takes them offline when they hit the limit while idle.
- GPS "teleport" jumps and stale points are rejected.
- Configuration fails fast; the fixed dev OTP code is never honoured in production.

## Exists but is NOT yet verified

| Component | State | How it gets verified |
|---|---|---|
| `packages/ui_kit` (Flutter) | Wayline themes built from generated tokens, the `Ribbon` widget, contrast tests | CI "Flutter" job — the Dart SDK cannot be fetched in the authoring sandbox, so this is **uncompiled here**. Fix whatever CI reports. |
| `apps/passenger`, `apps/driver` | Minimal themed screens ("Wapi?", take-home dashboard). No platform folders yet — run `flutter create .` inside each app to add them | CI "Flutter" job |
| `infra/Dockerfile.core`, `infra/docker-compose.yml` | Conventional multi-stage build and Postgres+PostGIS compose | Manual: `docker compose -f infra/docker-compose.yml up --build` (no Docker in the authoring sandbox) |

## Not built yet

- `apps/console`, `apps/portal` (Next.js) — empty directories.
- `packages/contracts` — OpenAPI 3.1 + JSON Schema for events (Phase 1).
- Real adapters: **Daraja (M-Pesa)**, a real **SMS** provider, a real **maps** provider. Everything runs on deterministic mocks behind interfaces.
- Admin/operations features beyond driver verification: incidents/SOS, support, Fare Studio UI, payouts and refunds endpoints (ledger primitives exist in the domain), corporate portal.
- File storage for documents (only metadata is stored), API rate limiting, an audit-log table for privileged actions, OpenAPI docs endpoint.

## Known limitations to fix before any pilot

1. **Zones and Stages carry illustrative coordinates** from memory. Replace them with the Nairobi mapping test (Phase 0) before use.
2. The dispatch **decision audit records only eligibility-stage exclusions**; drivers removed by the SQL pre-filter (offline, rest-locked, stale, busy) are not yet written to the audit.
3. Whether a short break resets the **rest-guard clock** (`breakResetsClockMs = 30 min`) is a legal question for Kenyan counsel.
4. Quality score in ranking is a neutral constant until ratings exist (Phase 6).
5. API error messages are English only; Kiswahili copy arrives with localisation in the apps.
6. M-Pesa payment is initiated **after** completion for the final amount; pre-authorisation and partial captures are not modelled.
