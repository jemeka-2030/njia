# Operations console (`apps/console`)

Next.js web surface for Njia staff. **Not started** — this directory exists so the
workspace layout matches the plan and this README says what belongs here.

Scope is defined by the master plan and the phase prompt:

- `docs/master-plan.md` — Part 5 (console surfaces) and the Phase 9 section
- `prompts/10-phase-9-operations-console-support-and-s.md` — the full phase prompt

In short: the Live wall (live map of trips and drivers), the Incident room (SOS
queue with SLA clocks), driver and vehicle desks, the Fare Studio, the Money desk
(transaction search, refunds with two-step approval, the payout queue,
reconciliation) and the Support desk — every privileged action reading from the
`audit_log` table the core now writes.

The API it consumes is documented at `GET /v1/openapi.json` on the core, generated
from `packages/contracts` (OpenAPI 3.1).
