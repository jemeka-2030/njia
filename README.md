# Njia

> **Know the way. Know the price. Know who's driving.**

Njia is a Nairobi-first ride-hailing platform with its own identity: no cloned screens, no cloned features. It is one product with five surfaces around one platform core.

| Surface | Path | Stack |
|---|---|---|
| Passenger app | `apps/passenger` | Flutter (Android first) |
| Driver app | `apps/driver` | Flutter |
| Operations console | `apps/console` | Next.js |
| Business & fleet portal | `apps/portal` | Next.js |
| Platform core | `services/core` | NestJS + TypeScript, PostgreSQL, Redis |

Supporting packages: `packages/domain` (pure business rules), `packages/contracts` (OpenAPI + event schemas), `packages/design-tokens` (the "Wayline" design system source of truth).

## Start here

- `docs/master-plan.md` — research, product concept, design blueprint, technical blueprint and the phase-by-phase plan.
- `prompts/` — one copy-paste prompt per phase (0–14). **Run one phase per fresh session.**
- `docs/adr/` — architecture decision records.
- `docs/runbook.md` — how to run, test and operate.

## Status

See `docs/STATUS.md` for what is built, what is verified and what is not.

## Layout

```
apps/            Flutter apps and Next.js web surfaces
services/core    NestJS platform core (API, dispatch, pricing, ledger, real-time)
packages/domain  Pure TypeScript business rules (no framework)
packages/contracts  OpenAPI 3.1 + JSON Schema for every event
packages/design-tokens  Wayline design tokens (single source of truth)
infra/           docker compose, Dockerfiles, environment
docs/            master plan, ADRs, runbook, status
prompts/         per-phase production prompts
```

## Legal note

The regulatory position in Kenya is in transition (High Court judgment [2026] KEHC 13383, suspension to 1 September 2027). Nothing in this repository is legal advice. Re-verify before licensing and launch.

## Licence

Proprietary. All rights reserved. No licence is granted for use outside the project owners.
