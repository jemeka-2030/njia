# Status

_Honest inventory: what exists, what is verified, what is not. Updated 2026-12-30, after Phase 8._

## Verified by tests (run in CI on every push)

| Component | What it does | Verified by |
|---|---|---|
| `packages/design-tokens` | Wayline colour/type/space/motion tokens; four time-of-day moods; CSS + Dart generators; also styles the core's status page | 42 tests: WCAG AA contrast for every mood, motion ≤ 250 ms, touch-target minimums, generator output equals the committed Dart — in the package **and** as shipped in the Flutter kit |
| `packages/domain` | Pure business rules: money, itemised fares, fingerprinted quotes, fare-change explanation, trip state machine, pickup PIN, eligibility, fair-queue ranking, offer chain, rest guard, double-entry ledger, two-way ratings (fixed tag vocabularies, one rating per trip per side, the quality score shrunk toward a neutral prior while the sample is small) | 159 tests |
| `packages/contracts` | The OpenAPI 3.1 document (50 paths, 56 operations) and the event schemas for the four outbox topics | 11 tests: every $ref resolves, every component is reachable, no dead weight — and the zod event schemas are proven structurally equal to the JSON Schemas published in the document |
| `packages/api_client` (Dart) | The typed client for the whole API: token handling with one silent refresh, the realtime `/rt` channel with reconnection, every model the screens read, trip history pages by cursor, ratings, saved places, driver earnings and the documents shelf, M-Pesa payment intents and payout requests | 12 tests against a scripted HTTP core, incl. the 401-refresh-retry, the error envelope, and the query-string path bug the history tests caught (a path with `?limit=` used to be percent-encoded into the request path) |
| `services/core` | NestJS 12 ESM API over PostgreSQL: OTP auth, rotating refresh tokens, drivers, GPS ingest, pricing, trips, dispatch, payments, ledger, refunds, payouts, SOS incidents, staff read endpoints, two-way ratings, saved places, trip history, driver earnings, the documents shelf, mock-location flagging, the Fare Studio (versioned rules, schedule, rollback, a 30 s quote cache), driver-initiated payout requests with staff approval, real-time, outbox, rate limiting, audit log, a status page at `/` and the contract at `/v1/openapi.json` | 83 tests against a real embedded **PostgreSQL 18.7** |
| `apps/console` (Next.js 15) | The operations console, styled by the generated Wayline CSS: live wall, incident room with the SLA clock, driver desk, money desk (refunds, payouts, ledger), audit viewer | Build + typecheck in CI; **driven in a real browser** against the running core: sign-in, every desk rendering live data, an incident picked up and resolved, a refund and a payout posted through the forms and settled by the signed callback, every step visible in the audit viewer |
| `packages/ui_kit` (Flutter 3.50.4) | Wayline themes built from generated tokens: one palette per mood, `Ribbon`, `formatKes` | 15 tests: every mood meets WCAG AA on its surfaces in Dart too; each colour role is wired to its token; the ribbon announces its progress to screen readers and refuses a progress outside 0–1 |
| `apps/passenger`, `apps/driver` | The real vertical slice plus the passenger depth: sign-in, stage picker → itemised quote → book → live trip with PIN, then rate the driver from the fixed tag list (passenger); saved places that quote by tap and save by name; the receipt drawer, paged by cursor; online toggle, offer sheet with countdown and the reasons it was offered, accept, arrive, PIN pad, complete, resume via `GET /v1/trips/active`; the week's take-home with the trips behind it, the documents shelf with expiry badges and what is still missing, the rest-guard banner with the hour it ends, "How offers work" in plain words, payout request from the wallet (driver); payment-method choice at booking and the M-Pesa pay flow — honest pending state, retry, paid receipt (passenger) | 4 + 3 end-to-end widget tests that drive the whole flows against a scripted core — booking through rating, places, history paging; Android platform folders in place |

