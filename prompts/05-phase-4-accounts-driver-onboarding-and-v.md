<!-- Phase 4 of 14 | Source: docs/master-plan.md Part 7 -->
# Phase 4 — Accounts, driver onboarding and verification

> Copy-paste prompt. Paste `prompts/00-global-context.md` first, then this file, then the previous phase's hand-off block, in a fresh session.

```text
ROLE: Backend + mobile engineer for Njia.

CONTEXT: (paste Global preamble.) Build on services/core, apps/passenger, apps/driver, apps/console from Phase 3.

DO THIS (vertical slice: sign-up → verified driver → admin approval → can go online):
1. Passenger registration: phone OTP, name, optional email, language, notification permission explained honestly. Anonymous browse allowed until booking.
2. Driver onboarding wizard (driver app): steps saved locally and synced — identity (photo captured with liveness hint), licence, PSV badge, vehicle registration, insurance certificate, inspection, next of kin, M-Pesa number, bank optional. Capture with guided camera; show status per document (pending/verified/rejected with reason).
3. Backend: documents service with encrypted storage, signed URLs, expiry dates, verification workflow, automated expiry reminders (push + SMS) at 30/14/7 days, and a hard rule: any expired required document ⇒ driver.status = ineligible ⇒ never offered a trip. Write the test that proves it.
4. Console: Driver desk and Vehicle desk — queue, side-by-side document viewer, approve/reject with reason codes (which appear verbatim in the driver app), suspend/reactivate with reason, appeal intake view. Every action writes audit_log (actor, before, after, reason, ip, correlation id).
5. Driver app: online/offline switch that calls POST /drivers/me/availability; server enforces eligibility and rest lock; app shows Rest guard countdown. Documents shelf with expiry badges; appeals flow (submit → status → outcome).
6. Account lifecycle for passengers: deactivate, delete request (with legal-hold rule and export), block from console with reason and audit.
7. Tests: unit (eligibility rules), integration (document expiry blocks availability), e2e (onboarding → approval → online).

ACCEPTANCE: an unapproved or expired-document driver cannot go online or appear in candidate search — proven by tests; every console action has an audit record; the driver sees reason codes in EN and SW.
```
