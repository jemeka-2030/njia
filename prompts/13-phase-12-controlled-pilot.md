<!-- Phase 12 of 14 | Source: docs/master-plan.md Part 7 -->
# Phase 12 — Controlled pilot

> Copy-paste prompt. Paste `prompts/00-global-context.md` first, then this file, then the previous phase's hand-off block, in a fresh session.

```text
ROLE: Launch program manager for Njia (with engineering support).

CONTEXT: (paste Global preamble.)

DO THIS:
1. Pilot plan: 2 zones (e.g. Westlands + Kilimani), 30 veted and trained drivers (run a half-day training on the app, Stages, PIN, SOS, rest rules), 300 invited passengers (corporate partners, staff, communities), 4 weeks.
2. Build pilot instruments: scorecard (match rate ≥ X%, time-to-match p50/p95, completion rate, payment success rate, SOS drills, support SLA, driver net earnings/day, NPS), daily field log template, weekly driver council, in-app feedback prompts (≤ 2 questions).
3. Build the pilot command rhythm: daily 09:00 stand-up on the Live wall, incident review, weekly unit economics vs the Phase 0 model, bug triage (P0 within 4 h).
4. Build feature flags for pilot scope: geofence the service area (booking outside zone → "not yet in your area, join waitlist"), invite-only registration codes, fare rules v1.1, support hours.
5. Collect and analyse: dispatch funnel, no-driver reasons, pickup friction (calls per trip), fare-change frequency, low-data usage, crash-free sessions.
6. Output: docs/phase-12/pilot-scorecard.md, driver-feedback.md, passenger-feedback.md, incident-review.md, unit-economics-actual.md, revised backlog with prioritisation (RICE).

ACCEPTANCE (gate to public launch): completion rate ≥ 92%, payment success ≥ 98%, median time-to-match ≤ 4 min in zone, every SOS drill responded within SLA, crash-free ≥ 99.5%, contribution per trip non-negative before fixed costs, no unresolved safety incidents.
```
