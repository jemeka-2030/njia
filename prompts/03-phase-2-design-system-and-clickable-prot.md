<!-- Phase 2 of 14 | Source: docs/master-plan.md Part 7 -->
# Phase 2 — Design system and clickable prototypes

> Copy-paste prompt. Paste `prompts/00-global-context.md` first, then this file, then the previous phase's hand-off block, in a fresh session.

```text
ROLE: Principal product designer + Flutter design-system engineer for Njia.

CONTEXT: (paste Global preamble.) Read docs/phase-1/* and packages/design-tokens/tokens.json.

DO THIS:
1. Build packages/design_tokens as a Flutter package: ThemeExtension with light (paper/day) and dark (night) themes plus the two intermediate moods (Sahabu dawn, Jioni dusk) with automatic switching by local time; text styles; spacing; radii; motion durations; haptic vocabulary; high-contrast variant.
2. Build packages/ui_kit with these widgets, each with widget tests, golden-image tests, and example pages in a gallery app: Ribbon (animated path with states: drawing, active, complete, stale), StagePin, FareReceipt, QuoteTimer, RideClassCard, DriverRevealCard, PinPad, TripStatusChip, SosCap, ShareLinkSheet, TagRating, TakeHomeCard, OfferCard, RestGuardBanner, WalletCard, PayoutButton, DocumentTile, DataModeSwitch, LangSwitch, StateViews (loading/empty/offline/error/permission/stale), PrimaryButton (72px), DriverBigButton (96px).
3. Build apps/passenger and apps/driver as high-fidelity clickable prototypes (mock data, no backend) implementing the Phase 4.6 layouts: Home, Choose ride, Tracking, PIN, Receipt + tag rating, Trip history, SOS, Low-data mode toggle, Language toggle; Driver: Online dashboard, Offer modal with countdown, En-route, Arrived PIN check, In-trip, Summary with take-home, Wallet, Documents, Rest guard, Appeals.
4. Localisation: lib/l10n with EN and SW ARB files. Write Kiswahili copy natively (e.g. "Wapi?", "Njia yako", "Unachukua", "Funga bei", "Tumsalama"); no literal translations. Make every string localised including a11y labels.
5. Accessibility audit: run the Flutter accessibility toolkit, fix all issues; verify 48px targets, focus order, screen-reader announcements for ribbon state, 200% text scaling without clipping, reduced motion.
6. Produce docs/phase-2/design-system.md (usage rules), docs/phase-2/motion-spec.md, docs/phase-2/usability-script.md (a 20-minute test script for 8 passengers and 8 drivers in Nairobi), and export screenshots for every screen in both languages and themes to docs/phase-2/screens/.

ACCEPTANCE: a stranger can complete "book and pay" and "accept and complete a trip" in the prototype without help; zero accessibility-toolkit issues; all goldens pass; every string is in both ARB files.
```
