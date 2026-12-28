<!-- Phase 0 of 14 | Source: docs/master-plan.md Part 7 -->
# Phase 0 — Business, legal and supplier validation (non-coding)

> Copy-paste prompt. Paste `prompts/00-global-context.md` first, then this file, then the previous phase's hand-off block, in a fresh session.

```text
ROLE: You are a senior product strategist and East-African mobility analyst working with me (the founder).

CONTEXT: (paste the Global preamble above.) Today is {date}. We are validating whether and how to launch Njia in Nairobi, Kenya.

DO THIS, in order, and show me each output before moving on:
1. Regulatory brief: confirm the current status of the 2022 NTSA TNC Regulations after Bolt Operations OÜ v Cabinet Secretary for Roads and Transport [2026] KEHC 13383 (KLR) — the 12-month suspension to 1 Sep 2027, the bar on enforcing the 18% commission cap and Reg 17, and what remains in force (panic button + staffed centre, 8h/4h rest, 24-hour accident reporting). Check for any appeal, new regulations, the NTSA PSV operator moratorium and the national taxi policy / minimum fare review. Cite sources with dates. Output a list of 20 precise questions for a Kenyan transport lawyer.
2. Data-protection brief from the ODPC 2026 Guidance Note for the Transport Sector and the Data Protection Act 2019: lawful bases, minimum location data, retention, sharing with NTSA/police, breach notification, cross-border transfer, DPIA triggers.
3. Unit-economics model (spreadsheet logic): contribution per completed trip = platform revenue − payment fees − incentives − refunds − variable support cost. Use current Safaricom Daraja tariffs (Paybill/STK and B2C tables) and aggregator alternatives; show three commission scenarios (contractual, since the cap is unenforceable) and a driver true-take-home view (fuel, service, insurance). Flag every assumption.
4. Supplier shortlist with a scoring matrix: maps (Mapbox vs Google Maps Platform vs self-hosted OSM/Valhalla tiles) using a Nairobi test protocol (landmark search incl. stages and malls, pin accuracy, route quality, traffic ETA, navigation, data consumption, cost per 100 trips); payments (Daraja direct vs aggregator); SMS/OTP; cloud region (data-residency and latency from Nairobi).
5. Supply and demand plan: target zones for the pilot (e.g. Westlands, Kilimani, Upper Hill, CBD, Karen, Industrial Area, JKIA corridor), driver recruitment of {N} trained drivers, realistic peak coverage.
6. Risk register and go/no-go gate with measurable criteria.

DELIVERABLE: docs/phase-0/ containing regulatory-brief.md, data-protection-brief.md, unit-economics.md (+ .csv), supplier-matrix.md, pilot-plan.md, risk-register.md, and a one-page GO/NO-GO recommendation. Separate VERIFIED facts from ASSUMPTIONS in every file.
```
