# Runbook

## Requirements

- Node 24 (ESM packages; Jest needs `--experimental-vm-modules`, already set in the scripts).
- For the service: PostgreSQL 16+. Tests need no database — they boot an **embedded PostgreSQL 18** (binaries fetched from Maven Central on first run).
- The apps point at the core with `NJIA_CORE_URL` (Android emulator default `http://10.0.2.2:4000`).
- Flutter **3.50.4** (the version CI pins) is only needed to work on `packages/ui_kit`, `apps/passenger`, `apps/driver`.
- Material comes from the `material_ui` package, not the SDK. Import `package:material_ui/material_ui.dart`; never `package:flutter/material.dart` — it is deprecated since Flutter 3.47 and, in this Flutter, is a *separate copy* of the library whose types do not mix with `material_ui`'s. CI runs the analyzer with `--fatal-infos`, so a deprecated import fails the build.

- Do not run the service through `tsx`: esbuild emits no decorator metadata, so Nest's dependency injection hands every constructor `undefined`. `npm run dev` compiles with `tsc --watch` and restarts `node --watch dist/main.js`; only plain scripts (seed, migrate, the dev-db tool) use tsx.

## Install and verify

```bash
npm ci
npm run build        # domain → design-tokens → contracts → core
npm run typecheck
npm test             # tokens (42) · domain (151) · contracts (11) · core (70, real Postgres)
npm run build --workspace @njia/console   # the operations console
npm run test:flutter # ui_kit (15) · passenger (4) · driver (3): format check, analyze, tests
```

`GET /` is a status page: live and ready probes, and — outside production — every route the build serves, read from the controllers, plus the development sign-in code when one is configured.

## Flutter packages

```bash
npm run test:flutter                          # everything CI's Flutter job runs, locally
npm run build --workspace @njia/design-tokens # regenerates the Dart tokens…
cp packages/design-tokens/dist/dart/wayline_tokens.dart packages/ui_kit/lib/src/wayline_tokens.dart   # …ship the new copy
```

Rules that keep the three packages honest:

- `packages/ui_kit/lib/src/wayline_tokens.dart` is **generated**. Never edit or reformat it; regenerate and copy. The generator writes a `dart format off` marker, and a design-tokens test fails the moment the shipped copy differs by even a newline.
- **Colour comes from the mood, never from a raw token.** Screens take a `NjiaMood`, get a `WaylinePalette` with `paletteFor(mood)` and a theme with `waylineTheme(mood)`. Tests assert every colour role equals its token for every mood.
- **Derive text styles from the theme** (`Theme.of(context).textTheme.labelLarge?.copyWith(…)`), never write a bare `TextStyle(fontSize: …)` at a widget site: a bare style drops the typeface.
- Lengths are `double` tokens (`Wayline.spaceLg`, `Wayline.radiusCard`) and fit Flutter's sizing APIs directly; counts such as `Wayline.motionFastMs` are `int`.
- Money is formatted with `formatKes(minor)` from integer minor units, mirroring the domain's `formatMoney`.
- Widget tests set `hour` on the app (`NjiaPassengerApp(hour: 22)`) to pin the mood; a screen should also pass the phone-width, double-text-size test (`tester.view.physicalSize`, `textScaleFactorTestValue = 2`).
- To look at a screen, render it in a test with `tester.binding.runAsync(() => boundary.toImage())` and `pumpAndSettle()` — without `runAsync` the second readback hangs, and without settling you capture a theme mid-transition.

## Run the core locally

```bash
# Option A: docker (Postgres 16 + PostGIS + API)
cp services/core/.env.example services/core/.env     # set DATABASE_URL, JWT_SECRET, PAYMENT_WEBHOOK_SECRET
docker compose -f infra/docker-compose.yml up --build
npm run seed --workspace @njia/core                   # fare rule v1, zones, stages

# Option B: any Postgres you already have
export DATABASE_URL=postgres://user:pass@localhost:5432/njia
export JWT_SECRET=$(openssl rand -hex 32)
export PAYMENT_WEBHOOK_SECRET=$(openssl rand -hex 16)
npm run dev --workspace @njia/core                    # tsc in watch mode, restarts on each compile; MIGRATE_ON_START applies migrations
npm run seed --workspace @njia/core

# Option C: no Docker at all — the embedded PostgreSQL the tests use
cp services/core/.env.example services/core/.env   # then set DATABASE_URL=postgres://njia:njia@127.0.0.1:5432/njia
npm run db:start                                   # detached server, data kept in services/core/.pgdata/dev
npm run seed
npm run db:status / npm run db:stop                # the API keeps working across db:stop; it reconnects on db:start
```

`services/core/.env` is read automatically by the server and the scripts when it exists, and a value already set in the real environment always wins — which is how containers configure the service. Option C is for development only: fsync is off, so never use it for data you cannot afford to lose.

Health: `GET /healthz` (live) and `GET /readyz` (database + migrations).

### Environment

Everything is validated at boot (`src/config/env.ts`); the process refuses to start on a bad value. See `services/core/.env.example`. The ones that matter:

