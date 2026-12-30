# Pilot feedback instruments

_Templates, not bureaucracy. Everything here takes minutes a day and produces
the evidence the week-4 review decides on._

## The daily field log (ops, one line per entry)

| Field | Notes |
|---|---|
| Date, zone | Westlands / Kilimani |
| Rides booked / completed / refused (no driver) | From the scorecard extract |
| Anything that surprised you | One sentence, own words |
| Drivers spoken to, what they said | Name optional, words not |
| Passengers helped, and why they needed help | The pickup friction signal |
| Cash gap if any | Against `GET /v1/admin/ledger` |

## In-app passenger prompt (once a week, ≤ 2 questions)

Shown after the receipt, dismissible, never blocking:

1. **0–10**: How likely are you to recommend Njia to a friend? (the NPS line)
2. Only when the score ≤ 6: **What went wrong?** — free text, 200 characters,
   goes to the support queue, not a review site.

## The weekly driver council (30 min, five rotating drivers, paid)

- **Agenda**: the week's scorecard numbers, read aloud and translated — no
  slides; two complaints minimum before any praise; one decision the council
  actually makes (e.g. the pickup-stage rule for a new Stage).
- **Minutes, one page**: who came, the two biggest frictions in their words,
  the decision taken, the owner, the date. Filed in `docs/phase-12/council/`
  week by week.
- **Standing questions**: Is the take-home what the offer card promised?
  Is the rest guard fair? Did the PIN ever fail you? Is the queue fair when
  you decline?

## Incident review form (within 24 h of every SOS / safety flag)

```
Incident id:            Reviewed by:            Date:
Was this a drill?       yes / no   (drills are weekly and labelled)
What the frozen snapshot showed (who was in the car, vehicle, last location):
The clock: raised → acknowledged → resolved, and the SLA verdict:
What the response actually did, in order:
What the driver and passenger each say happened (both asked, both filed):
The honest outcome:       What changes, who owns it, by when:
```

## Unit economics — the weekly actuals sheet

Filled from the ledger (`GET /v1/admin/ledger`), never from memory:

```
Week:                    Fleet size:            Trips:
Gross fares (minor → KSh):            Platform fee:
Promotions (the v1.1 discount, from the fare lines):
Driver nets paid out / still owed:            Cash in drivers' hands:
Variable costs (SMS, M-Pesa fees, maps):            Contribution per trip:
Against the Phase 0 model:   variance and why, in one sentence each:
```

## What never happens

- No metric is invented that the system cannot source (the scorecard names
  the source for every row).
- No driver note goes to the backlog without a RICE score and an owner.
- No safety incident is closed by the person who responded to it — the review
  form requires a second reader.
