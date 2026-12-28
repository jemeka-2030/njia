# NJIA — Transport Platform: Research, Original Design Blueprint and Phase-by-Phase Production Master Prompts

> **Working name:** *Njia* (Kiswahili: "the way / the road"). A placeholder — clear the trademark with KIPI before use.
> **Principle of this document:** nothing here clones an existing app. Features, layout, visual language and architecture are our own, derived from Nairobi realities (network gaps, cash + M-Pesa, matatu-stage pickup culture, driver economics, family/guardian booking) rather than from a competitor's screens.
> **Date:** 28 December 2026. Legal and pricing facts must be re-verified immediately before licensing.

---

## 0. How to use this document

| Part | Purpose | Who uses it |
|---|---|---|
| Part 1 — Research | What is confirmed, what changed, what it means | Founder, lawyer, PM |
| Part 2 — Product concept | Our identity, promise, tenets | Everyone |
| Part 3 — Features | Signature features, tiered | PM, design |
| Part 4 — Design blueprint | "Wayline" design system + layouts | Design, engineering |
| Part 5 — Technical blueprint | Architecture and the hard parts | Engineering |
| Part 6 — Kenya compliance matrix | Build-vs-law mapping | PM, lawyer |
| Part 7 — **Master prompts** | Copy-paste prompts, one per phase | You + AI coding agent |
| Part 8 — Operating rules | How to run AI-driven production well | You |
| Part 9 — Open risks | What is unverified | You |

**Rule for the prompts:** never paste the whole document into a coding agent. Run one phase prompt at a time, in a fresh session, in the stated order. Each prompt is self-contained.

---

## PART 1 — RESEARCH FINDINGS (deeper)

### 1.1 Regulatory position (verified, 28 Dec 2026)

