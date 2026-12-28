<!-- Hand-off block | paste after the phase prompt, in place of the previous phase's hand-off -->
# Hand-off: engineering foundation as built

> Copy-paste prompt. Paste `prompts/00-global-context.md` first, then the phase prompt, then this block, in a fresh session. Written 2026-12-29; first against commit `b1586c9`, extended after the server ran. Facts, not intentions — verify against `docs/STATUS.md` and `docs/runbook.md` before relying on anything marked NOT built.

```text
HAND-OFF — engineering foundation as of 2026-12-29

READ FIRST: README.md, docs/STATUS.md (honest inventory), docs/runbook.md, docs/adr/0001–0008.

REPO: github.com/jemeka-2030/njia (private), branch main, conventional commits. CI on every push: .github/workflows/ci.yml (jobs: node, tokens-in-sync, flutter).

STACK AS BUILT — where it differs from the Phase 3 prompt:
- npm workspaces on Node 24 (not pnpm/Turborepo): packages/domain, packages/design-tokens, services/core; Flutter: packages/ui_kit, apps/passenger, apps/driver.
- NestJS 12 is ESM-only, so services/core and packages/domain are native ESM (module NodeNext; relative imports end in .js). Jest needs NODE_OPTIONS=--experimental-vm-modules. TypeScript 5.9.
- PostgreSQL via plain SQL (services/core/src/db). No PostGIS/H3 yet: the geo pre-filter is a bounding box in SQL (ADR 0006). Migrations are SQL files in services/core/src/db/migrations.
- No Redis. Offers live in Postgres; the atomic claim is a conditional UPDATE plus partial unique indexes (ADR 0003).
- packages/domain is pure TypeScript business rules with no framework: integer minor units, itemised computeFare, createQuote + validateQuote (fingerprint, expiry), explainFareChange, trip state machine applyCommand with an explicit TRANSITIONS table, PIN hashing, checkEligibility, rankCandidates, OfferRound, restStatus, double-entry Ledger. services/core never re-implements a rule that lives there.
- Server-owned trip state machine (ADR 0002). Trip events are numbered and replayable over Socket.IO on the /rt namespace. The access token is checked by connection-level middleware in afterInit (socket.io's namespace.use), so an unauthenticated socket never connects; Nest hands a gateway its namespace (the root Socket.IO server is namespace.server), and the default namespace is refused.
- Never run the service through tsx: esbuild emits no decorator metadata, so Nest injects undefined into every constructor. npm run dev = node scripts/dev.mjs (tsc --watch + node --watch dist/main.js). Only plain scripts (seed, migrate, dev-db) use tsx.
- Derived pickup PIN = HMAC(secret, tripId) mod 10000 (ADR 0005); max 3 attempts.
- Ledger: append-only journal in Postgres with triggers and a deferred balance constraint (ADR 0004). Nothing is marked paid without a verified, HMAC-signed webhook over the raw body.
- "Commit before you fail" (ADR 0007): inside Db.tx, never persist and then throw — the rollback would erase counters such as OTP attempts or PIN lockout. Return a failure value, commit, then throw.
- Auth: phone OTP (console provider; fixed dev code outside production), rotating refresh tokens with reuse detection, JWT with role guards.
- Flutter 3.50.4 is pinned in CI. Material is the pub package material_ui (^1.14.0): import package:material_ui/material_ui.dart. NEVER import package:flutter/material.dart — deprecated since 3.47 and a separate copy of the library whose types do not mix. CI runs flutter analyze --fatal-infos, so any deprecation fails the build.
- packages/ui_kit/lib/src/wayline_tokens.dart is GENERATED from packages/design-tokens/tokens.json. To change it: npm run build --workspace @njia/design-tokens, then copy packages/design-tokens/dist/dart/wayline_tokens.dart over it. Never edit or format it; a test fails on any difference.
- Dart tokens: colours are Color values, lengths are double, counts (ms, weights) are int. Every mood must pass WCAG AA on its surfaces in both the TypeScript and the Dart tests.
- Colour comes from the mood, never from a raw token: NjiaMood (sahabu 05–08, mochana 08–17, jioni 17–20, usiku 20–05) → paletteFor(mood) and waylineTheme(mood). Derive text styles from the theme (Theme.of(context).textTheme); a bare TextStyle(fontSize: …) at a widget site drops the typeface.
- In widget tests: pin the mood with NjiaPassengerApp(hour: 22); add a 360 dp / 2× text-size test; to read pixels use tester.binding.runAsync(() => boundary.toImage()) after pumpAndSettle().

- Local runs: services/core/.env is loaded automatically and never overrides the real environment. Without Docker, `npm run db:start` boots the embedded PostgreSQL (data kept in services/core/.pgdata/dev; `db:stop`, `db:status`), then `npm run seed`. The preview environment of a sandbox must be able to reach the API on port 3000: set PORT.
- `GET /` is a self-contained status page styled by the generated Wayline tokens: live/ready probes, and outside production the exact route table read from the controllers (HealthController + DiscoveryModule) plus the development OTP code. Production publishes none of it.

VERIFIED: 240 Node tests (tokens 42, domain 151, core 47 against an embedded PostgreSQL 18) and 22 Flutter tests (ui_kit 15, passenger 4, driver 3), green locally and in CI. Every mood of both app shells was rendered and inspected. The core was run as a server in the sandbox and exercised over HTTP: sign-in with the development code, and a real itemised quote (with its NIGHT line, because it was night in Nairobi).

NOT BUILT (open items from the Phase 3 prompt): packages/contracts (OpenAPI 3.1) and a swagger/docs endpoint; Redis presence; PostGIS/H3 columns and the full Nairobi seed (zones and stages currently carry illustrative coordinates — replace before use); real map, payment (Daraja) and SMS adapters (mocks behind interfaces); device binding; OpenTelemetry, Sentry, metrics; rate limiting; CD/staging; backup and restore scripts; an audit-log table. The Docker files exist but were never built (no Docker in the authoring sandbox). Flutter apps have no platform folders yet (run flutter create . inside each) and bundle no fonts.

NEXT: either close the Phase 3 gaps above, or start Phase 4 (accounts, driver onboarding and verification) on top of the existing auth/drivers modules in services/core. Update this block and docs/STATUS.md at the end of the phase.
```
