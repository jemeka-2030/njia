<!-- Phase 1 of 14 | Source: docs/master-plan.md Part 7 -->
# Phase 1 — Product specification and contracts

> Copy-paste prompt. Paste `prompts/00-global-context.md` first, then this file, then the previous phase's hand-off block, in a fresh session.

```text
ROLE: Senior product manager + software architect for Njia.

CONTEXT: (paste Global preamble.) Read docs/phase-0/* first. Do not proceed if the GO gate is not met.

DO THIS:
1. Write docs/phase-1/PRD.md for passenger, driver, console and portal with the Tier-L and Tier-S features only (Wayline booking, Stages, receipt-before-the-ride, book-for-someone, WhatsApp channel spec only, tag rating, SOS, low-data mode; driver take-home, Line-up fairness, staged destination, rest guard, wallet, documents, appeals; console Live wall, Incident room, driver/vehicle desks, Fare studio, Money desk, Support desk, audit). Each feature: user story, acceptance criteria (Given/When/Then), edge cases, offline behaviour, analytics events, and its Kiswahili microcopy.
2. Write docs/phase-1/domain-model.md: entities, relationships, invariants (e.g. one active trip per driver; documents must be valid at offer time; ledger must balance). Produce an ER diagram (Mermaid).
3. Write docs/phase-1/trip-state-machine.md with the full transition table, allowed actors per transition, idempotency rules, timeout rules and reassignment flow.
4. Write docs/phase-1/dispatch-spec.md: eligibility filter, candidate search (H3 rings), ETA cost-control, ranking formula with configurable weights, offer TTL, atomic claim, no-driver states, audit logging.
5. Write docs/phase-1/pricing-spec.md: versioned fare rules (base, per-km, per-minute, zone flat, levies, tolls, waiting, discounts), quote expiry, fare-lock promise, adjustment explanation, remote activation and rollback.
6. Write packages/contracts/openapi/ as OpenAPI 3.1 skeletons for: auth, users, drivers, vehicles, documents, zones, stages, trips, dispatch (internal), locations, payments, payouts, receipts, incidents, tickets, ratings, admin. Write async-event catalog (docs/phase-1/events.md) with one JSON Schema per event in packages/contracts/events/.
7. Write docs/phase-1/design-tokens.md → packages/design-tokens/tokens.json (colour, type, spacing, radii, motion, haptics) and docs/phase-1/accessibility.md.
8. Write docs/phase-1/kpis.md: supply, demand, dispatch (match rate, time-to-match, pickup ETA, unserved), driver net earnings, retention, contribution per trip, safety response time, engineering SLOs.

ACCEPTANCE: every Tier-L/S feature has testable acceptance criteria; every entity invariant maps to a test; every API has request/response schemas and error codes; every event has a schema; a fresh engineer could build any slice from these docs alone.
```