* On **1 September 2026** the High Court (*Bolt Operations OÜ v Cabinet Secretary for Roads and Transport & 3 Others*, [2026] KEHC 13383 (KLR)) declared the **2022 TNC Regulations unconstitutional and procedurally defective** (inadequate public participation, no Regulatory Impact Statement, premature enforcement under the Statutory Instruments Act) but **suspended the declaration of invalidity for 12 calendar months, to 1 September 2027**. If government has not fixed the defects by then, the Regulations "cease to be enforceable."
* **Barred from enforcement during the transition:** the 18% commission cap (Regs 9(1)(g), 9(3), held ultra vires and an arbitrary deprivation of property) and Reg 17 (three-year trip-data storage / surrender). The executive summary also notes booking-fee restrictions.
* **Still in force during the transition:** panic buttons connected to a response centre "manned at all times"; 24-hour reporting of fatal/serious-injury accidents to NTSA (Reg 11); driver rest rules — at least four consecutive hours logged out after eight hours continuous service in any 24-hour period (Regs 14, 21); and lawful, proportionate data requests from NTSA, police and courts.
* National licensing for multi-county platforms was upheld (devolution challenge failed).
* **Implications:** (a) commission model must be contractual and transparent, not assumed to be capped or uncapped; (b) retention must be justified on its own merits, not blanket three years — but keep a configurable retention policy because the law may return in 2027; (c) build panic button, staffed response, rest enforcement and accident reporting as launch requirements regardless; (d) a developing national taxi-policy / minimum-fare review exists (COFEK is litigating a proposed minimum fare) — the fare engine must be centrally configurable.
* **Sources:** [Judgment, Kenya Law](https://new.kenyalaw.org/akn/ke/judgment/kehc/2026/13383/eng@2026-09-01) · [Full text, Sheriahub](https://sheriahub.com/cases/ke/caselaw/o-v-cabinet-secretary-for-roads-and-transport-3-others-2026-kehc-13383-klr) · [CM Advocates analysis](https://cmadvocates.com/blog/kenyas-ride-hailing-and-digital-mobility-sector) · [ALN insight](https://aln.africa/insight/high-court-decision-provides-clarity-on-kenyas-ride-hailing-regulatory-framework) (page was down when fetched) · [COFEK minimum-fare case](https://cofek.africa/news/why-cofek-is-fighting-the-government-s-proposed-minimum-fare-for-taxi-hailing-apps)
* **Data protection:** the ODPC issued a **Guidance Note for the Transport Sector in 2026** (a draft was released 16 April 2026; a July 2026 version is published). I could not retrieve the PDF text, so its specifics are **unverified** — read it directly before Phase 0 sign-off. The Data Protection Act 2019 applies in any case. Sources: [ODPC guidance PDF](https://www.odpc.go.ke/wp-content/uploads/2026/07/ODPC-%E2%80%93-Guidance-Note-for-THE-TRANSPORT-SECTOR.pdf) · [People Daily on the draft](https://peopledaily.digital/news/state-tightens-data-privacy-rules-for-public-transport-and-ride-hailing-platforms)

### 1.2 Payments (partially verified)

* Safaricom **Daraja 3.0** is the direct integration route (STK Push collection, B2C payouts); aggregators (e.g. IntaSend) are an alternative. Source: [Daraja APIs](https://developer.safaricom.co.ke/apis), [2026 Daraja overview](https://www.bunisystems.com/payment-solutions), [B2C payout patterns](https://www.palpluss.com/blog/integrate-mpesa-b2c-automatic-payouts)
* From Safaricom's tariff page: **Buy Goods (Till) merchant charge 0.55%** for KES 501–36,363, flat KES 200 above; zero below KES 501. Account limits: KES 500,000 max balance/daily, KES 250,000 per transaction. **Paybill (STK Push) and B2C tariff tables are on separate pages I did not retrieve** — pull them before modelling unit economics. Source: [M-PESA charges](https://www.safaricom.co.ke/personal/m-pesa/mpesa-charges)
* Design rule that survives any tariff: a **payment is never "paid" until a verified callback or status query says so**, and every money mutation is an idempotent, immutable double-entry posting.

### 1.3 Market and UX signals

* Nairobi is saturated on "get me a car." Competitors compete on price, surge and incentives; persistent public grievances are **fare opacity, driver take-home, and support**. (Background: [Apps like Uber 2026](https://www.linkedin.com/pulse/apps-like-uber-best-ride-hailing-apps-2026-brocoders-kkpwf), [TGM Ride-Hailing 2026](https://tgmresearch.com/ride-hailing-insights-2026.html))
* Sector-wide feature trends for 2026: AI trip monitoring, PIN verification, audio recording, trip sharing (see [Ride-hailing safety 2026](https://rideshare.blog/best-rideshare-safety-features-in-2026-for-riders-and-drivers-what-riders-should-actually-use) and [What passengers expect in 2026](https://medium.com/@appicial/the-future-of-ride-hailing-apps-what-passengers-expect-in-2026-9d343ec72396)). Audio/video recording carries heavy privacy risk under Kenyan law — we default to **not recording**; we invest in **human response + live trip context** instead.
* What global benchmarking misses and we will build for: intermittent connectivity, shared/feature phones in the family, "book for my mother upcountry", cash economy, landmark/stage-based directions, and daytime heat/night driving glare.

---

## PART 2 — PRODUCT CONCEPT (our own)

### 2.1 What Njia is

An urban transport platform for Nairobi first, with five surfaces:

1. **Passenger app** (Android first, then iOS)
2. **Driver app**
3. **Operations console** (web)
4. **Business & fleet portal** (web)
5. **Platform core** (the intelligence)

### 2.2 Promise

> **"Know the way. Know the price. Know who's driving."**

Three words of the promise become three product pillars: **Wayfinding** (pickup points humans actually understand), **Price honesty** (the receipt before the ride), **Mutual trust** (driver and passenger each see enough to feel safe, never more than needed).

### 2.3 Design tenets (binding on every screen)

1. **One ribbon.** Every trip is drawn as a single continuous line from door to door. The line is the interface — it grows, bends and completes as the trip progresses. No dashboards full of cards for a single journey.
2. **The price is a receipt, not a number.** Every fare is itemised before confirmation, with a visible quote-expiry timer.
3. **Glance, don't read.** Drivers get three things on screen at most while moving.
4. **Works when the network doesn't.** Offline states are first-class, designed, not error pages.
5. **Privacy is reciprocal.** Passenger and driver each see the minimum. Destinations are revealed to drivers in stages.
6. **Kiswahili is a first language, not a translation.** Microcopy is written natively in both languages.
7. **Colour never carries meaning alone.** Icon + label + colour, every time (WCAG 2.2 AA).
8. **Safety has a human at the end.** No safety button ships without a staffed response runbook.
9. **The driver's take-home is the hero metric.** Gross fare is secondary everywhere in the driver app.
10. **Calm software.** One primary action per screen, no dark patterns, no fake timers, no fake driver counts.

### 2.4 What we deliberately do not do

No surge multipliers without a published formula and a visible cap. No audio/video recording at launch. No gamified driver streaks that encourage fatigue. No "preference" filters that enable discrimination. No boda-boda or pooled rides until separately licensed.

---

## PART 3 — FEATURES (tiered, with signature ideas)

**Tier L** = launch · **Tier S** = signature (our identity, launch) · **Tier 2** = fast-follow · **Tier 3** = expansion

### 3.1 Passenger app

| Feature | Tier | Description (original angle) |
|---|---|---|
| **Wayline booking** | S | Map-first: tap pickup, type or speak destination, the ribbon appears, fares are laid on it. Five taps max. |
| **Named pickup points ("Stages")** | S | Community-verified named meet points — "Quickmart East Gate", "Stage B, Moi Avenue" — with a photo, a what3words-style code and an accessibility flag (wheelchair, sheltered, lit at night). Reduces "where are you?" calls. |
| **Receipt before the ride** | S | Itemised quote (base, distance, time, tolls, levies, discount) with a quote-expiry ring and "fare lock" promise: quoted = paid unless route/waiting rules change it, and any change is explained line by line after the trip. |
| **Zone fares** | 2 | Flat, published prices between Nairobi zones, usable offline and for low-data mode. |
| **Ride classes** | L | **Tatu** (standard, up to 3 pax), **Jamaa** (XL, up to 6), **Bora** (premium). Names are ours. |
| **Book for someone** | S | Guardian booking: book a ride for a parent, child or guest; they receive an SMS/WhatsApp link with driver details, no app needed; payer sees live trip. |
| **WhatsApp booking channel** | S | Book and track the five most common trips via a WhatsApp business thread for low-data users. Same backend, same ribbon as a text journey. |
| **Trip share without the app** | S | A live link that opens in a browser; shows driver, vehicle, progress and ETA; expires at trip end. |
| **Guardian check-in** | 2 | Optional timed check-in; silence escalates to trusted contact then to the response centre. |
| **Discreet SOS** | L | Hold the ribbon's end-cap for 3 s or triple-press power; works with SMS fallback sending last known location to a short code when data is unavailable. |
| **Driver reveal card** | L | Photo, first name, vehicle, plate, rating badge, "verified driver" and "insurance valid" marks; pickup PIN (4-digit) as the mutual check. |
| **Tag-based rating** | S | No stars. Two-way, private-first tags: "Punctual", "Smooth drive", "Clear directions", plus optional note. Aggregated into badges, not a public score. |
| **Lost item flow** | L | Photo of item, driver notified anonymously, return fee published. |
| **Low-data mode** | S | Text-first screens, cached vector tiles, no animations; < 3 MB per typical session. |
| **Elder mode / Voice booking** | 2 | Oversized type, single-column, voice in Kiswahili/English. |
| **Split fare** | 3 | M-Pesa requests between passengers. |
| **Rewards ("Njia Maili")** | 3 | Airtime/data bundles and matatu-style loyalty with local brands. |

### 3.2 Driver app

| Feature | Tier | Description |
|---|---|---|
| **Take-home first** | S | Home number is *net* after platform fee and levies. One tap shows the exact arithmetic. |
| **Fair queue ("Line-up")** | S | Published ranking logic: waiting time, proximity, acceptance, completed-trip quality. Each offer says why you got it. No hidden black-box penalties. |
| **Cost logbook** | 2 | Fuel, service, insurance entries; weekly "true take-home" after operating costs, linked to a per-km estimate. |
| **Trip card** | L | Pickup distance, road ETA, gross, **net**, the ribbon of the pickup leg, and passenger's Stage name. Accept / decline with 12-second window, large thumb targets, voice prompt. |
| **Staged destination** | S | Destination shown as zone at accept; full address after pickup. Reduces cherry-picking while protecting driver choice on long trips. |
| **Rest guard** | L | 8 h service → 4 h offline, surfaced with a countdown and a humane "finish this trip, then rest" flow. |
| **Earnings wallet** | L | Ledger-backed balance, payout to M-Pesa, statements, weekly summary. |
| **Incentives with rules on the page** | 2 | Eligibility visible before the quest, not in T&Cs. |
| **Document shelf** | L | Licence, PSV badge, insurance, inspection with expiry reminders and one-tap renewal photo. |
| **Network-loss recovery** | S | Local-first trip state, queued location points, seamless resume. |
| **Appeals** | L | Every deactivation/penalty has a reason code and an appeal path. |
| **Navigation** | L | Provider-abstracted turn-by-turn with Stage as final pin; day/night auto. |

### 3.3 Operations console

| Module | Tier | Capabilities |
|---|---|---|
| **Live wall** | L | Map + trip feed + alerts. Three zones, nothing else above the fold. |
| **Incident room** | L | SOS queue with trip context, call-back buttons, escalation ladder, 24-hour NTSA accident report template. |
| **Driver desk** | L | Applications, checks, approvals, suspensions with reasons, appeals. |
| **Vehicle desk** | L | Registration, ownership, insurance/inspection expiry, block from dispatch. |
| **Fare studio** | L | Versioned fare rules, zone editor, simulation on historical trips, scheduled activation, rollback. |
| **Money desk** | L | Transactions, cash reconciliation, refunds, payout approvals, ledger search. |
| **Support desk** | L | Tickets, lost property, SLA clocks. |
| **Audit trail** | L | Every privileged action is an immutable record. |
| **Insights** | 2 | Supply/demand heatmap, match rate, time-to-match, contribution per trip, response-time metrics. |
| **Stages manager** | S | Approve community-proposed pickup points; edit photo, hours, accessibility. |

### 3.4 Business & fleet portal

| Feature | Tier | Description |
|---|---|---|
| **Travel wallet** | 2 | Prepaid or post-paid organisational wallet with departmental budgets. |
| **Book-for-team** | 2 | Admin books for staff/guests; employee self-books within limits. |
| **Approvals** | 2 | Rule-based; escalation by budget. |
| **eTIMS-ready invoices** | 2 | Structured receipts intended for KRA eTIMS integration (verify requirement in Phase 0). |
| **Fleet desk** | 3 | Attach partner drivers/vehicles to an organisation, utilisation and cost per km. |
| **Hotel / clinic concierge** | 3 | Branded booking widget for partners. |

---

## PART 4 — DESIGN BLUEPRINT: the "Wayline" design system

### 4.1 Concept

The product looks and feels like **a lit path at dusk**: a deep, calm surface; a warm paper sheet for content; one luminous ribbon that is always *your* journey. Mood shifts with real time of day so the app feels like the city it serves — **Sahabu (dawn), Mchana (day), Jioni (dusk), Usiku (night)**. Everything is secondary to the ribbon.

### 4.2 Colour tokens (semantic; contrast ≥ 4.5:1 for text, ≥ 3:1 for UI)

| Token | Value | Use |
|---|---|---|
| `surface.night` | `#0C1620` | Night base (apps, console) |
| `surface.dusk` | `#16263A` | Dusk / elevated night layer |
| `surface.paper` | `#F5F0E6` | Day sheet, warm off-white |
| `surface.sheet` | `#FFFFFF` | Pure sheet cards on day |
| `ink` | `#122029` | Text on paper |
| `snow` | `#F2F5F7` | Text on night |
| `slate` | `#5B6873` | Secondary text |
| `mist` | `#E4E0D6` | Dividers on paper |
| **`ribbon`** | `#1DB99A` | **The journey line** — the only saturated line allowed across the whole product |
| `ribbon.glow` | `#7CF0D2` | Night highlight for the ribbon |
| `flame` | `#F2A23A` | Attention, quote timer, incentive — never for buttons |
| `coral` | `#E5484D` | Emergency only, with icon + label |
| `sky` | `#3C8DE8` | Informational, links |
| `success` `warning` `danger` | mapped to ribbon / flame / coral | status always paired with icon + text |

Driver net earnings use `ribbon.glow` on night; passenger price uses `ink` on paper. Competitors' palettes (black/white, green, yellow, pink) are deliberately avoided as primaries.

### 4.3 Typography

* **Display:** *Bricolage Grotesque* (headings, prices, wayfinding) — expressive, warm, excellent numerals.
* **Body:** *Plus Jakarta Sans* — clean, multilingual, compact.
* **Fallback:** system.
* Scale (px): 12 / 14 / 16 / 20 / 24 / 32 / 44 / 56. Prices and ETAs use tabular figures at ≥ 32 px. Driver app minimum body 18 px.
* Line lengths ≤ 36 characters on mobile sheets.

### 4.4 Shape, depth, motion, haptics

* 12-pt spacing grid (4-pt half-steps). Corner radii: 28 for sheets, 20 for cards, 999 for pills, 0 for full-bleed map.
* **Layered depth, not shadows:** map (L0) → sheet (L1) → overlay (L2) → modal (L3). Sheets float with a soft 1-px edge and a 12% scrim; no drop shadows on the driver app while moving.
* Motion: one signature — the ribbon *draws* itself (600 ms, ease-out) and *completes* (turns from teal to a check) at arrival/end. All other transitions ≤ 250 ms. Full `prefers-reduced-motion`.
* Haptics: distinct, learned vocabulary — `tap` (booking confirmed), `double` (driver arrived), `long` (SOS armed). Optional.

### 4.5 Core components (design-system inventory)

`Ribbon`, `StagePin` (named pickup), `FareReceipt` (itemised quote), `QuoteTimer` (ring), `RideClassCard`, `DriverRevealCard`, `PinPad`, `TripStatusChip`, `SosCap` (ribbon end-cap), `ShareLinkSheet`, `TagRating`, `TakeHomeCard`, `OfferCard` (driver), `RestGuardBanner`, `WalletCard`, `PayoutButton`, `DocumentTile`, `IncidentCard` (console), `LedgerRow`, `AuditEntry`, `DataModeSwitch`, `LangSwitch` (EN/SW).

### 4.6 Layouts (text specifications)

**Passenger — Home (day)**
```
┌──────────────────────────────┐   L0 map (cached, muted warm tones, Stages as small ribbons)
│  Njia        ● Usiku   EN|SW │   ← top bar, 56px, translucent
│                              │
│        ┌─ Stage nearby ─┐    │
│        │ Quickmart East │    │   ← StagePin card with photo chip
│        └────────────────┘    │
│                              │
│  ╰──────── L1 sheet ───────╮ │
│  Where to?            🎤    │ │   ← 56px field; tap = type, mic = speak
│  ─────────────────────────── │ │
│  ⌂ Home      ⋉ Work      ⋯    │ │   ← saved rows with ribbon icons
│  ─────────────────────────── │ │
│  Recent  • Sarit Centre  …    │ │
│  ●●●● Low data      Book for someone │
└──────────────────────────────┘
```
**Passenger — Choose ride (sheet over ribbon)**
```
  ┌ ribbon drawn pickup→destination, fare chips sit on the line ┐
  ┌── L1 sheet ────────────────────────┐
  │ KSh 650 – KSh 900   Quote locks in ◔ 0:58 │
  │ ┌ Tatu   3 seats · 5 min ── KSh 650 ┐ │
  │ │ ▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓  base 520      │ │  ← selected = ribbon-coloured edge
  │ │ distance 180 · time 40 · levy 10   │ │
  │ └────────────────────────────────────┘ │
  │ ┌ Jamaa  6 seats · 8 min ── KSh 980 ┐  │
  │ ┌ Bora   3 seats · 6 min ── KSh 1,150┐  │
  │ Payment: M-Pesa ••4422  ▾             │
  │ [        Confirm ride — KSh 650     ] │
  └───────────────────────────────────────┘
```
**Passenger — Tracking:** full map, ribbon animating, driver card pinned bottom (photo, name, plate, "Arriving 4 min"), a *thin* action row: Share · Message via masked call · SOS cap on the ribbon end. On arrival the ribbon's head becomes a PIN pad: "Tell your driver: 4 7 2 9".

**Driver — Online (night):**
```
┌──────────────────────────────┐
│ ● Online      Take-home  ▸   │  L0: dark map, high-contrast roads, Stages glowing
│      KSh 2,340               │  ← 44px net number; "Gross 2,600 · fees 260" beneath in 14px
│                              │
│        (map)                 │
│  ┌ Rest: 6h 20m left ─────┐  │
│  └─────────────────────────┘  │
│  [      Go offline       ]    │  ← 72px tall
└──────────────────────────────┘
```
**Driver — Offer (modal over dimmed map; auto-read aloud):**
```
│ ┌────────────────────────────┐ │
│ │ New trip · Westlands       │ │
│ │ Pickup 1.8 km · 6 min      │ │
│ │ ┌────╲                      │ │  ← mini ribbon to pickup
│ │ │ Stage: Quickmart East Gate│ │
│ │ Destination zone: Karen     │ │
│ │ You take home   KSh 765    │ │  ← 44px
│ │ Gross 850 · fee 85          │ │
│ │ ◔ 12 s                     │ │
│ │ [ Accept ]   [ Decline ]   │ │  ← each ≥ 96px tall
│ └────────────────────────────┘ │
```
**Console — Live wall:** three columns: map (60%), feed (25%), alerts (15%); night surface; no cards above the fold; one search, one filter row; keyboard-first.

**Business portal:** paper surface (daylight, office context), tables, wizard-style booking, wallet balance as a single large number with a sparkline.

### 4.7 States, copy and accessibility

* Every screen ships: loading (skeleton in ribbon shape), empty (explain + one action), offline (what is cached, what will sync), error (what happened + retry), permission-denied (why + how), stale ("last updated 12 s ago" — never fake live).
* Microcopy written natively in **Kiswahili and English**; no literal translations. Examples: "Wapi? / Where to?", "Njia yako / Your way", "Unachukua / You take home", "Funga bei / Lock the price", "Tumsalama / Get home safe".
* WCAG 2.2 AA: 48 px targets, focus order, screen-reader labels for the ribbon (state announced), reduced motion, high-contrast theme derived from tokens, text scaling to 200% without clipping.

---

## PART 5 — TECHNICAL BLUEPRINT

### 5.1 Shape of the system

**Modular monolith first, extraction later.** One NestJS (TypeScript) application with hard module boundaries (dispatch, trips, pricing, payments, ledger, identity, safety, notifications, analytics). Modules communicate via an **in-process event bus with a transactional outbox** — never by importing each other's repositories. This gives microservice discipline at monolith cost.

| Concern | Choice | Why |
|---|---|---|
| Passenger/Driver apps | Flutter | one codebase, strong Android (dominant in Kenya) |
| Console & portal | Next.js (TypeScript), server-driven tables | fast internal UIs |
| API | REST + OpenAPI 3.1 for CRUD; WebSocket (Socket.IO) for trip/location events | |
| Auth | phone OTP (SMS/aggregator), refresh rotation, device binding, RBAC + org scope | |
| DB | PostgreSQL 16 + PostGIS; H3 or S2 cell indexing for dispatch queries | authoritative |
| Cache/geo | Redis: driver presence, offer TTLs, Lua-scripted atomic claim, georadius pre-filter | ephemeral only |
| Workflows | outbox → idempotent workers (pg-boss or BullMQ); scheduled jobs | retries |
| Maps | **Map abstraction layer**: routing, geocoding, tiles, navigation interfaces; first providers chosen in Phase 0 test (candidates: Mapbox, Google, valhalla/OSM self-host) | swap without rewrite |
| Payments | **Provider adapter**: Daraja M-Pesa (STK, B2C, status query), cash, card later; signed webhook verification | |
| Push | FCM + APNs; fallback SMS for critical trip events | |
| Storage | S3-compatible, encrypted, signed URLs for ID documents | |
| Observability | OpenTelemetry, structured logs, trip-trace id propagated app→API→worker | |

### 5.2 Dispatch ("Line-up") — the heart

1. Passenger confirms; `trip` created `REQUESTED` → `SEARCHING`.
2. **Pre-filter:** H3 ring search (ring 1 → 2 → 3, max radius by class) in PostGIS/Redis; exclude offline, busy, unverified, expired documents, stale GPS (> 60 s), rest-locked, ineligible class.
3. **ETA:** distance-bucket candidates; request road ETAs only for the top N (cost control), cache route matrix in Redis with 5-min TTL keyed by cell pair.
4. **Rank score** (published in simplified form to drivers):
   `score = w1·(1/pickup_ETA) + w2·idle_time_norm + w3·fairness_credit − w4·recent_decline_rate + w5·quality_tag`
5. **Offer:** one driver at a time (serial offer chain, 12 s TTL) by default; batch-of-2 only in low-supply zones (configurable). Offer stored in Redis with Lua `CLAIM` checking `driver.state == available`.
6. **Atomic assignment:** on accept, `UPDATE drivers SET state='on_trip', trip_id=? WHERE id=? AND state='available'` in Postgres inside the same transaction that writes the trip event; if 0 rows, the offer was lost → driver app shows "Someone closer took it". Postgres is the truth; Redis is a cache.
7. Decline/timeout → next candidate; list exhausted → `NO_DRIVER` state with honest reason and one-tap "Try wider / Try later / Notify me".
8. Every offer/decision is logged (`dispatch_decisions`) for fairness audits.

### 5.3 Trip state machine (server-owned)

`REQUESTED → SEARCHING → OFFERED → DRIVER_ASSIGNED → DRIVER_EN_ROUTE → DRIVER_ARRIVED → IN_PROGRESS → COMPLETED`
Side states: `NO_DRIVER`, `CANCELLED_BY_PASSENGER`, `CANCELLED_BY_DRIVER`. Reassignment is the transition back to `SEARCHING` (event `trip.reassigned`), not a status. `PAYMENT_PENDING` and `INCIDENT_OPEN` are flags, not trip states.
Rules: all transitions validated against a transition table; illegal transitions are 409s; app UI derives purely from server state; **trip state and payment state are separate objects**.

### 5.4 Location pipeline

* Frequencies: online-idle 15 s; en-route/arrived 5 s; in-trip 4 s adaptive (battery, speed); batched sends every 10 s with timestamped points; client-side queue of up to 2 min while offline.
* Server: validate against last point (teleport detection), store latest in Redis + `locations` table in columnar batches, compute *freshness*. Passenger subscribes via room-per-trip WebSocket; if freshness > 20 s, UI shows "last seen Xs ago".
* Anti-spoof: mock-location flag on Android, speed sanity, device attestation (Play Integrity) optional at Phase 7.
* Privacy: background location only while online or on trip; hard stop on offline; coarse mode for passenger app until booking.

### 5.5 Money

* Immutable **double-entry ledger**: accounts (platform, driver, passenger-wallet, payment-provider, cash-in-transit), journal entries with `idempotency_key`. No UPDATE on postings; corrections are reversing entries.
* Payment intent → provider → callback (signature verified, replay-protected by provider transaction id) → ledger posting → trip receipt generated (sequential number, itemised).
* Cash: driver records collection; reconciled at payout (net settlement). Refunds are new intents referencing the original.
* Payout: driver requests → risk check → B2C → callback → ledger. Daily reconciliation job vs provider statement.

### 5.6 Safety service

SOS → `incident` created with trip snapshot (users, vehicle, last-known location, timestamp) → console queue with SLA (first response target 60 s) → escalation ladder → resolution notes → audit. Accident report export in NTSA format within 24 h. Trip-share links are tokenised and expire.

### 5.7 Core data entities (sketch)

`users, phones, devices, sessions, drivers, vehicles, documents, vehicle_drivers, zones, stages, fare_rules(versioned), fare_quotes, trips, trip_events, offers, dispatch_decisions, locations(batch), payment_intents, payment_events, ledger_accounts, journal_entries, payouts, receipts, incidents, tickets, ratings(tags), organisations, memberships, budgets, audit_log, config_flags, retention_policies`.

### 5.8 Environments & delivery

`local` (docker compose) → `dev` (shared) → `staging` (prod-like, payment sandbox) → `prod`. Trunk-based, feature flags per module, migrations forward-only with expand/contract, seeded fixtures (Nairobi zones, 50 drivers, 200 trips), visual-regression screenshots on every PR.

---

## PART 6 — KENYA COMPLIANCE MATRIX (post-judgment)

| Obligation | Status 28 Dec 2026 | What we build |
|---|---|---|
| TNC licence (NTSA) | In force during transition; verify process + relation to PSV moratorium | Phase 0 legal memo; app shows licence number |
| Company & tax (KRA, eTIMS) | Applies | Receipts structured for eTIMS; VAT/levy lines in fares |
| Data controller registration (ODPC) | Applies (DPA 2019) | Phase 0; RoPA, privacy notice EN/SW, consent flows |
| 18% commission cap | **Barred until 1 Sep 2027** | Contractual, configurable commission, shown to driver |
| Reg 17 three-year retention | **Barred** | Justified, role-based retention schedule; configurable if law changes |
| Insurance & roadworthiness | In force | Document checks block dispatch on expiry |
| Licence + PSV badge | In force | Verification before activation |
| Panic buttons + staffed centre | In force | SOS both apps; Incident room; runbook; SLA |
| 8 h on / 4 h off | In force | Rest guard enforced server-side |
| Serious accident → NTSA in 24 h | In force | Incident export + timer |
| Receipts / fare transparency | In force | Receipt-before-the-ride |
| Bikes / pooling excluded | Confirm | Not in scope at launch |
| Min-fare / taxi-policy review | Developing | Fare studio remote-config |

---

## PART 7 — MASTER PROMPTS

### 7.0 Global preamble (paste at the top of every phase prompt)

```
GLOBAL CONTEXT (Njia transport platform — reuse in every phase)

PRODUCT: "Njia" — a Nairobi-first ride-hailing platform with five surfaces: passenger app (Flutter), driver app (Flutter), operations console (Next.js), business portal (Next.js), platform core (NestJS modular monolith).
PROMISE: Know the way. Know the price. Know who's driving.
DESIGN SYSTEM "Wayline": surfaces surface.night #0C1620, surface.dusk #16263A, surface.paper #F5F0E6, surface.sheet #FFFFFF; text ink #122029 / snow #F2F5F7; secondary slate #5B6873; divider mist #E4E0D6; ribbon #1DB99A (the ONLY journey line), ribbon.glow #7CF0D2; flame #F2A23A (attention only); coral #E5484D (emergency only, always with icon + label); sky #3C8DE8 (info). Typography: Bricolage Grotesque display, Plus Jakarta Sans body, system fallback. 12-pt grid; radii 28 sheets / 20 cards / 999 pills; depth by layers (map L0, sheet L1, overlay L2, modal L3), not shadows. Motion: ribbon draws in 600ms, everything else ≤250ms, honour prefers-reduced-motion. Every screen ships loading / empty / offline / error / permission / stale states. Languages: English and Kiswahili written natively (microcopy is not literal translation). WCAG 2.2 AA; 48px targets; colour never carries meaning alone.
STACK: Flutter (Android-first then iOS); NestJS + TypeScript; PostgreSQL 16 + PostGIS (+H3 cells for dispatch); Redis for presence/offers only (Postgres is the source of truth); Socket.IO; transactional outbox + idempotent workers; map-provider abstraction layer; payment-provider adapter (Daraja M-Pesa STK Push, B2C, status query; cash; card later); FCM/APNs with SMS fallback; S3-compatible encrypted document storage; OpenTelemetry.
TRIP STATE MACHINE (server-owned): REQUESTED → SEARCHING → OFFERED → DRIVER_ASSIGNED → DRIVER_EN_ROUTE → DRIVER_ARRIVED → IN_PROGRESS → COMPLETED; side states NO_DRIVER, CANCELLED_BY_PASSENGER, CANCELLED_BY_DRIVER; reassignment is the transition back to SEARCHING (event trip.reassigned); flags PAYMENT_PENDING, INCIDENT_OPEN. Payment state is a separate object.
IRONCLAD RULES:
- Never invent API fields; if a contract is missing, stop and ask for it or propose one and wait.
- Never mark a payment successful without a verified callback or status query. Every money change is an immutable double-entry journal entry with an idempotency key. No admin edits a posting.
- A driver cannot be assigned to two trips. Use atomic conditional UPDATE in Postgres.
- Unverified drivers, expired documents, or rest-locked drivers never receive offers.
- No audio/video recording features. Privacy by default: minimum data, staged destination reveal.
- No cloning of any competitor's screens, names, colours or layouts. Follow the Wayline system.
- Deliver in vertical slices that run end-to-end; write tests for business rules; update OpenAPI and the docs/ folder as you go; do not start the next phase.
- At the end: provide a summary with files changed, how to run it, what was tested, what is NOT done, and a hand-off block (architecture facts a fresh session must know).
WORKING RULES: work in /repo (monorepo: apps/passenger, apps/driver, apps/console, apps/portal, services/core, packages/contracts, packages/design-tokens, infra/, docs/, prompts/). Commit at slice boundaries with conventional commits. Keep secrets in .env.example only.
```

### 7.1 Phase 0 — Business, legal and supplier validation (non-coding)

```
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

### 7.2 Phase 1 — Product specification and contracts

```
ROLE: Senior product manager + software architect for Njia.

CONTEXT: (paste Global preamble.) Read docs/phase-0/* first. Do not proceed if the GO gate is not met.

DO THIS:
1. Write docs/phase-1/PRD.md for passenger, driver, console and portal with the Tier-L and Tier-S features only (Wayline booking, Stages, receipt-before-the-ride, book-for-someone, WhatsApp channel spec only, tag rating, SOS, low-data mode; driver take-home, Line-up fairness, staged destination, rest guard, wallet, documents, appeals; console Live wall, Incident room, driver/vehicle desks, Fare studio, Money desk, Support desk, audit). Each feature: user story, acceptance criteria (Given/When/Then), edge cases, offline behaviour, analytics events, and its Kiswahili microcopy.
2. Write docs/phase-1/domain-model.md: entities, relationships, invariants (e.g. one active trip per driver; documents must be valid at offer time; ledger must balance). Produce an ER diagram (Mermaid).
3. Write docs/phase-1/trip-state-machine.md with the full transition table, allowed actors per transition, idempotency rules, timeout rules and reassignment flow.
4. Write docs/phase-1/dispatch-spec.md: eligibility filter, candidate search (H3 rings), ETA cost-control, ranking formula with configurable weights, offer TTL, atomic claim, no-driver states, audit logging.
5. Write docs/phase-1/pricing-spec.md: versioned fare rules (base, per-km, per-minute, zone flat, levies, tolls, waiting, discounts), quote expiry, fare-lock promise, adjustment explanation, remote activation and rollback.
6. Write packages/contracts/openapi/ as OpenAPI 3.1 skeletons for: auth, users, drivers, vehicles, documents, zones, stages, trips, dispatch (internal), locations, payments, payouts, receipts, incidents, tickets, ratings, admin. Write async-event catalog (docs/phase-1/events.md) with one JSON Schema per event in packages/contracts/events/.
7. Write docs/phase-1/design-tokens.md → packages/design-tokens/tokens.json (colour, type, spacing, radii, motion, haptics) and docs/phase-1/accessibility.md.
8. Write docs/phase-1/kpis.md: supply, demand, dispatch (match rate, time-to-match, pickup ETA, unserved), driver net earnings, retention, contribution per trip, safety response time, engineering SLOs.

ACCEPTANCE: every Tier-L/S feature has testable acceptance criteria; every entity invariant maps to a test; every API has request/response schemas and error codes; every event has a schema; a fresh engineer could build any slice from these docs alone.
```

### 7.3 Phase 2 — Design system and clickable prototypes

```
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

### 7.4 Phase 3 — Engineering foundation

```
ROLE: Staff platform engineer for Njia.

CONTEXT: (paste Global preamble.) Work in /repo.

DO THIS:
1. Monorepo: pnpm workspaces + Turborepo for web/packages; Melos or path packages for Flutter; directories per the working rules. Add Makefile targets: dev, test, lint, migrate, seed.
2. services/core: NestJS app skeleton with ConfigModule (zod-validated env), global filters, request logging with trace ids, health/readiness, swagger from OpenAPI 3.1 (contract-first: code must match packages/contracts), helmet, CORS, rate limiting (Redis), modular structure: auth, users, drivers, vehicles, documents, zones, stages, trips, dispatch, pricing, payments, ledger, payouts, safety, notifications, admin, analytics. In-process event bus (NestJS EventEmitter) + transactional outbox table + idempotent worker (pg-boss).
3. Database: PostgreSQL 16 + PostGIS in docker compose; migrations (node-pg-migrate or Prisma migrate with raw SQL for geo); H3 cell column with GiST index on drivers' latest location; tables for core entities from docs/phase-1/domain-model.md. Seed: Nairobi zones, 20 Stages, 50 drivers, 200 historical trips, fare rules v1.
4. Redis for presence, offers, ETA cache. Implement a Lua `claim_offer` script and prove with a test that two concurrent claims yield exactly one success.
5. Auth: phone OTP (SMS provider adapter + fixed test codes in non-prod), refresh-token rotation with reuse detection, device binding, RBAC guards (passenger, driver, support, finance, safety, admin) and org scope.
6. Map abstraction: MapProvider interface (geocode, reverseGeocode, route, matrix, tiles) with a mock provider and one real provider behind a feature flag. Payment abstraction: PaymentProvider interface (createIntent, queryStatus, handleWebhook) with a mock and a Daraja sandbox adapter stub.
7. Real-time: Socket.IO gateway with JWT auth, per-trip rooms, reconnection with event replay from a `trip_events` cursor.
8. Observability: OpenTelemetry tracing (app→API→worker), pino logs, metrics endpoint, Sentry hooks, error-tracking keys in env.
9. CI: GitHub Actions — lint, typecheck, unit tests, Flutter analyze/test, OpenAPI diff check, Docker build, migration check; CD to a staging environment via docker compose or your IaC of choice (Terraform skeleton). Backup script + restore test script.
10. docs/phase-3/adr/ architecture decision records for every major choice; docs/phase-3/runbook.md.

ACCEPTANCE: `make dev` boots the stack; staging deploys from main automatically; a smoke test authenticates, calls a versioned API, receives a WebSocket event and reads a seeded trip; concurrent-claim test passes; restore test restores a backup into a scratch DB.
```

### 7.5 Phase 4 — Accounts, driver onboarding and verification

```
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

### 7.6 Phase 5 — Vertical slice: book → match → complete trip

```
ROLE: Full-stack engineer (NestJS + Flutter) for Njia.

CONTEXT: (paste Global preamble.) Goal: ONE complete journey end-to-end with real services, minimal UI depth: passenger books a Tatu ride, dispatch offers to one eligible driver, driver accepts, both track, PIN check, trip completes, a receipt (cash) is produced, console shows it.

DO THIS:
1. Pricing service: compute quote from fare_rules v1 for origin/destination (base + per-km + per-minute + levy), return itemised FareReceipt, store fare_quote with expires_at (10 min) and hash. Endpoint POST /quotes. Mock route provider first, then the real provider behind flag. Tests for quote math and expiry.
2. Passenger booking: POST /trips with quote_id (server recomputes and rejects if quote invalid/expired with 409 QUOTE_EXPIRED), creates trip REQUESTED→SEARCHING, emits TripRequested. UI: Home → Choose ride → "Looking for your driver" state using Wayline states.
3. Dispatch: implement docs/phase-1/dispatch-spec.md — H3 ring candidate query, eligibility filter, Redis ETA cache, ranking, serial offers with 12 s TTL via outbox worker, Lua claim + Postgres conditional UPDATE, next-candidate on decline/timeout, NO_DRIVER with reason. Log dispatch_decisions. Concurrency test: 20 passengers competing for 5 drivers ⇒ no double assignment, all trips reach a terminal state.
4. Real-time: Socket.IO rooms per trip; events TripOffered (driver), DriverAssigned, DriverEnRoute, DriverArrived, InProgress, Completed; replay on reconnect from trip_events cursor.
5. Driver app: availability toggle, foreground location sender (5 s on trip, 15 s idle) with offline queue, OfferCard modal with countdown, Accept/Decline calling POST /offers/:id/accept (409 handling), en-route screen with Stage name and navigation deep-link, Arrived button, PinPad to enter passenger's PIN (server verifies, 3 attempts → support), Start trip, Complete trip.
6. Passenger app: tracking screen with Ribbon, DriverRevealCard, "Arriving in X min", PIN display, share link (tokenised, read-only page served by console app, expires at completion), stale-freshness label.
7. Trip completion: compute final fare from actual route (same fare-lock rules), create receipt (cash), emit Completed. Console: read-only trip feed + trip detail drawer with event timeline and map breadcrumb.
8. Location pipeline server side: batch write, freshness, teleport detection.

ACCEPTANCE: two devices + console complete a trip in under 4 minutes of real time; the concurrency test passes; going offline for 60 s on the driver phone loses no trip state; no screen invents a state not emitted by the server.
```

### 7.7 Phase 6 — Passenger experience depth

```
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

### 7.8 Phase 7 — Driver experience depth and location hardening

```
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

### 7.9 Phase 8 — Fares, payments, ledger and payouts

```
ROLE: Senior backend engineer with payments expertise (Njia).

CONTEXT: (paste Global preamble.)

DO THIS:
1. Ledger: double-entry accounts (platform_revenue, platform_cash_in_transit, driver_payable:{id}, passenger_wallet:{id}, payment_provider_clearing, refunds), journal_entries with idempotency_key unique constraint, postings immutable, reversal entries only. Invariant test: journal always balances per account per currency.
2. Fare Studio (console): versioned fare rules with effective_from, zone editor on map (zones and flat prices), surcharges (night, airport, tolls), waiting rules, promotions; simulation on 200 seeded historical trips with before/after table; scheduled activation; rollback to previous version; audit. Fare engine reads the active version with a 30 s cache — rules change without an app release.
3. Fare-lock adjustment explainer: after trip, server produces a delta report (route deviation, waiting time, stops) attached to the receipt; passenger sees "why your fare changed" lines.
4. Payment adapter: PaymentProvider interface with Daraja adapter (STK Push initiation, Result/Callback validation, signature check, status query, timeout strategy, B2C payout), aggregator adapter optional, cash handler. Webhook endpoint idempotent on provider transaction id; outbox → ledger posting → trip payment state PAID/FAILED/PENDING. Never "paid" without verification.
5. Passenger UI: payment method sheet (M-Pesa with saved number, cash), "pay" flow with honest pending state, retry, failure states; receipt marked accordingly.
6. Driver cash reconciliation: driver's cash trips reduce wallet payable; payout request = net due (platform owes) or cash-in-hand (driver owes) with a settlement flow; daily payout window; risk checks (velocity, new account).
7. Payouts: request → approval threshold → B2C → callback → ledger. Refunds: admin-initiated with reason, audit, reversal.
8. Money desk (console): transaction search, trip-payment drawer, refund modal with 2-step approval for amounts above threshold, payout queue, daily reconciliation report vs provider statement, discrepancy list.
9. Tests: duplicate callbacks, out-of-order callbacks, failed then reversed, timeout then success, refund of refund, ledger balance property test. Load test on webhook endpoint.

ACCEPTANCE: test payments, duplicates, reversals and refunds all yield correct balances in the ledger; no code path sets PAID without verified status; reconciliation report matches the provider sandbox statement; Fare Studio activation changes quotes within 60 s without deploys.
```

### 7.10 Phase 9 — Operations console, support and safety

```
ROLE: Full-stack (Next.js + NestJS) engineer for Njia.

CONTEXT: (paste Global preamble.)

DO THIS:
1. Console shell: night surface, three-pane layout, command palette (⌘K), global search, keyboard shortcuts, role-aware navigation.
2. Live wall: map with live drivers/trips (WebSocket, freshness dots), trip feed filter by state/zone, alerts panel with severity icons + text. Click a trip → drawer: passengers, driver, vehicle, documents status, breadcrumb, events, payment state, actions (call via masked number placeholder, reassign, cancel with reason, open incident).
3. Incident room: SOS queue with SLA clocks (first response target 60 s), trip snapshot, escalation ladder (agent → lead → manager → emergency services), resolution codes, notes, audit. Accident report export (NTSA, 24-hour timer). "Unexpected stop" detection from location pipeline (trip stopped > 5 min off route) raises a soft alert. Runbook docs/phase-9/incident-runbook.md EN + SW scripts.
4. Support desk: tickets from in-app "Report a problem", lost property with photo and return fee rules, fare disputes linked to receipts, SLA clocks, canned replies EN/SW, macros.
5. Stages manager, zones manager (map editing), announcements to drivers.
6. Administration: roles and permissions matrix, per-action MFA for finance and deactivation actions, audit log viewer with export.
7. Insights (basic): match rate, time-to-match, unserved requests, active drivers, trips/day, net earnings distribution, SOS response times; export CSV.
8. Safety service hardening: SOS with SMS fallback ingestion endpoint, trusted contacts, trip-share link audit.

ACCEPTANCE: a console operator can receive an SOS and respond within the SLA in a drill, documented; every privileged action requires the right role and leaves an audit record; an operator cannot alter a financial posting (test).
```

### 7.11 Phase 10 — Business & fleet portal

```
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

### 7.12 Phase 11 — Security, privacy, compliance and quality

```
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

### 7.13 Phase 12 — Controlled pilot

```
ROLE: Launch program manager for Njia (with engineering support).

CONTEXT: (paste Global preamble.)

DO THIS:
1. Pilot plan: 2 zones (e.g. Westlands + Kilimani), 30 veted and trained drivers (run a half-day training on the app, Stages, PIN, SOS, rest rules), 300 invited passengers (corporate partners, staff, communities), 4 weeks.
2. Build pilot instruments: scorecard (match rate ≥ X%, time-to-match p50/p95, completion rate, payment success rate, SOS drills, support SLA, driver net earnings/day, NPS), daily field log template, weekly driver council, in-app feedback prompts (≤ 2 questions).
3. Build the pilot command rhythm: daily 09:00 stand-up on the Live wall, incident review, weekly unit economics vs the Phase 0 model, bug triage (P0 within 4 h).
4. Build feature flags for pilot scope: geofence the service area (booking outside zone → "not yet in your area, join waitlist"), invite-only registration codes, fare rules v1.1, support hours.
5. Collect and analyse: dispatch funnel, no-driver reasons, pickup friction (calls per trip), fare-change frequency, low-data usage, crash-free sessions.
6. Output: docs/phase-12/pilot-scorecard.md, driver-feedback.md, passenger-feedback.md, incident-review.md, unit-economics-actual.md, revised backlog with prioritisation (RICE).

ACCEPTANCE (gate to public launch): completion rate ≥ 92%, payment success ≥ 98%, median time-to-match ≤ 4 min in zone, every SOS drill responded within SLA, crash-free ≥ 99.5%, contribution per trip non-negative before fixed costs, no unresolved safety incidents.
```

### 7.14 Phase 13 — Public launch

```
ROLE: Launch program manager + growth engineer for Njia.

CONTEXT: (paste Global preamble.)

DO THIS:
1. Launch runbook: store release staged rollout (5% → 20% → 50% → 100%), driver onboarding cohorts weekly (cap by demand forecast), support rota 24/7 for the response centre, war-room Slack/WhatsApp bridge, rollback plan.
2. Growth: referral programme (dual-sided, capped, fraud-checked), first-ride discount via Fare Studio promotions, Stage launch campaign (physical signage at top 25 Stages with QR), corporate launch packages from portal, hotel concierge pilot.
3. Comms: brand story "Know the way. Know the price. Know who's driving.", press kit, driver testimonial content, safety explainer in EN/SW.
4. Monitoring: launch dashboard (Live wall + Insights), alerting thresholds, on-call schedule, daily performance review for 30 days.
5. Pricing and supply steering: weekly Fare Studio review, supply heatmaps, incentives with published rules.

ACCEPTANCE: 30 days post-launch with ≥ 95% completion, stable uptime ≥ 99.9%, support SLA met, repeat usage growing week over week, and a documented unit-economics position.
```

### 7.15 Phase 14 — Expansion

```
ROLE: Head of product for Njia.

CONTEXT: (paste Global preamble.)

DO THIS:
1. Zone and city expansion playbook: readiness scorecard (supply density, Stage coverage, support, maps quality test), geofence rollout checklist, localisation needs.
2. Evaluate new categories with a compliance-first template: boda-boda (excluded from TNC vehicle definition — separate licensing), pooled/matatu integration, airport transfers, scheduled employee shuttles, EVs. Each: legal memo requirement, safety case, unit economics, go/no-go.
3. Tier-3 features: Guardian check-ins full, split fare, Njia Maili rewards, fleet desk, concierge widget, elder mode/voice.
4. Data platform: event warehouse, dispatch simulator for what-if ranking, fairness audits of Line-up, retention and contribution dashboards.
5. Architecture evolution: extract dispatch and location ingestion to separate services only when load justifies; keep the outbox contracts.

ACCEPTANCE: each expansion decision has a signed compliance and economics memo; the first new zone launches with the checklist fully complete.
```

---

## PART 8 — OPERATING RULES FOR AI-DRIVEN PRODUCTION

1. **One phase, one fresh session.** Paste Global preamble + the phase prompt + the previous phase's hand-off block.
2. **Spec before code.** Phases 0–2 are documents and tokens; don't skip them because the model "knows how to build an app."
3. **Vertical slices.** Every coding phase ends with something that runs end to end, not a pile of components.
4. **Contracts are the law.** OpenAPI + event schemas live in `packages/contracts`; code is reviewed against them in CI.
5. **Tests for every rule in the Ironclad list.** If a rule has no test, it isn't a rule.
6. **Design tokens are single-source.** UI never hard-codes a colour or radius.
7. **No undocumented shortcuts.** Every prompt ends with "what is NOT done."
8. **Human gates.** Legal, payments, safety and store release are never auto-approved.
9. **Real devices early.** From Phase 5 onward, test weekly on a low-end Android with a throttled network.
10. **Re-verify facts at each gate.** The legal position changes (1 Sep 2027 deadline; taxi-policy review; ODPC guidance).

---

## PART 9 — OPEN RISKS AND UNVERIFIED ITEMS

| Item | Status | Action |
|---|---|---|
| Full text of the court's final orders | Partially verified via secondary sources (CM Advocates) | Lawyer to read the primary judgment |
| ODPC 2026 Transport Guidance specifics | Not retrieved | Read the PDF; brief in Phase 0 |
| Daraja Paybill/B2C tariffs | Not retrieved | Pull tariff pages; model in Phase 0 |
| eTIMS receipt requirement for platform | Assumed | Confirm with KRA advisor |
| Maps provider for Nairobi Stages/landmarks | Unknown | Run the Phase 0 test protocol |
| WhatsApp channel (business API cost, policy) | Unverified | Feasibility in Phase 6/9; build as Tier-S spec only |
| SMS SOS short code | Depends on carrier agreement | Phase 0 supplier matrix |
| Trademark "Njia" | Not cleared | KIPI search before public use |
| PSV moratorium vs TNC licence | Relationship unclear | Written NTSA clarification (Phase 0) |

---

### Sources

- [2026 KEHC 13383 — Kenya Law](https://new.kenyalaw.org/akn/ke/judgment/kehc/2026/13383/eng@2026-09-01)
- [Judgment full text — Sheriahub](https://sheriahub.com/cases/ke/caselaw/o-v-cabinet-secretary-for-roads-and-transport-3-others-2026-kehc-13383-klr)
- [CM Advocates — Kenya's Ride-Hailing and Digital Mobility Sector](https://cmadvocates.com/blog/kenyas-ride-hailing-and-digital-mobility-sector)
- [ALN — High Court decision clarity](https://aln.africa/insight/high-court-decision-provides-clarity-on-kenyas-ride-hailing-regulatory-framework)
- [COFEK — minimum fare](https://cofek.africa/news/why-cofek-is-fighting-the-government-s-proposed-minimum-fare-for-taxi-hailing-apps)
- [ODPC Guidance Note for the Transport Sector (PDF)](https://www.odpc.go.ke/wp-content/uploads/2026/07/ODPC-%E2%80%93-Guidance-Note-for-THE-TRANSPORT-SECTOR.pdf)
- [People Daily — draft transport privacy rules](https://peopledaily.digital/news/state-tightens-data-privacy-rules-for-public-transport-and-ride-hailing-platforms)
- [Safaricom Daraja APIs](https://developer.safaricom.co.ke/apis)
- [Safaricom M-PESA charges](https://www.safaricom.co.ke/personal/m-pesa/mpesa-charges)
- [Daraja 2026 overview — Buni Systems](https://bunisystems.com/payment-solutions)
- [M-Pesa B2C payout integration — PalPluss](https://www.palpluss.com/blog/integrate-mpesa-b2c-automatic-payouts)
- [Ride-hailing safety features 2026](https://rideshare.blog/best-rideshare-safety-features-in-2026-for-riders-and-drivers-what-riders-should-actually-use)
- [What passengers expect in 2026 — Appicial](https://medium.com/@appicial/the-future-of-ride-hailing-apps-what-passengers-expect-in-2026-9d343ec72396)
- [TGM Ride-Hailing Insights 2026](https://tgmresearch.com/ride-hailing-insights-2026.html)
- [Apps like Uber 2026 — Brocoders](https://www.linkedin.com/pulse/apps-like-uber-best-ride-hailing-apps-2026-brocoders-kkpwf)
