<!-- Hand-off block | paste after the phase prompt, in place of the previous phase's hand-off -->
# Hand-off: foundation + safety backbone + console as built

> Copy-paste prompt. Paste `prompts/00-global-context.md` first, then the phase prompt, then this block, in a fresh session. Written 2026-12-29 against `57803b1` (Phase 9's first slice is in). Facts, not intentions — verify against `docs/STATUS.md` and `docs/runbook.md` before relying on anything marked NOT built.

```text
HAND-OFF — foundation, safety backbone and console as of 2026-12-29

READ FIRST: README.md, docs/STATUS.md (honest inventory), docs/runbook.md, docs/adr/0001–0009.

REPO: github.com/jemeka-2030/njia (private), branch main, conventional commits. CI on every push: .github/workflows/ci.yml (jobs: node — build, typecheck, audit gate, tests; tokens-in-sync; flutter; console — Next.js build + typecheck).

STACK AS BUILT — where it differs from the master plan's Phase 3 prompt:
- npm workspaces on Node 24 (not pnpm/Turborepo): packages/domain, packages/design-tokens, packages/contracts; services/core; Flutter: packages/ui_kit, apps/passenger, apps/driver; Next.js 15: apps/console.
- NestJS 12 is ESM-only, so services/core and the packages are native ESM (module NodeNext; relative imports end in .js). Jest needs NODE_OPTIONS=--experimental-vm-modules. TypeScript 5.9.
- PostgreSQL via plain SQL. No PostGIS/H3 yet: the geo pre-filter is a bounding box in SQL (ADR 0006). Migrations are SQL files in services/core/src/db/migrations (001 init, 002 audit_log + payouts, 003 incidents).
- No Redis. Offers live in Postgres; the atomic claim is a conditional UPDATE plus partial unique indexes (ADR 0003). Rate limiting is in-process fixed windows (documented as a Phase 11 item to move to Redis for multi-instance).
- packages/domain is pure TypeScript business rules with no framework: integer minor units, itemised computeFare, createQuote + validateQuote, explainFareChange, trip state machine applyCommand with an explicit TRANSITIONS table, PIN hashing, checkEligibility, rankCandidates, OfferRound, restStatus, double-entry Ledger with refund/payout/driver-position postings. services/core never re-implements a rule that lives there.
- packages/contracts (OpenAPI 3.1 + event schemas) is the published contract: the core serves it at GET /v1/openapi.json, a core test proves its route table equals the controllers', and the outbox payloads are validated against its event schemas. Never invent an API field: change contracts first.
- Server-owned trip state machine (ADR 0002). Trip events are numbered and replayable over Socket.IO on the /rt namespace. The access token is checked by connection-level middleware in afterInit (socket.io's namespace.use), so an unauthenticated socket never connects; the default namespace is refused.
- Never run the service through tsx: esbuild emits no decorator metadata, so Nest injects undefined into every constructor. npm run dev = node scripts/dev.mjs (tsc --watch + node --watch dist/main.js). Only plain scripts (seed, migrate, dev-db) use tsx.
- Derived pickup PIN = HMAC(secret, tripId) mod 10000 (ADR 0005); max 3 attempts.
- Ledger: append-only journal in Postgres with triggers and a deferred balance constraint (ADR 0004). Nothing is marked paid — trip fare or payout — without a verified, HMAC-signed webhook over the raw body. Refunds and payouts write audit_log records inside the same transaction; audit_log is append-only by trigger.
- "Commit before you fail" (ADR 0007): inside Db.tx, never persist and then throw — the rollback would erase counters such as OTP attempts or PIN lockout. Return a failure value, commit, then throw.
- Auth: phone OTP (console provider; fixed dev code outside production; staff never self-register — the seed creates a demo admin outside production only), rotating refresh tokens with reuse detection, JWT with role guards.
- Safety: POST /v1/trips/:id/sos (the trip's passenger, a live trip) freezes a trip snapshot into an incident; one live incident per trip (partial unique index); the incident queue orders by age with an SLA clock; acknowledge/resolve are staff-only, audited and emit contract-shaped events.
- Staff desks (GET /v1/admin/...): live trips, drivers, audit viewer (backward paging), payout queue, ledger with trial balance. Roles per desk match the permissions matrix and are tested.
- apps/console (Next.js 15, styled by the generated Wayline CSS): sign-in, live wall, incident room, driver desk, money desk, audit viewer. It calls the core same-origin: /v1 is proxied by next.config.ts rewrites to CORE_PROXY_TARGET (default http://localhost:4000); no CORS. Tokens live in sessionStorage, one silent refresh-and-retry.
- Dependency hygiene: npm audit is 0 (production and dev). Root package.json carries overrides pinning postcss ^8.5.35 (Next 15 ships a vulnerable 8.4.31), glob ^15.0.20 and minimatch ^11.0.31 (Jest's toolchain). CI fails on any high/critical production advisory. Never delete the overrides block casually; re-run npm audit after touching dependencies.
- Flutter 3.50.4 is pinned in CI. Material is the pub package material_ui (^1.14.0): import package:material_ui/material_ui.dart. NEVER import package:flutter/material.dart — deprecated since 3.47 and a separate copy of the library whose types do not mix. CI runs flutter analyze --fatal-infos, so any deprecation fails the build.
- packages/ui_kit/lib/src/wayline_tokens.dart is GENERATED from packages/design-tokens/tokens.json (ADR 0009). To change it: npm run build --workspace @njia/design-tokens, then copy packages/design-tokens/dist/dart/wayline_tokens.dart over it. Never edit or format it; a test fails on any difference.
- Dart tokens: colours are Color values, lengths are double, counts (ms, weights) are int. Every mood must pass WCAG AA on its surfaces in both the TypeScript and the Dart tests.
- Colour comes from the mood, never from a raw token: NjiaMood (sahabu 05–08, mochana 08–17, jioni 17–20, usiku 20–05) → paletteFor(mood) and waylineTheme(mood). Derive text styles from the theme; a bare TextStyle(fontSize: …) at a widget site drops the typeface.
- In widget tests: pin the mood with NjiaPassengerApp(hour: 22); add a 360 dp / 2× text-size test; to read pixels use tester.binding.runAsync(() => boundary.toImage()) after pumpAndSettle().
- Local runs: services/core/.env is loaded automatically and never overrides the real environment. Without Docker, `npm run db:start` boots the embedded PostgreSQL (data kept in services/core/.pgdata/dev; `db:stop`, `db:status`), then `npm run seed`. The core defaults to PORT 4000; the console serves 3000 and proxies to it, so a single-port preview must run the console.
- The core's GET / is a status page (live/ready probes, route table outside production, dev OTP code outside production). In the preview sandbox the console owns port 3000, so its pages are what the operator sees.
- Console dev: CORE_PROXY_TARGET=http://127.0.0.1:4000 npm run dev --workspace @njia/console (Next dev on :3000). Production build works standalone (output: standalone) and was verified.

VERIFIED: 274 Node tests (contracts 11, tokens 42, domain 151, core 70 against an embedded PostgreSQL 18) and 22 Flutter tests (ui_kit 15, passenger 4, driver 3), green locally; CI green through 57803b1's parents. The full stack was run in the sandbox (core :4000, console :3000) and exercised over HTTP: staff sign-in, all five desks, role refusals for passengers, rate limiting with Retry-After, unsigned webhook refused, the OpenAPI contract served, a real itemised quote (NIGHT line — fares follow the Nairobi clock), and the console driven in a real browser end to end. npm audit 0.

NOT BUILT: Redis presence; PostGIS/H3 and the real Nairobi mapping test (zones/stages carry illustrative coordinates — replace before use); real map, payment (Daraja) and SMS adapters (mocks behind interfaces); device binding; OpenTelemetry, Sentry, metrics; CD/staging; backup and restore scripts; document file storage (metadata only). The Docker files exist but were never built (no Docker in the authoring sandbox). Flutter apps have no platform folders yet (run flutter create . inside each) and bundle no fonts. The console has no automated tests — its verification is the CI build plus the recorded browser drill. Multi-instance rate limiting needs Redis (single-process today, documented).

NEXT: Phase 4 (accounts, driver onboarding and verification) or close the Phase 3 leftovers (Redis, PostGIS/H3, real Nairobi seed, OTel, backups). Update this block and docs/STATUS.md at the end of the phase.
```
