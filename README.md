# Njia

> **Know the way. Know the price. Know who's driving.**

Njia is a Nairobi-first ride-hailing platform with its own identity: no cloned screens, no cloned features. It is one product with five surfaces around one platform core.

| Surface | Path | Stack |
|---|---|---|
| Passenger app | `apps/passenger` | Flutter (Android first) |
| Driver app | `apps/driver` | Flutter |
| Operations console | `apps/console` | Next.js 15, styled by the Wayline tokens |
| Business & fleet portal | `apps/portal` (not started) | Next.js |
| Platform core | `services/core` | NestJS 12 (ESM) + TypeScript, PostgreSQL |

Supporting packages: `packages/domain` (pure business rules), `packages/design-tokens` (the "Wayline" design system source of truth), `packages/ui_kit` (Flutter themes and widgets from those tokens), `packages/contracts` (the OpenAPI 3.1 document and the event schemas — served at `GET /v1/openapi.json` and proven equal to the routes the build serves).

## Start here

- `docs/master-plan.md` — research, product concept, design blueprint, technical blueprint and the phase-by-phase plan.
- `prompts/` — one copy-paste prompt per phase (0–14). **Run one phase per fresh session.**
- `docs/adr/` — architecture decision records.
- `docs/runbook.md` — how to run, test and operate.

## Status

See `docs/STATUS.md` for the honest inventory. In short: the design tokens, the business rules (`packages/domain`), the API contract (`packages/contracts`) and the platform core (`services/core`) exist and are verified by **302 automated tests**, the core ones against a real PostgreSQL. The core enforces API rate limiting, writes every privileged action to an append-only audit log, carries the money desk (refunds and driver payouts, settled only on signed provider callbacks) and the safety backbone: passenger SOS with frozen trip snapshots, an SLA'd incident queue and the staff read endpoints. The operations console (live wall, incident room, driver desk, money desk, audit viewer) is built and was driven in a real browser against the running core. The Flutter apps are real product flows, verified by **40 Flutter tests** against the same Flutter 3.50.4 CI pins: the passenger signs in, prices a ride from the stage picker, books, rides with a pickup PIN, rates the driver from the fixed tag list, saves places and walks the receipt drawer; the driver goes online and drives an offer to completion, sees the week's take-home trip by trip, the documents shelf with expiry badges, the rest-guard banner, "How offers work" in plain words and a payout request from the wallet. M-Pesa payment rides an honest pending-until-confirmed flow, and any change to a fare is explained on the receipt line by line. Both sides can call the response centre — a hold-3-seconds SOS for the passenger, a discreet long-press for the driver — behind an escalation ladder, and the driver sees a destination as a zone until the pickup PIN reveals it. The controlled pilot's scope is config: a geofenced service area, invite-only passengers, and instruments in `docs/phase-12/` — scorecard, runbook, feedback templates, and a RICE-scored backlog. Fares are versioned in a Fare Studio API: a scheduled version changes quotes without a deploy, and rollback restores the previous prices as a new version. Not built yet: the fleet portal, the Fare Studio and Daraja console screens, a map in the console, GPS on the device, and on-device runs.

## Quick start

```bash
npm ci
npm run build && npm test        # tokens · domain · contracts · core
npm run test:flutter            # ui_kit · api_client · passenger · driver (needs Flutter 3.50.4)
cp services/core/.env.example services/core/.env       # set DATABASE_URL, JWT_SECRET, PAYMENT_WEBHOOK_SECRET
docker compose -f infra/docker-compose.yml up --build   # Postgres + API on :4000
npm run seed --workspace @njia/core

# or, with no Docker: the embedded PostgreSQL the tests use
#   DATABASE_URL=postgres://njia:njia@127.0.0.1:5432/njia in services/core/.env, then
#   npm run db:start && npm run seed && npm run dev --workspace @njia/core
```

How to run, the API and operational rules: `docs/runbook.md`. Architecture decisions: `docs/adr/`.

## Layout

```
apps/            Flutter apps and Next.js web surfaces
services/core    NestJS platform core (API, dispatch, pricing, ledger, real-time)
packages/domain  Pure TypeScript business rules (no framework)
packages/ui_kit   Flutter themes and widgets built from the tokens
packages/design-tokens  Wayline design tokens (single source of truth)
infra/           docker compose, Dockerfiles, environment
docs/            master plan, ADRs, runbook, status
prompts/         per-phase production prompts
```

## Legal note

The regulatory position in Kenya is in transition (High Court judgment [2026] KEHC 13383, suspension to 1 September 2027). Nothing in this repository is legal advice. Re-verify before licensing and launch.

## Licence

Proprietary. All rights reserved. No licence is granted for use outside the project owners.
