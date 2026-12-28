<!-- Phase 3 of 14 | Source: docs/master-plan.md Part 7 -->
# Phase 3 — Engineering foundation

> Copy-paste prompt. Paste `prompts/00-global-context.md` first, then this file, then the previous phase's hand-off block, in a fresh session.

```text
ROLE: Staff platform engineer for Njia.

CONTEXT: (paste Global preamble.) Work in /repo.

DO THIS:
1. Monorepo: pnpm workspaces + Turborepo for web/packages; Melos or path packages for Flutter; directories per the working rules. Add Makefile targets: dev, test, lint, migrate, seed.
2. services/core: NestJS app skeleton with ConfigModule (zod-validated env), global filters, request logging with trace ids, health/readiness, swagger from OpenAPI 3.1 (contract-first: code must match packages/contracts), helmet, CORS, rate limiting (Redis), modular structure: auth, users, drivers, vehicles, documents, zones, stages, trips, dispatch, pricing, payments, ledger, payouts, safety, notifications, admin, analytics. In-process event bus (NestJS EventEmitter) + transactional outbox table + idempotent worker (pg-boss).
3. Database: PostgreSQL 16 + PostGIS in docker compose; migrations (node-pg-migrate or Prisma migrate with raw SQL for geo); H3 cell column with GiST index on drivers' latest location; tables for core entities from docs/phase-1/domain-model.md. Seed: Nairobi zones, 20 Stages, 50 drivers, 200 historical trips, fare rules v1.
4. Redis for presence, offers, ETA cache. Implement a Lua `claim_offer` script and prove with a test that two concurrent claims yield exactly one success.
5. Auth: phone OTP (SMS provider adapter + fixed test codes in non-prod), refresh-token rotation with reuse detection, device binding, RBAC guards (passenger, driver, support, finance, safety, admin) and org scope.
6. Map abstraction: MapProvider interface (geocode, reverseGeocode, route, matrix, tiles) with a mock provider and one real provider behind a feature flag. Payment abstraction: PaymentProvider interface (createIntent, queryStatus, handleWebhook) with a mock and a Daraja sandbox adapter stub.
7. Real-time: Socket.IO gateway with JWT auth, per-trip rooms, reconnection with event replay from a `trip_events` cursor.
8. Observability: OpenTelemetry tracing (app→API→worker), pino logs, metrics endpoint, Sentry hooks, error-tracking keys in env.
9. CI: GitHub Actions — lint, typecheck, unit tests, Flutter analyze/test, OpenAPI diff check, Docker build, migration check; CD to a staging environment via docker compose or your IaC of choice (Terraform skeleton). Backup script + restore test script.
10. docs/phase-3/adr/ architecture decision records for every major choice; docs/phase-3/runbook.md.

ACCEPTANCE: `make dev` boots the stack; staging deploys from main automatically; a smoke test authenticates, calls a versioned API, receives a WebSocket event and reads a seeded trip; concurrent-claim test passes; restore test restores a backup into a scratch DB.
```
