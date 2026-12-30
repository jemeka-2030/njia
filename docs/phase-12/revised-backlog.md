# The revised backlog — RICE after Phases 5–8

_Everything the honest inventory (`docs/STATUS.md`) still lists as not built,
scored for the pilot and the launch beyond it. Reach · Impact · Confidence ·
Effort, 1–5 each; the score is R+I+C−E so a big effort subtracts. Owner and
date are assigned at the weekly review, never here._

| # | Item | R | I | C | E | Score | When |
|---|---|---|---|---|---|---|---|
| 1 | Measured Westlands + Kilimani zone polygons (Phase 0 mapping test) — the geofence is only as true as this | 5 | 5 | 5 | 2 | 13 | Before week 1 |
| 2 | Crash reporting wired into both apps (Crashlytics or equivalent) — the crash-free gate has no source without it | 5 | 5 | 4 | 2 | 12 | Week 0 |
| 3 | Daraja sandbox adapter behind the real `PaymentProvider` interface — the payment-success gate is meaningless on the mock | 5 | 5 | 4 | 3 | 11 | Week 0–1 |
| 4 | Real GPS + Android foreground service ("Njia is navigating") on two low-end test devices, battery logged | 5 | 4 | 3 | 4 | 8 | Week 0–1 |
| 5 | Backup + a rehearsed restore drill against the pilot database | 5 | 4 | 5 | 2 | 12 | Week 0 |
| 6 | Redis-backed rate limiting + offer state for a second instance (single-process today, documented) | 4 | 3 | 4 | 3 | 8 | Launch hardening |
| 7 | Fare Studio console UI: zone editor, simulation over historical trips, scheduled activation view | 3 | 3 | 4 | 3 | 7 | Pilot, week 2–3 |
| 8 | Reconciliation report vs the provider statement + discrepancy list (money desk) | 4 | 4 | 4 | 3 | 9 | Pilot, week 1 |
| 9 | Two-step refund approval above a threshold (money desk) — the audit log is the only control today | 4 | 4 | 4 | 1 | 11 | Pilot, week 1 |
| 10 | Destination revealed to the driver only after the PIN (server-enforced staging) | 3 | 3 | 4 | 2 | 8 | Pilot |
| 11 | Wallet transactions list + weekly statement in the driver app | 3 | 3 | 4 | 2 | 8 | Pilot, week 3 |
| 12 | Driver SOS / "I feel unsafe" discreet alert into the incident queue | 4 | 5 | 3 | 3 | 9 | Pilot, week 1 |
| 13 | Support chat (ticket-backed) and appeals flow; lost-item reports with photo | 3 | 3 | 3 | 4 | 5 | Launch hardening |
| 14 | Map canvas in the apps and the console (text coordinates today) | 3 | 3 | 3 | 5 | 4 | Launch hardening |
| 15 | Kiswahili copy + localisation pass over every string | 4 | 3 | 4 | 3 | 8 | Pilot, week 2 |
| 16 | Fonts bundled (Plus Jakarta Sans, Bricolage Grotesque) — tokens name them, no files ship | 2 | 2 | 5 | 1 | 8 | Launch hardening |
| 17 | Real SMS provider adapter (console today) — OTP delivery is the sign-in lifeline | 5 | 5 | 5 | 2 | 13 | Week 0 |
| 18 | Escalation ladder for breaches (incident room pages nobody today) | 4 | 4 | 4 | 2 | 10 | Pilot, week 1 |
| 19 | Document file storage (metadata only today) + one-tap renewal upload | 2 | 2 | 3 | 3 | 4 | Launch hardening |
| 20 | Refund-after-payout shown as a driver debt in the money desk; payout risk checks account for it | 3 | 3 | 4 | 2 | 8 | Pilot, week 2 |
| 21 | Console listens on the real-time gateway instead of polling (SOS within seconds, not 15) | 3 | 3 | 3 | 3 | 6 | Launch hardening |
| 22 | The business & fleet portal (Phase 10 as planned) | 3 | 3 | 3 | 5 | 4 | Post-pilot |

**The pilot's own cut**: items 1, 2, 3, 5, 9, 12, 17 are the week-0 gate —
nothing else on this list blocks the first ride. Items 4, 7, 8, 10, 11, 15,
18, 20 make the pilot *safe and measurable* by week 2. The rest is the road to
a public launch in Phase 13.