Total: **295 Node tests and 34 Flutter tests**, all green locally with the same Flutter 3.50.4 CI pins, and in CI. The console adds no automated tests yet — its verification is the build, the typecheck and the browser drill recorded above.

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
- **Fares follow the Nairobi clock.** A quote made during Nairobi night hours carries a `NIGHT` line of exactly the rule's percentage of the ride; the test reads the active rule and the clock instead of assuming daytime.
- The status page lists **exactly the routes the build serves** (read from the controllers), and in production it publishes none of them and never the development code.
- `services/core/.env` is loaded for local runs and **never overrides the real environment** — checked in a real child process, not Jest's sandbox.
- **Real-time clients are refused at the handshake.** Without a valid access token, or with a forged one, a socket never connects; the default namespace is refused too. Nest's `handleConnection` alone would not have held back a client's messages.
- **Every route is rate limited** — per user when signed in, per client address when not, with a stricter bucket for sign-in and a separate one for provider webhooks; probes (`/healthz`, `/readyz`) are never throttled. A refused request gets `429` with a `Retry-After`, and the counter resets when the window passes.
- **Every privileged action is an immutable audit record**: driver verification, refunds and payouts all write to `audit_log` inside the transaction that does the action — and UPDATE/DELETE on the table are refused by triggers, like the ledger.
- **A refund takes the money back honestly**: only a paid M-Pesa trip can be refunded, with a reason; the driver net and the platform fee are taken back, what the passenger is owed is credited, the trial balance returns to zero, the event stream tells the passenger, and a second refund is refused.
- **A payout moves no money until a signed callback says so.** The request is pending and the wallet is unchanged; the callback (with `kind: payout`) posts the ledger; a duplicate callback changes nothing twice; overpaying what the driver is owed is refused; a failed callback leaves the wallet untouched and is audited.
- **The contract cannot lie**: `GET /v1/openapi.json` serves `packages/contracts`, and a core test compares the document's route table with the routes the controllers actually register (the same introspection the status page uses). The outbox payloads the real flows produce are validated against the published event schemas.
- **An SOS is frozen evidence**: raised on a live trip by its passenger only, the snapshot carries who is in the car, the vehicle and the last known location; repeated taps join the open alert; a stranger's SOS is refused and so is one on a finished trip. The queue orders by age with the SLA clock, `acknowledge` stops the clock and is audited, `resolve` demands an honest code — and a resolve with nobody having looked first still records the first response.
- **The console reads only what the role may see** — the live wall, driver desk, payout queue, ledger and audit viewer are each refused to the roles that do not own them (tested), and the console hides the same desks from the same roles in its navigation.
- **Ratings are earned, not invented**: whole stars 1–5, tags only from the fixed vocabulary (a driver-side tag is refused when a rider rates, and vice versa), one verdict per side per trip, only after the trip is terminal — and a cancelled trip with no driver has nobody to rate. The passenger's average over the last 30 days (shrunk toward a neutral prior) feeds the dispatch quality score, and the ranked reasons tell the winning driver why.
- **The week's take-home is the settlement, not a re-quote**: per-day nets and per-trip rows come from the `settlement` each completed trip already carries, bucketed by the Nairobi clock; gross is the final total (which may differ from the quote), net is always less than it. The window is the caller's, 1–31 days, anything else is a 400.
- **The documents shelf tells the truth early**: every document with `ok` / `expiring_soon` / `expired` from the server, plus the required types still missing — and the safety desk, not the driver, is the only one who sees a flagged spoof: a point the OS calls mocked sets `mock_locations_at` on the driver, the response and the driver's own summary say nothing about it, and `GET /v1/admin/drivers` carries it to staff.
- **The Fare Studio changes prices without a deploy**: scheduling a version appends to the fare-rule timeline and trims the window of the rule it replaces — history before the change is never touched, quotes keep the version they were computed with, and the quote cache (30 s TTL, dropped on schedule) means the next quote after a change already carries it. Rollback restores the previous version's prices as a NEW version — the timeline is append-only. Both actions are audit-log records, admin-only.
- **A driver's payout is a request, not a transfer**: `POST /v1/driver/payouts` queues what they are owed (one open request at a time, nothing if nothing is due); the wallet does not move. Staff approval re-checks the driver's current position and starts the B2C transfer; only the verified provider callback posts the ledger. A request that has gone stale — the driver now being owed less — is refused at approval.
- **M-Pesa payment is honest end to end**: the passenger initiates after the ride completes; the trip reads `pending`, never `paid`, until the core's verified callback says so; failure keeps the money untouched and offers a retry.
- **Saved places are private and capped**: ten per passenger, another passenger's list is empty and their DELETE is a 404, a stage pin must exist, and history pages by cursor walk every row exactly once, terminal trips only.
- `npm run dev` compiles and restarts. It used to run through tsx, which cannot boot the service at all (no decorator metadata for injection) — that had never been run until now.
- **`npm audit` is clean** — 0 known advisories, production and dev. It was not: Next.js pinned a vulnerable `postcss` (high, build-time XSS) and Jest's toolchain carried vulnerable `glob`/`minimatch` (moderate). All three are now forced to patched versions through root `overrides`; the full suite (274 tests) and the console build pass with them. CI fails on any future high/critical production advisory.

### What the Flutter tests and a rendered check prove

