<!-- Shared context, paste before every phase | Source: docs/master-plan.md Part 7 -->
# Global preamble (paste at the top of every phase prompt)

> Copy-paste prompt. Paste `prompts/00-global-context.md` first, then this file, then the previous phase's hand-off block, in a fresh session.

```text
GLOBAL CONTEXT (Njia transport platform — reuse in every phase)

PRODUCT: "Njia" — a Nairobi-first ride-hailing platform with five surfaces: passenger app (Flutter), driver app (Flutter), operations console (Next.js), business portal (Next.js), platform core (NestJS modular monolith).
PROMISE: Know the way. Know the price. Know who's driving.
DESIGN SYSTEM "Wayline" (source of truth: packages/design-tokens/tokens.json): four moods chosen by the local hour — sahabu 05–08 (paper.warm #F8EDDD), mochana 08–17 (paper #F5F0E6), jioni 17–20 (dusk.warm #1C2838), usiku 20–05 (night #0C1620); sheets on paper themes are #FFFFFF, on dark themes surface.dusk #16263A. Text ink #122029 on paper, snow #F2F5F7 on dark; secondary slate #5B6873 (fog #9BAAB8 on dark); borders mist #E4E0D6 (mistNight #2C3B4A on dark), strong border storm #6B7A8A. The ribbon is the ONLY journey line: lake #0C7060 on paper themes, glow #7CF0D2 on dark themes. Attention ember #AD650A (flame #F2A23A on dark); emergency coral #E5484D (coralNight #FF7B7F on dark), always with icon + label; info skyDeep #2F7FE0 (skyNight #86BCFF on dark). Every mood must pass WCAG AA in the token tests. Typography: Bricolage Grotesque display, Plus Jakarta Sans body, system fallback (not bundled yet). 12-pt grid; radii 28 sheets / 20 cards / 999 pills; depth by layers (map L0, sheet L1, overlay L2, modal L3), not shadows. Motion: ribbon draws in 600ms, everything else ≤250ms, honour prefers-reduced-motion. Every screen ships loading / empty / offline / error / permission / stale states. Languages: English and Kiswahili written natively (microcopy is not literal translation). WCAG 2.2 AA; 48px targets; colour never carries meaning alone.
STACK: Flutter (Android-first then iOS); NestJS + TypeScript; PostgreSQL 16 + PostGIS (+H3 cells for dispatch); Redis for presence/offers only (Postgres is the source of truth); Socket.IO; transactional outbox + idempotent workers; map-provider abstraction layer; payment-provider adapter (Daraja M-Pesa STK Push, B2C, status query; cash; card later); FCM/APNs with SMS fallback; S3-compatible encrypted document storage; OpenTelemetry.
TRIP STATE MACHINE (server-owned): REQUESTED → SEARCHING → OFFERED → DRIVER_ASSIGNED → DRIVER_EN_ROUTE → DRIVER_ARRIVED → IN_PROGRESS → COMPLETED; side states NO_DRIVER, CANCELLED_BY_PASSENGER, CANCELLED_BY_DRIVER; reassignment is the transition back to SEARCHING (event trip.reassigned); flags PAYMENT_PENDING, INCIDENT_OPEN. Payment state is a separate object.
IRONCLAD RULES:
- Never invent API fields; if a contract is missing, stop and ask for it or propose one and wait.
- Never mark a payment successful without a verified callback or status query. Every money change is an immutable double-entry journal entry with an idempotency key. No admin edits a posting.
- A driver cannot be assigned to two trips. Use atomic conditional UPDATE in Postgres.
- Unverified drivers, expired documents, or rest-locked drivers never receive offers.
- No audio/video recording features. Privacy by default: minimum data, staged destination reveal.
- No cloning of any competitor's screens, names, colours or layouts. Follow the Wayline system.
- Deliver in vertical slices that run end-to-end; write tests for business rules; update OpenAPI and the docs/ folder as you go; do not start the next phase.
- At the end: provide a summary with files changed, how to run it, what was tested, what is NOT done, and a hand-off block (architecture facts a fresh session must know).
WORKING RULES: work in /repo (monorepo: apps/passenger, apps/driver, apps/console, apps/portal, services/core, packages/contracts, packages/design-tokens, infra/, docs/, prompts/). Commit at slice boundaries with conventional commits. Keep secrets in .env.example only.
```
