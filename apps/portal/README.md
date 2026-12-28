# Business & fleet portal (`apps/portal`)

Next.js web surface for corporate customers and fleet partners. **Not started** —
this directory exists so the workspace layout matches the plan and this README
says what belongs here.

Scope is defined by the master plan and the phase prompt:

- `docs/master-plan.md` — Part 5 (portal surfaces) and the Phase 10 section
- `prompts/11-phase-10-business-fleet-portal.md` — the full phase prompt

In short: corporate accounts with ride policies and monthly invoicing, fleet
partner dashboards (their drivers, their vehicles, their settlement statements
read from the ledger), and self-service management of their people.

The API it consumes is documented at `GET /v1/openapi.json` on the core, generated
from `packages/contracts` (OpenAPI 3.1).