| Variable | Note |
|---|---|
| `JWT_SECRET` | ≥ 32 chars. Also keys the derived pickup PIN. Rotating it invalidates all sessions and changes all outstanding PINs. |
| `PAYMENT_WEBHOOK_SECRET` | HMAC-SHA256 over the **raw** request body, hex, in `x-njia-signature`. |
| `OTP_DEV_CODE` | Fixed code for development **only**; ignored in production. |
| `DISPATCH_TTL_MS` | How long an offer stays open for one driver (12 s). |
| `LOCATION_STALE_MS` | GPS older than this is treated as absent (60 s). |
| `RATE_LIMIT_WINDOW_SECONDS` | One fixed window for all buckets (60 s). |
| `RATE_LIMIT_MAX` / `RATE_LIMIT_AUTH_MAX` / `RATE_LIMIT_WEBHOOK_MAX` | Requests allowed per window: any route / sign-in routes / provider webhooks (600 / 30 / 600). Counts are per user when signed in, per client address when not; in-process, so per instance. `/healthz` and `/readyz` are never throttled. |
| `INCIDENT_SLA_SECONDS` | First-response target for an SOS (60 s). The console's incident room runs this clock. |
| `STAFF_DEMO_PHONE` | The demo console admin phone the seed creates outside production (default `+254700000001`). Never seeded in production. |

Never commit `.env`. Production needs a real SMS provider adapter before launch; today codes are logged by the `console` provider.

## API (v1)

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/otp/request`, `POST /auth/otp/verify`, `POST /auth/refresh`, `POST /auth/logout` |
| Driver | `GET /driver/me`, `POST /driver/availability`, `POST /driver/locations` (points may carry `isMock`; a mocked point flags the driver to the safety desk, silently), `POST /driver/documents`, `GET /driver/documents` (the shelf: status, expiry badge, missing types), `GET /driver/earnings?days=` (per-day nets and the trips behind them, 1–31 days), `GET /driver/offer` |
| Offers | `POST /offers/:offerId/accept`, `POST /offers/:offerId/decline` |
| Pricing | `POST /quotes`, `GET /fare-rules/active` |
| Passenger payment | `POST /trips/:id/pay` (M-Pesa intent for a completed trip; the trip reads `pending` until the verified callback) |
| Trips (passenger) | `POST /trips`, `GET /trips` (history, `?limit=&before=`), `GET /trips/active`, `GET /trips/:id`, `GET /trips/:id/events?after=`, `POST /trips/:id/cancel`, `POST /trips/:id/retry`, `POST /trips/:id/pay`, `POST /trips/:id/sos` |
| Ratings | `POST /trips/:id/rating` (201), `GET /trips/:id/rating` — both sides, one verdict each, terminal trips only; the passenger's average feeds the driver's dispatch quality score |
| Saved places | `GET /places`, `POST /places`, `DELETE /places/:placeId` (passenger; ten max, a stage pin must exist) |
| Trips (driver) | `POST /trips/:id/pickup`, `/arrive`, `/start`, `/complete`, `/driver-cancel` |
| Incidents | `GET /incidents`, `POST /incidents/:id/acknowledge`, `POST /incidents/:id/resolve` (support · safety · admin) |
| Safety triggers | `POST /trips/:id/sos` (the passenger's hold-3-seconds cap), `POST /trips/:id/driver-safety` (the driver's discreet long-press — the same queue, no visible change on the driver's screen) |
| The ladder & NTSA | The queue escalates an unanswered open alert itself (audited): response agent → incident lead → ops manager + emergency services. `GET /incidents/:id/ntsa-report` exports the frozen snapshot, the event timeline and the stated 24-hour deadline; an emergency resolution marks the incident NTSA-reportable |
| Money desk | `POST /admin/refunds` (admin · finance, with a reason), `POST /admin/payouts`, `GET /admin/payouts`, `POST /admin/payouts/:id/approve` (the staff step that starts the B2C transfer for a driver's request), `GET /admin/ledger` (admin · finance) |
| Driver money | `POST /driver/payouts` — the driver queues a request for what they are owed (one open at a time); approval and a verified callback move the money |
| Fare Studio | `GET /admin/fare-rules` (the version timeline), `POST /admin/fare-rules` (schedule a version; quotes follow within the 30 s cache TTL), `POST /admin/fare-rules/rollback` (previous prices as a new version) — admin only, audited |
| Pilot scope | `SERVICE_AREA_MODE=zones` geofences quotes to the seeded zones (outside → 409 `SERVICE_AREA` with the waitlist message); `PILOT_INVITE_MODE=code` + `PILOT_INVITE_CODES` makes first-time passenger sign-up invite-only (drivers are vetted offline and never gated). Both default off. The pilot lives in `docs/phase-12/` |
| Admin | `POST /admin/drivers/:id/verify`, `GET /admin/trips` (live wall), `GET /admin/drivers`, `GET /admin/audit` |
| Webhooks | `POST /webhooks/payments/:provider` (signed; `kind` = `collection` \| `payout`) |
| Contract | `GET /v1/openapi.json` — the OpenAPI 3.1 document from `packages/contracts`, proven equal to the routes the build serves |
| Real-time | Socket.IO namespace `/rt`, auth `{ token }` — without a valid access token the socket is **refused at the handshake** and never connects; the default namespace is refused too. Then `trip:subscribe { tripId }` → `trip:event` |

Errors always look like `{ status, error: { code, message, details? } }`. A rate-limited request gets `429 RATE_LIMITED` with a `Retry-After` header.

### The money desk

- **Refunds** (`POST /admin/refunds`, body `{ tripId, reason }`): M-Pesa trips only, only when `payment_state` is `paid`. Takes back the driver net and the platform fee, credits what the passenger is owed via the provider clearing account, sets the trip `refunded`, and writes an audit-log entry. A real provider adapter moves the actual money later; the ledger records the liability immediately. Cash trips are refunded out of band — the driver holds the money.
- **Payouts** (`POST /admin/payouts`, body `{ driverId, amountMinor? }`): the amount defaults to everything the driver is owed (payable minus cash held). The payout is `pending` and moves no money until a **signed** provider callback with `"kind":"payout"` confirms it; only then is the ledger posted. Overpaying what is due is refused, and every step is in the audit log.

### Safety incidents

- **SOS** (`POST /trips/:id/sos`, the trip's passenger): freezes a trip snapshot — passenger and driver phones, vehicle, last known location — into an incident. Repeated taps join the open alert (one live incident per trip). Only a live trip can raise one.
- **The queue** (`GET /v1/incidents`): live alerts first, oldest first, with the SLA clock (`INCIDENT_SLA_SECONDS`, default 60 s) and a breach flag. `acknowledge` records the first response; `resolve` closes with an honest code (`RESOLVED_SAFELY`, `FALSE_ALARM`, `ESCALATED_EMERGENCY`, `PASSENGER_UNREACHABLE`, `DRIVER_UNREACHABLE`) and notes. Both are staff-only and audited.

## The operations console

```bash
# with the core already running on :4000 (see above)
npm run build --workspace @njia/design-tokens     # the console is styled by the generated Wayline CSS
npm run dev --workspace @njia/console              # http://localhost:3000
```

Sign in with a provisioned staff phone and the OTP flow (in development: the
demo admin `+254700000001` from `npm run seed`, code from the core's status
page). The console serves everything same-origin — its pages call `/v1/...`
and its server proxies to the core (`CORE_PROXY_TARGET`, default
`http://localhost:4000`), so there is no CORS and the browser never needs a
second port. The desks — live wall, incident room, driver desk, money desk,
audit — show only what the role may read, and the core enforces the same
matrix on every request. Details and what is still missing:
`apps/console/README.md`.

