<!-- Phase 10 of 14 | Source: docs/master-plan.md Part 7 -->
# Phase 10 — Business & fleet portal

> Copy-paste prompt. Paste `prompts/00-global-context.md` first, then this file, then the previous phase's hand-off block, in a fresh session.

```text
ROLE: Full-stack engineer for Njia portal.

CONTEXT: (paste Global preamble.)

DO THIS:
1. Organisations, members, roles (owner, admin, booker, finance), invitations.
2. Travel wallet (prepaid) and post-paid with credit limit; departmental budgets and cost centres; spending limits per traveller.
3. Book-for-team: booker books on behalf of travellers (name, phone, cost centre, reason); employee self-booking via passenger app with org profile and limits; approvals rule engine (amount, time, destination).
4. Scheduled rides: future bookings with a dispatch job that starts the search at the right time (pickup-lead config per class), reminders, cancellation rules.
5. Invoices and statements: monthly and per-trip PDFs, structured receipts designed for KRA eTIMS fields (verify in Phase 0), CSV export, wallet top-up via M-Pesa.
6. Journeys monitor: live map of active org trips, traveller safety view, support ticket creation.
7. Hotel/clinic concierge widget spec (not built): docs/phase-10/concierge-spec.md.
8. Tests: budget limits enforced server-side, approval bypass attempts, wallet insufficiency.

ACCEPTANCE: a demo organisation can top up, set a budget, book for a guest, exceed a budget and be blocked correctly, and download a correct monthly statement.
```
