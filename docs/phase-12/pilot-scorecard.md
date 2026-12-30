# The pilot scorecard

_Four weeks, two zones (Westlands + Kilimani), 30 vetted drivers, 300 invited
passengers. The gate to public launch is the acceptance column — a metric is
only as good as where it comes from, so every row names its source in the
system._

| Metric | Target | Gate to launch | Where it comes from |
|---|---|---|---|
| Match rate (trips offered → accepted) | ≥ 70% | — | `offers.outcome` (ACCEPTED vs DECLINED/EXPIRED), counted nightly |
| Time-to-match p50 / p95 | ≤ 2 min / ≤ 4 min in zone | p50 ≤ 4 min | `trip_events`: REQUESTED → DRIVER_ASSIGNED timestamps |
| Completion rate (booked → COMPLETED) | ≥ 85% | **≥ 92%** | `trips.status` terminal mix, daily |
| Payment success (initiated M-Pesa → paid) | ≥ 95% | **≥ 98%** | `payment_intents.status` vs verified callbacks |
| Cash reconciliation (cash held vs paid out) | gap ≤ 1% | no unexplained gap | `journal_lines` on `driver_cash_receivable:{id}` vs payouts |
| SOS drill response | first ack ≤ 60 s | **every drill inside SLA** | `incidents.acknowledged_at - created_at`, drills weekly |
| Crash-free sessions | ≥ 99% | **≥ 99.5%** | App telemetry (Crashlytics or equivalent, added at pilot prep) |
| Contribution per trip (net − variable costs) | ≥ 0 before fixed costs | **non-negative** | `trips.settlement.platformFeeMinor` minus pilot incentives; weekly sheet |
| Driver net earnings / day | ≥ KSh 1,800 median | — | `GET /v1/driver/earnings` over the fleet, daily |
| No-driver rate | ≤ 8% of requests | — | `dispatch.decision` audit: rounds that exhausted without an accept |
| Support SLA (first response) | ≤ 15 min in support hours | — | Support ticket log (manual until the portal exists) |
| NPS (passenger, weekly) | ≥ 40 | — | The ≤ 2-question prompt (see feedback-templates) |
| Driver council sentiment | reviewed weekly, actions logged | — | The council notes template (see feedback-templates) |

## How each number is pulled

- **Nightly (09:00 stand-up)**: a one-page SQL extract run by ops against the
  pilot database (the queries live in `docs/phase-12/queries.sql` when written;
  until then the money desk's `GET /v1/admin/trips` + `GET /v1/admin/ledger`
  and the audit viewer carry the raw truth).
- **Weekly**: unit economics vs the Phase 0 model —
  `docs/phase-12/unit-economics-actual.md` is filled from the ledger, never
  from memory.
- **SOS drills**: one scheduled drill per week per zone — a staff passenger
  raises a real SOS on a real trip with a driver briefed beforehand; the
  incident room clock is the measurement, and the drill is marked as such in
  the incident review notes.

## The launch gate

The pilot ends when **all** of these hold for the final two weeks: completion
rate ≥ 92%, payment success ≥ 98%, median time-to-match ≤ 4 minutes in zone,
every SOS drill inside SLA, crash-free ≥ 99.5%, contribution per trip
non-negative before fixed costs, and **no unresolved safety incidents**. A
missed gate goes to the weekly review with a dated action and an owner — never
a quiet exception.