- The theme-change path is right at launch: in dusk and night the default text is the light text colour from the start (checked on a fresh widget tree).
- Both screens were **rendered in all four moods** and inspected: readable text everywhere, the ribbon draws with round caps, cards read as sheets on paper.
- Two real layout faults were found by the double-text-size tests and fixed: the driver header overflowed side by side, and the passenger brand ran off screen beside the mood chip. The money figure now scales down instead of ever being truncated.

## Exists but is NOT yet verified

| Component | State | How it gets verified |
|---|---|---|
| `infra/Dockerfile.core`, `infra/docker-compose.yml` | Conventional multi-stage build and Postgres+PostGIS compose | Manual: `docker compose -f infra/docker-compose.yml up --build` (no Docker in the authoring sandbox) |
| `apps/passenger`, `apps/driver` on a device | Platform folders exist; debug APKs build in CI (`apk` workflow) but have never been installed on real hardware | Sideload the APK from a workflow run and drive a trip |
| Local database without Docker (`npm run db:start`, embedded PostgreSQL) | Start → stop → start keeps its data on disk and the running API reconnects | Only exercised on this Linux sandbox; not on macOS or Windows |

## Not built yet

- `apps/portal` (Next.js) — the business & fleet portal is Phase 10.
- Driver depth not built yet: real GPS and the Android foreground-service ("Njia is navigating"), battery-adaptive intervals, Play Integrity at login, map navigation to the pickup and the staged Stage pin, wallet transaction list and weekly statements, driver SOS / "I feel unsafe", support chat, appeals, lost-item reports — all need real device work or provider adapters. The destination stays visible to the driver from accept; the "reveal only after PIN" staging from the Phase 7 plan is not enforced server-side yet.
- Phase 8 remainder: the Fare Studio has a backend and API (list, schedule, rollback) but **no console UI** — no zone editor, no simulation over historical trips; the money desk has **no reconciliation report against a provider statement** and **no two-step refund approval** above a threshold; the payout threshold amounts and velocity limits beyond "one open request" are not configured; a real **Daraja adapter** replaces the signed mock when credentials exist (the interface, signature check and callback handling are the real ones).
- The Phase 9 remainder: a **map** in the console (today: text coordinates), real-time pushes to the console (desks poll), the escalation ladder, per-action MFA for finance, NTSA accident report export, SMS fallback ingestion for SOS, audit log export, two-step refund approval.
- Real adapters: **Daraja (M-Pesa)**, a real **SMS** provider, a real **maps** provider. Everything runs on deterministic mocks behind interfaces — including payouts: the ledger records the money the day a real B2C adapter confirms it.
- Fare Studio UI (fare rules are loaded by seed and SQL for now).
- File storage for documents (only metadata is stored).
- **Fonts**: the tokens name Plus Jakarta Sans and Bricolage Grotesque, but no font files are bundled; the themes do not set a typeface, so apps fall back to the platform default until the design-system phase adds them.

## Known limitations to fix before any pilot

1. **Zones and Stages carry illustrative coordinates** from memory. Replace them with the Nairobi mapping test (Phase 0) before use.
2. The dispatch **decision audit records only eligibility-stage exclusions**; drivers removed by the SQL pre-filter (offline, rest-locked, stale, busy) are not yet written to the audit.
3. Whether a short break resets the **rest-guard clock** (`breakResetsClockMs = 30 min`) is a legal question for Kenyan counsel.
4. API error messages are English only; Kiswahili copy arrives with localisation in the apps.
5. M-Pesa payment is initiated **after** completion for the final amount; pre-authorisation and partial captures are not modelled.
6. The Flutter screens are **product flows without a map yet**: pickup is a fixed CBD reference point and destinations are the seeded stages plus saved places — no GPS, no map canvas, no address search.
7. **Rate limiting is per process** (in-memory fixed windows). One instance protects itself; a multi-instance deployment needs the Redis-backed limiter planned for Phase 11 hardening.
8. A **refund after the driver was already paid out** drives that driver's payable negative — the driver owes the platform the net back. Correct as accounting, but the console (Phase 9) should show it as a driver debt, and the payout risk checks should account for it.
9. The money desk has **no two-step approval** above a threshold yet (the console's refund modal, Phase 9) — today a single admin or finance token settles it, and only the audit log records who.
10. The console **polls** (3–15 s per desk) instead of listening to the real-time gateway; an operator sees an SOS within a few seconds, not instantly.
11. The incident room has **no escalation ladder yet** — a breach turns red, but nobody is paged; and an SOS raised before a driver accepted renders "no driver yet" (honest, but the drill for that case should be written).
