# Status

_Honest inventory: what exists, what is verified, what is not. Updated 2026-12-29._

## Verified by tests (run in CI on every push)

| Component | What it does | Verified by |
|---|---|---|
| `packages/design-tokens` | Wayline colour/type/space/motion tokens; four time-of-day moods; CSS + Dart generators; also styles the core's status page | 42 tests: WCAG AA contrast for every mood, motion ≤ 250 ms, touch-target minimums, generator output equals the committed Dart — in the package **and** as shipped in the Flutter kit |
| `packages/domain` | Pure business rules: money, itemised fares, fingerprinted quotes, fare-change explanation, trip state machine, pickup PIN, eligibility, fair-queue ranking, offer chain, rest guard, double-entry ledger | 151 tests |
| `services/core` | NestJS 12 ESM API over PostgreSQL: OTP auth, rotating refresh tokens, drivers, GPS ingest, pricing, trips, dispatch, payments, ledger, real-time, outbox, a status page at `/` | 47 tests against a real embedded **PostgreSQL 18.7** |
| `packages/ui_kit` (Flutter 3.50.4) | Wayline themes built from generated tokens: one palette per mood, `Ribbon`, `formatKes` | 15 tests: every mood meets WCAG AA on its surfaces in Dart too; each colour role is wired to its token; the ribbon announces its progress to screen readers and refuses a progress outside 0–1 |
| `apps/passenger`, `apps/driver` | Minimal themed screens ("Wapi?", take-home dashboard) | 4 + 3 tests: colours follow the mood of the hour, and the layout survives a 360 dp phone at double text size |

Total: **240 Node tests and 22 Flutter tests**, all green locally with the same Flutter 3.50.4 CI pins, and in CI.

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
- `npm run dev` compiles and restarts. It used to run through tsx, which cannot boot the service at all (no decorator metadata for injection) — that had never been run until now.

### What the Flutter tests and a rendered check prove

- The theme-change path is right at launch: in dusk and night the default text is the light text colour from the start (checked on a fresh widget tree).
- Both screens were **rendered in all four moods** and inspected: readable text everywhere, the ribbon draws with round caps, cards read as sheets on paper.
- Two real layout faults were found by the double-text-size tests and fixed: the driver header overflowed side by side, and the passenger brand ran off screen beside the mood chip. The money figure now scales down instead of ever being truncated.

## Exists but is NOT yet verified

| Component | State | How it gets verified |
|---|---|---|
| `infra/Dockerfile.core`, `infra/docker-compose.yml` | Conventional multi-stage build and Postgres+PostGIS compose | Manual: `docker compose -f infra/docker-compose.yml up --build` (no Docker in the authoring sandbox) |
| `apps/passenger`, `apps/driver` on a device | No platform folders yet — run `flutter create .` inside each app to add them | Build and run on an Android device/emulator |
| Local database without Docker (`npm run db:start`, embedded PostgreSQL) | Start → stop → start keeps its data on disk and the running API reconnects | Only exercised on this Linux sandbox; not on macOS or Windows |

## Not built yet

- `apps/console`, `apps/portal` (Next.js) — empty directories.
- `packages/contracts` — OpenAPI 3.1 + JSON Schema for events (Phase 1).
- Real adapters: **Daraja (M-Pesa)**, a real **SMS** provider, a real **maps** provider. Everything runs on deterministic mocks behind interfaces.
- Admin/operations features beyond driver verification: incidents/SOS, support, Fare Studio UI, payouts and refunds endpoints (ledger primitives exist in the domain), corporate portal.
- File storage for documents (only metadata is stored), API rate limiting, an audit-log table for privileged actions, OpenAPI docs endpoint.
- **Fonts**: the tokens name Plus Jakarta Sans and Bricolage Grotesque, but no font files are bundled; the themes do not set a typeface, so apps fall back to the platform default until the design-system phase adds them.

## Known limitations to fix before any pilot

1. **Zones and Stages carry illustrative coordinates** from memory. Replace them with the Nairobi mapping test (Phase 0) before use.
2. The dispatch **decision audit records only eligibility-stage exclusions**; drivers removed by the SQL pre-filter (offline, rest-locked, stale, busy) are not yet written to the audit.
3. Whether a short break resets the **rest-guard clock** (`breakResetsClockMs = 30 min`) is a legal question for Kenyan counsel.
4. Quality score in ranking is a neutral constant until ratings exist (Phase 6).
5. API error messages are English only; Kiswahili copy arrives with localisation in the apps.
6. M-Pesa payment is initiated **after** completion for the final amount; pre-authorisation and partial captures are not modelled.
7. The Flutter screens are **scaffolds**, not product screens: placeholder map boxes, an illustrative earnings figure, no booking or trip flow.
