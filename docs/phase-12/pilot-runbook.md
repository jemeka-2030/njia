# The pilot runbook

_The four weeks, day by day. The pilot's scope is already wired into the
platform: `SERVICE_AREA_MODE=zones` geofences quotes to the seeded zones
(Westlands + Kilimani first — shrink the seed's zone list to those two), and
`PILOT_INVITE_MODE=code` with `PILOT_INVITE_CODES` makes passenger sign-up
invitation-only. Drivers are recruited and vetted offline, as always._

## Week 0 — before a single ride

1. **Zones are truth, not memory.** Replace the seeded illustrative
   coordinates with the measured Westlands + Kilimani polygons (Phase 0's
   mapping test). A zone boundary that is wrong by a kilometre strands a
   passenger at a kerb — the geofence refuses with the waitlist message, so
   the failure is honest but still a failure.
2. **Fleet readiness**: 30 drivers with verified documents (`GET
   /v1/admin/drivers` all `verified`, zero pending), a half-day training each
   — the app, the Stages, the pickup PIN (never say it, always show it), the
   rest rules, the SOS, and the payout request flow.
3. **Passengers**: 300 invitations through corporate partners, staff
   communities and matatu SACCOs; each invite code names its channel so
   adoption is attributable. `PILOT_INVITE_CODES` carries them.
4. **Pilot prep engineering** (gate, tracked in the revised backlog): crash
   reporting wired into both apps; the Daraja sandbox adapter behind the real
   `PaymentProvider` interface; real GPS + foreground service verified on two
   low-end devices; backup and a restore drill against the pilot database;
   support hours set (07:00–22:00 EAT) with a named on-call.
5. **Fare rules v1.1 scheduled** through the Fare Studio
   (`POST /v1/admin/fare-rules`) with the pilot's promotion, effective before
   day 1 — the timeline is append-only, so v1 can always be rolled back to.

## The rhythm

- **Daily 09:00 EAT stand-up (15 min)** on the console's live wall: last
  night's scorecard line, open incidents, cash reconciliation gap, and one
  thing a driver said yesterday that the room should hear.
- **Incident review** within 24 h of every SOS or safety flag: the frozen
  snapshot, the response clock, the honest outcome —
  `feedback-templates.md` has the form.
- **Weekly unit economics** against the Phase 0 model; the ledger is the only
  source (`GET /v1/admin/ledger`), the weekly council adds what numbers never
  will.
- **Bug triage**: P0 (ride-blocking, money-wrong, safety) within 4 h around
  the clock during support hours; P1 within 48 h; everything else to the
  backlog with a RICE score.
- **Weekly driver council** (30 min, rotating five drivers, paid for their
  time): the fairness queue explained once, then listened to.

## The in-app instruments

- The passenger sees **one** feedback prompt per week, at most two questions
  (`feedback-templates.md`).
- The driver's "How offers work" sheet and the offer's reasons ("closest ·
  good ratings") are the fairness queue made visible — the council is told
  this is where the reasons come from.
- SOS drills are logged as drills in the incident review notes, never
  silently mixed with real incidents.

## When the pilot ends

The scorecard's launch gate (`pilot-scorecard.md`) is decided at the week-4
review with the actuals in `unit-economics-actual.md` and the revised backlog
prioritised. Two exits: **go** — Phase 13 public-launch hardening begins; or
**extend** — a named gap, a dated fix, a fifth week.
