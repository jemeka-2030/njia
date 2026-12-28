<!-- Phase 6 of 14 | Source: docs/master-plan.md Part 7 -->
# Phase 6 — Passenger experience depth

> Copy-paste prompt. Paste `prompts/00-global-context.md` first, then this file, then the previous phase's hand-off block, in a fresh session.

```text
ROLE: Flutter engineer for Njia passenger app.

CONTEXT: (paste Global preamble.) Phase 5 slice works.

DO THIS:
1. Full Wayline booking: search with debounce and geocoding abstraction; saved places (Home/Work with custom names and Stage suggestion); Recent; spoken input (device speech-to-text); drag-to-correct pins with snapped address and Stage suggestion within 150 m; multiple waypoints (max 2) priced before confirmation with explicit rules.
2. Stages: browse nearby Stages on the map with photo, hours, accessibility badges; choose one as pickup; driver receives Stage name + directions pin. Offline cache of Stages within 20 km.
3. Receipt-before-the-ride across all classes; QuoteTimer; class cards with ETA and price; payment method sheet (M-Pesa default, cash; card hidden).
4. Book-for-someone: pick a contact, name, phone; passenger gets SMS/WhatsApp link with driver card and live trip; payer sees trip; rider without app can call driver via masked number (stub for now).
5. Trip states UX: no-driver state with "Try wider / Retry / Notify me when available" (push when supply returns); cancellation flow with honest fee rules shown before cancelling; reassignment notice.
6. Tracking polish: ribbon animation, share sheet (contacts, expiry note), masked-call placeholder, Guardian check-in (UI only), SOS cap with hold-3s confirm, offline SMS fallback via platform intent when data unavailable; trip-share read-only page updates.
7. Completion: receipt screen (itemised, favour lock explanation of any change), tag-based rating (two-way), tip later, lost-item flow, "Report a problem" categories.
8. Low-data mode: text-first screens, cached tiles, no animations, banner showing what is limited; measure and report MB per session.
9. Accessibility + l10n audit for all new screens; analytics events per KPI doc.

ACCEPTANCE: booking in ≤5 taps; low-data session under 3 MB on a 10-minute trip; all strings EN/SW; a11y toolkit clean; history and receipts retrievable offline.
```
