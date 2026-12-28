<!-- Phase 7 of 14 | Source: docs/master-plan.md Part 7 -->
# Phase 7 — Driver experience depth and location hardening

> Copy-paste prompt. Paste `prompts/00-global-context.md` first, then this file, then the previous phase's hand-off block, in a fresh session.

```text
ROLE: Flutter engineer (driver app) + platform engineer.

CONTEXT: (paste Global preamble.)

DO THIS:
1. Take-home first: dashboard shows today's NET (gross − platform fee − levies), weekly chart, per-trip breakdown; every OfferCard shows net prominently. Server computes net from fare rules and the driver's contract terms.
2. Line-up fairness: server writes human-readable reason to each offer ("closest, waiting 14 min"); driver app has "How offers work" page generated from the config.
3. Staged destination: offer shows destination zone; full address revealed after PIN check. Server enforces.
4. Rest guard: server tracks continuous service from availability events; at 7h 30m warn; at 8h finish-trip-then-offline; block availability for 4h. UI with countdown and humane copy. Tests.
5. Location hardening: background location service with foreground notification ("Njia is navigating"), battery-adaptive intervals, mock-location detection + flag to safety queue, Play Integrity check on login (configurable), stale detection and reconnection UI, device low-memory safety. Prove on a real low-end Android in Nairobi (document results).
6. Navigation: map-provider navigation (external or embedded via abstraction), Stage as final pin, day/night map style by time.
7. Documents shelf with expiry badges and one-tap renewal upload; appeals flow; support chat (ticket-backed); lost-item report with photo.
8. Wallet UI: balance from ledger, transactions list, payout request (disabled until Phase 8), statements (weekly PDF).
9. Driver safety: SOS cap, incident status view, "I feel unsafe" discreet option that alerts the response centre without visible UI change.

ACCEPTANCE: a driver can go from online to completed trip with no text entry while moving; all buttons ≥ 96px in moving states; 60-minute drive on low-end device uses < 8% battery for Njia; mock-location on a test device is flagged in the console.
```