### Simulating an M-Pesa callback in development

```bash
BODY='{"providerTransactionId":"mock_<intentId>","status":"SUCCESS"}'          # collections
BODY='{"kind":"payout","providerTransactionId":"mockpay_<payoutId>","status":"SUCCESS"}'  # payouts
SIG=$(node -e "console.log(require('crypto').createHmac('sha256',process.env.PAYMENT_WEBHOOK_SECRET).update(process.argv[1]).digest('hex'))" "$BODY")
curl -X POST localhost:4000/v1/webhooks/payments/mock -H 'content-type: application/json' -H "x-njia-signature: $SIG" -d "$BODY"
```

## Operational rules

- **Migrations are forward-only** (`services/core/src/db/migrations/NNN_name.sql`). Each runs in its own transaction and is recorded in `schema_migrations`. `npm run migrate --workspace @njia/core`.
- **Never edit the ledger.** Post it correctly or post a reversal.
- **Never edit the audit log either** (`audit_log`, append-only by trigger): privileged actions — driver verification, refunds, payouts — are recorded there in the same transaction as the action. Corrections are new entries, never edits.
- Back up with `pg_dump`; the journal, `trip_events` and `audit_log` are the audit trail — restore drills are part of Phase 11.
- Dispatch and the outbox run on `DISPATCH_TICK_MS` timers inside the API process; they are safe to run on several instances (row locks + `FOR UPDATE SKIP LOCKED`).
- Going offline is refused mid-trip; a driver who reaches the rest limit is forced offline automatically unless a trip is running.

## Troubleshooting

| Symptom | Cause | Fix |
|---|---|---|
| Jest "Must use import to load ES Module" | ran `jest` directly without the ESM flag | use `npm test` (scripts set `NODE_OPTIONS`) |
| `error TS1272 … import type` | an interface used in a decorated constructor parameter | import it with `import type` |
| Counters "not persisting" on failure | throwing inside `Db.tx` after a write | return a failure value, commit, then throw (ADR 0007) |
| Embedded Postgres cannot start | leftover data dir in `/tmp/njia-test-pg-*` or a stale process | `rm -rf /tmp/njia-test-pg-*`; retry |
