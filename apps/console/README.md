# Operations console (`apps/console`)

Next.js web app for Njia staff — the first Phase 9 slice, verified in a real
browser against the running core. Styling comes from the generated Wayline
tokens (`@njia/design-tokens`), so it shares the product's design system.

## The desks

| Desk | What it shows | Who sees it |
|---|---|---|
| **Live wall** | every trip still in flight: status, passenger, driver and vehicle, driver position, payment | all staff |
| **Incident room** | the SOS queue with a ticking SLA clock; pick up, resolve with an honest code and notes | support · safety · admin |
| **Driver desk** | drivers, pending verification on top, with documents and rest state; verify action for admins | support · admin |
| **Money desk** | refunds, payout requests, the payout queue, and the ledger with its trial balance | admin · finance |
| **Audit** | every privileged action, newest first, page-able and filterable | admin |

The navigation shows only what the signed-in role may read; the core enforces
the same matrix on every request.

## Running it

```bash
# The core (with its own .env — see the runbook)
npm run db:start && npm run seed && npm run dev --workspace @njia/core

# The console (Wayline tokens must be built first — the root build does it)
npm run build --workspace @njia/design-tokens
npm run dev --workspace @njia/console     # http://localhost:3000
```

The console serves everything same-origin: its pages call `/v1/...` and its
server proxies those to the core (`CORE_PROXY_TARGET`, default
`http://localhost:4000`) — no CORS, and the browser never needs a second
port. Set `NEXT_PUBLIC_CORE_URL` only when serving the console from an origin
that does not proxy the core; it is baked at build time.

Staff sign in with a provisioned phone and the same OTP flow as everyone else
— staff accounts are never self-registered. In development, `npm run seed`
creates a demo admin at `+254700000001` (configurable with `STAFF_DEMO_PHONE`,
never in production), and the fixed OTP code is printed on the core's status
page at `/`.

## Verified

- `npm run build` and `typecheck` are green; CI builds the console on every push.
- Driven in a real browser against the running core: sign-in → every desk
  renders live data; an incident was picked up and resolved; a trip was
  refunded and a payout requested through the forms and settled by the signed
  provider callback; the audit viewer showed each action. Screenshots of the
  run are in the session that built it.

## Not built yet (Phase 9 remainder)

- A live map on the wall and in the incident room (today: text coordinates).
- Real-time pushes (Socket.IO into the console) — desks poll today.
- The escalation ladder (agent → lead → manager → emergency services),
  per-action MFA for finance, NTSA accident report export, SMS fallback
  ingestion for SOS, audit log export.
- Two-step approval for refunds above a threshold.
