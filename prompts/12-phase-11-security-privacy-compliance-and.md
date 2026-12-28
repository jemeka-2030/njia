<!-- Phase 11 of 14 | Source: docs/master-plan.md Part 7 -->
# Phase 11 — Security, privacy, compliance and quality

> Copy-paste prompt. Paste `prompts/00-global-context.md` first, then this file, then the previous phase's hand-off block, in a fresh session.

```text
ROLE: Application security engineer + QA lead for Njia.

CONTEXT: (paste Global preamble.)

DO THIS:
1. Privacy programme: records of processing, privacy notice EN/SW (in-app and web), lawful-basis mapping, consent receipts, DPIA for location tracking and SOS (docs/phase-11/dpia.md), retention schedule per data class with a job that enforces it (configurable; trip data, location raw points, ID documents, incident records), deletion and export flows, cross-border transfer register, ODPC registration checklist.
2. Security hardening: OWASP MASVS checklist for both apps; OWASP API Top 10 for core; secrets in a vault; signed webhooks with replay protection; rate limits per route; OTP brute-force limits; device/session management UI; encryption at rest; signed URL expiry; dependency scanning; SBOM.
3. Penetration test (external) of API, apps and console; fix criticals; retest. Load test: 5,000 concurrent trips, 500 location updates/s, dispatch p95 < 2 s; report. Resilience: Redis down, provider down, DB failover; document behaviour.
4. Device matrix testing: 15 low/mid/high Android devices + 5 iOS; 2G/3G/4G profiles; battery; data consumption per session. Fix and report.
5. Payment certification: Daraja sandbox and production go-live checks; reconciliation for a full week in staging.
6. Backup restoration drill; incident response plan and tabletop; status page.
7. Store readiness: Play Console and App Store policies (background location justification, data-safety forms), privacy labels, age rating.
8. Release checklist and sign-offs: security, legal, payments, safety (staffed centre roster confirmed), support.

ACCEPTANCE: zero open critical/high security findings; DPIA and retention schedule approved; load and device reports pass stated thresholds; the release checklist is fully signed.
```
