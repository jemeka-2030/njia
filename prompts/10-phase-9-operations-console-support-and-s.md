<!-- Phase 9 of 14 | Source: docs/master-plan.md Part 7 -->
# Phase 9 — Operations console, support and safety

> Copy-paste prompt. Paste `prompts/00-global-context.md` first, then this file, then the previous phase's hand-off block, in a fresh session.

```text
ROLE: Full-stack (Next.js + NestJS) engineer for Njia.

CONTEXT: (paste Global preamble.)

DO THIS:
1. Console shell: night surface, three-pane layout, command palette (⌘K), global search, keyboard shortcuts, role-aware navigation.
2. Live wall: map with live drivers/trips (WebSocket, freshness dots), trip feed filter by state/zone, alerts panel with severity icons + text. Click a trip → drawer: passengers, driver, vehicle, documents status, breadcrumb, events, payment state, actions (call via masked number placeholder, reassign, cancel with reason, open incident).
3. Incident room: SOS queue with SLA clocks (first response target 60 s), trip snapshot, escalation ladder (agent → lead → manager → emergency services), resolution codes, notes, audit. Accident report export (NTSA, 24-hour timer). "Unexpected stop" detection from location pipeline (trip stopped > 5 min off route) raises a soft alert. Runbook docs/phase-9/incident-runbook.md EN + SW scripts.
4. Support desk: tickets from in-app "Report a problem", lost property with photo and return fee rules, fare disputes linked to receipts, SLA clocks, canned replies EN/SW, macros.
5. Stages manager, zones manager (map editing), announcements to drivers.
6. Administration: roles and permissions matrix, per-action MFA for finance and deactivation actions, audit log viewer with export.
7. Insights (basic): match rate, time-to-match, unserved requests, active drivers, trips/day, net earnings distribution, SOS response times; export CSV.
8. Safety service hardening: SOS with SMS fallback ingestion endpoint, trusted contacts, trip-share link audit.

ACCEPTANCE: a console operator can receive an SOS and respond within the SLA in a drill, documented; every privileged action requires the right role and leaves an audit record; an operator cannot alter a financial posting (test).
```
