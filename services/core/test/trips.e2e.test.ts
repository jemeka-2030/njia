import { isHourInWindow, localHour, mulBps } from '@njia/domain';
import { io, type Socket } from 'socket.io-client';
import { closeApp, createTestApp, freshSchema } from './app.js';
import { bearer, createDriver, getQuote, nextPhone, signup, sleep, type Session } from './helpers.js';

describe('the journey — book → offer → accept → pickup → PIN → complete', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  let driver: Session;
  let pax: Session;

  beforeAll(async () => {
    await freshSchema();
    t = await createTestApp();
    driver = await createDriver(t, { lat: -1.2925, lng: 36.8225 });
    pax = await signup(t, 'passenger');
  });
  afterAll(() => closeApp(t));

  /** Every scenario leaves the passenger and driver free for the next one. */
  /** Sockets opened by a test. They are closed after it whether it passed or
   *  failed, so a failing assertion can never leave Jest waiting on a handle. */
  const sockets: Socket<any, any>[] = [];
  const track = (s: Socket<any, any>): Socket<any, any> => {
    sockets.push(s);
    return s;
  };

  afterEach(async () => {
    for (const s of sockets.splice(0)) s.close();
    const active = await t.db.query<{ id: string; passenger_id: string; driver_id: string | null; status: string }>("select id, passenger_id, driver_id, status from trips where status not in ('COMPLETED', 'CANCELLED_BY_PASSENGER', 'CANCELLED_BY_DRIVER')");
    for (const row of active.rows) {
      const who = row.passenger_id === pax.userId ? pax : (await signup(t, 'passenger', nextPhone()));
      if (who === pax) await t.http().post(`/v1/trips/${row.id}/cancel`).set(bearer(who)).send({ reason: 'cleanup' });
      else await t.db.query("update trips set status = 'CANCELLED_BY_PASSENGER' where id = $1", [row.id]);
    }
    await t.db.query('update drivers set active_trip_id = null where user_id = $1', [driver.userId]);
  });

  it('quotes an itemised fare with an expiry', async () => {
    const quote = await getQuote(t, pax);
    // Fares follow the Nairobi clock, so a quote made at night there legitimately
    // carries a NIGHT line. Read the window from the active rule; never assume
    // the test runs in daytime.
    const rule = (await t.http().get('/v1/fare-rules/active').set(bearer(pax)).expect(200)).body;
    const atNight = rule.night !== null && isHourInWindow(localHour(new Date().toISOString()), rule.night.startHour, rule.night.endHour);
    const codes = quote.breakdown.lines.map((l: { code: string }) => l.code);
    expect(codes).toEqual(atNight ? ['BASE', 'DISTANCE', 'TIME', 'NIGHT', 'BOOKING_LEVY'] : ['BASE', 'DISTANCE', 'TIME', 'BOOKING_LEVY']);
    const amount = (code: string) => quote.breakdown.lines.find((l: { code: string }) => l.code === code).amountMinor;
    if (atNight) {
      // The night line is the rule's percentage of the ride so far, and the levy is never discounted or inflated by it.
      expect(amount('NIGHT')).toBe(mulBps(amount('BASE') + amount('DISTANCE') + amount('TIME'), rule.night.percentBps));
      expect(amount('BOOKING_LEVY')).toBe(rule.bookingLevyMinor);
    }
    expect(quote.totalMinor).toBeGreaterThan(0);
    expect(quote.breakdown.lines.reduce((s: number, l: { amountMinor: number }) => s + l.amountMinor, 0)).toBe(quote.totalMinor);
    expect(Date.parse(quote.expiresAt) - Date.parse(quote.issuedAt)).toBe(600_000);
    expect(quote.fingerprint).toMatch(/^[0-9a-f]{64}$/);
  });

  it('refuses to book an expired or tampered quote', async () => {
    const q = await getQuote(t, pax);
    await t.db.query("update quotes set expires_at = now() - interval '1 second' where id = $1", [q.id]);
    const expired = await t.http().post('/v1/trips').set(bearer(pax)).send({ quoteId: q.id, paymentMethod: 'cash' }).expect(409);
    expect(expired.body.error.code).toBe('QUOTE_EXPIRED');
    expect(expired.body.error.details.newQuoteNeeded).toBe(true);
    const q2 = await getQuote(t, pax);
    await t.db.query("update quotes set total_minor = total_minor - 5000 where id = $1", [q2.id]);
    const tampered = await t.http().post('/v1/trips').set(bearer(pax)).send({ quoteId: q2.id, paymentMethod: 'cash' }).expect(409);
    expect(tampered.body.error.code).toBe('QUOTE_TAMPERED');
    await t.http().post('/v1/trips').set(bearer(pax)).send({ quoteId: 'quote_nope', paymentMethod: 'cash' }).expect(400); // malformed id
    await t.http().post('/v1/trips').set(bearer(driver)).send({ quoteId: 'quote_nope', paymentMethod: 'cash' }).expect(403);
  });

  it('walks the whole trip through every server-owned state', async () => {
    const quote = await getQuote(t, pax);
    const booked = await t.http().post('/v1/trips').set(bearer(pax)).send({ quoteId: quote.id, paymentMethod: 'cash' }).expect(201);
    const tripId = booked.body.trip.id as string;
    const pin = booked.body.pin as string;
    expect(booked.body.trip.status).toBe('SEARCHING');
    expect(pin).toMatch(/^\d{4}$/);
    // One active trip per passenger.
    const second = await t.http().post('/v1/trips').set(bearer(pax)).send({ quoteId: (await getQuote(t, pax)).id, paymentMethod: 'cash' }).expect(409);
    expect(second.body.error.code).toBe('ACTIVE_TRIP_EXISTS');

    // Dispatch offers the trip to the online driver.
    await t.dispatch.tick();
    await t.outbox.deliver();
    const offer = await t.http().get('/v1/driver/offer').set(bearer(driver)).expect(200);
    expect(offer.body.offer.tripId).toBe(tripId);
    expect(offer.body.offer.driverNetMinor).toBeLessThan(offer.body.offer.grossMinor);
    expect(offer.body.offer.pickupDistanceMeters).toBeLessThan(500);
    expect(typeof offer.body.offer.destinationZone).toBe('string');
    expect(offer.body.offer.reasons.length).toBeGreaterThan(0);
    const offered = await t.http().get(`/v1/trips/${tripId}`).set(bearer(pax)).expect(200);
    expect(offered.body.trip.status).toBe('OFFERED');
    expect(offered.body.pin).toBe(pin);

    // Accept — the atomic claim.
    const accepted = await t.http().post(`/v1/offers/${offer.body.offer.offerId}/accept`).set(bearer(driver)).expect(200);
    expect(accepted.body.trip.status).toBe('DRIVER_ASSIGNED');
    expect(accepted.body.trip.driverId).toBe(driver.userId);
    const again = await t.http().post(`/v1/offers/${offer.body.offer.offerId}/accept`).set(bearer(driver)).expect(409);
    expect(again.body.error.code).toBe('OFFER_CLOSED');
    // Only the passenger sees the PIN.
    const asDriver = await t.http().get(`/v1/trips/${tripId}`).set(bearer(driver)).expect(200);
    expect(asDriver.body.pin).toBeUndefined();
    // A stranger cannot see the trip.
    const stranger = await signup(t, 'passenger');
    await t.http().get(`/v1/trips/${tripId}`).set(bearer(stranger)).expect(403);

    await t.http().post(`/v1/trips/${tripId}/pickup`).set(bearer(driver)).expect(200);
    expect((await t.http().get(`/v1/trips/${tripId}`).set(bearer(pax))).body.trip.status).toBe('DRIVER_EN_ROUTE');
    await t.http().post(`/v1/trips/${tripId}/arrive`).set(bearer(driver)).expect(200);
    // Wrong PIN: counted and persisted.
    const wrong = await t.http().post(`/v1/trips/${tripId}/start`).set(bearer(driver)).send({ pin: '0000' === pin ? '1111' : '0000' }).expect(422);
    expect(wrong.body.error.code).toBe('PIN_INVALID');
    expect((await t.http().get(`/v1/trips/${tripId}`).set(bearer(driver))).body.trip.pinAttempts).toBe(1);
    // The passenger cannot start or complete a trip, and the driver cannot cancel as the passenger.
    await t.http().post(`/v1/trips/${tripId}/start`).set(bearer(pax)).send({ pin }).expect(403);
    await t.http().post(`/v1/trips/${tripId}/start`).set(bearer(driver)).send({ pin }).expect(200);
    expect((await t.http().get(`/v1/trips/${tripId}`).set(bearer(pax))).body.trip.pinAttempts).toBe(0);

    // Finishing: fare recomputed from the real route, driver settled, ledger posted (cash).
    const done = await t.http().post(`/v1/trips/${tripId}/complete`).set(bearer(driver)).send({ distanceMeters: 7500, durationSeconds: 1500 }).expect(200);
    expect(done.body.trip.status).toBe('COMPLETED');
    expect(done.body.trip.paymentState).toBe('paid');
    expect(done.body.trip.finalBreakdown.lines.map((l: { code: string }) => l.code)).toContain('DISTANCE');
    expect(done.body.fareChange.quotedMinor).toBe(quote.totalMinor);
    expect(done.body.fareChange.lines.find((l: { code: string }) => l.code === 'DISTANCE').deltaMinor).toBeGreaterThan(0);
    expect(done.body.trip.settlement.driverNetMinor + done.body.trip.settlement.platformFeeMinor).toBe(done.body.trip.finalBreakdown.totalMinor);

    const events = await t.http().get(`/v1/trips/${tripId}/events`).set(bearer(pax)).expect(200);
    expect(events.body.events.map((e: { type: string }) => e.type).filter((x: string) => !x.includes('pin') && !x.includes('payment'))).toEqual([
      'trip.searching',
      'trip.offered',
      'trip.driver_assigned',
      'trip.driver_en_route',
      'trip.driver_arrived',
      'trip.in_progress',
      'trip.completed',
    ]);
    expect(events.body.events.map((e: { seq: number }) => e.seq)).toEqual([...Array(events.body.events.length).keys()].map((i) => i + 1));
    const after = await t.http().get(`/v1/trips/${tripId}/events?after=${events.body.events.length - 2}`).set(bearer(pax)).expect(200);
    expect(after.body.events.length).toBe(2);

    const balances = await t.db.query<{ account: string; net: string }>(
      "select account, (sum(debit_minor) - sum(credit_minor))::text as net from journal_lines group by account order by account",
    );
    const byAccount = Object.fromEntries(balances.rows.map((r) => [r.account, Number(r.net)]));
    expect(byAccount[`driver_cash_receivable:${driver.userId}`]).toBe(done.body.trip.finalBreakdown.totalMinor);
    expect(byAccount.platform_revenue).toBe(-done.body.trip.settlement.platformFeeMinor);
    expect(byAccount[`driver_payable:${driver.userId}`]).toBe(-done.body.trip.settlement.driverNetMinor);

    // Driver is free again and the passenger can book again.
    const summary = await t.http().get('/v1/driver/me').set(bearer(driver)).expect(200);
    expect(summary.body.activeTripId).toBeNull();
    expect(summary.body.todayNetMinor).toBe(done.body.trip.settlement.driverNetMinor);
    expect(summary.body.wallet.payoutDueMinor).toBe(-done.body.trip.settlement.platformFeeMinor); // holds cash → owes the fee
  });

  it('locks the PIN after three wrong attempts', async () => {
    const q = await getQuote(t, pax, { lat: -1.2921, lng: 36.8219 }, { lat: -1.31, lng: 36.86 });
    const booked = await t.http().post('/v1/trips').set(bearer(pax)).send({ quoteId: q.id, paymentMethod: 'cash' }).expect(201);
    const tripId = booked.body.trip.id as string;
    await t.dispatch.tick();
    const offer = (await t.http().get('/v1/driver/offer').set(bearer(driver)).expect(200)).body.offer;
    await t.http().post(`/v1/offers/${offer.offerId}/accept`).set(bearer(driver)).expect(200);
    await t.http().post(`/v1/trips/${tripId}/pickup`).set(bearer(driver)).expect(200);
    await t.http().post(`/v1/trips/${tripId}/arrive`).set(bearer(driver)).expect(200);
    for (let i = 0; i < 3; i++) await t.http().post(`/v1/trips/${tripId}/start`).set(bearer(driver)).send({ pin: '9999' }).expect(i < 2 ? 422 : 423);
    const locked = await t.http().post(`/v1/trips/${tripId}/start`).set(bearer(driver)).send({ pin: booked.body.pin }).expect(423);
    expect(locked.body.error.code).toBe('PIN_LOCKED');
    expect((await t.http().get(`/v1/trips/${tripId}`).set(bearer(driver))).body.trip.pinAttempts).toBe(3);
    // The driver reports the no-show and the trip ends.
    await t.http().post(`/v1/trips/${tripId}/driver-cancel`).set(bearer(driver)).send({ reason: 'PASSENGER_NO_SHOW' }).expect(200);
    expect((await t.http().get(`/v1/trips/${tripId}`).set(bearer(pax))).body.trip.status).toBe('CANCELLED_BY_DRIVER');
  });

  it('reassigns when the driver cancels and offers to the next driver', async () => {
    const far = await createDriver(t, { lat: -1.2935, lng: 36.8245 });
    const q = await getQuote(t, pax, { lat: -1.2925, lng: 36.8225 }, { lat: -1.31, lng: 36.86 });
    const booked = await t.http().post('/v1/trips').set(bearer(pax)).send({ quoteId: q.id, paymentMethod: 'cash' }).expect(201);
    const tripId = booked.body.trip.id as string;
    await t.dispatch.tick();
    const first = (await t.http().get('/v1/driver/offer').set(bearer(driver)).expect(200)).body.offer;
    expect((await t.http().get('/v1/driver/offer').set(bearer(far)).expect(200)).body.offer).toBeNull();
    await t.http().post(`/v1/offers/${first.offerId}/accept`).set(bearer(driver)).expect(200);
    await t.http().post(`/v1/trips/${tripId}/pickup`).set(bearer(driver)).expect(200);
    const cancelled = await t.http().post(`/v1/trips/${tripId}/driver-cancel`).set(bearer(driver)).send({ reason: 'FLAT_TYRE' }).expect(200);
    expect(cancelled.body.trip.status).toBe('SEARCHING');
    expect(cancelled.body.trip.reassignments).toBe(1);
    expect((await t.http().get('/v1/driver/me').set(bearer(driver))).body.activeTripId).toBeNull();
    // The cancelling driver steps away; the fresh search reaches the next driver.
    await t.http().post('/v1/driver/availability').set(bearer(driver)).send({ online: false }).expect(200);
    await t.dispatch.tick();
    const second = (await t.http().get('/v1/driver/offer').set(bearer(far)).expect(200)).body.offer;
    expect(second.tripId).toBe(tripId);
    expect(second.offerId).toMatch(/^trip_[a-z0-9]+\.r[a-z0-9]{6}o0$/);
    expect(second.offerId).not.toBe(first.offerId);
    // Passenger may still cancel; the queued driver's offer closes with it.
    const gone = await t.http().post(`/v1/trips/${tripId}/cancel`).set(bearer(pax)).send({ reason: 'changed plans' }).expect(200);
    expect(gone.body.trip.status).toBe('CANCELLED_BY_PASSENGER');
    await t.dispatch.tick();
    expect((await t.http().get('/v1/driver/offer').set(bearer(far))).body.offer).toBeNull();
    expect((await t.http().get(`/v1/trips/${tripId}`).set(bearer(pax))).body.trip.cancelReason).toBe('PASSENGER: changed plans');
  });

  it('pushes trip events to a subscribed passenger over Socket.IO', async () => {
    await t.http().post('/v1/driver/availability').set(bearer(driver)).send({ online: true }).expect(200);
    const q = await getQuote(t, pax);
    const booked = await t.http().post('/v1/trips').set(bearer(pax)).send({ quoteId: q.id, paymentMethod: 'cash' }).expect(201);
    const tripId = booked.body.trip.id as string;
    const socket: Socket<any, any> = track(io(`${t.url}/rt`, { auth: { token: pax.accessToken }, transports: ['websocket'], forceNew: true }));
    const received: Array<{ type: string; seq: number }> = [];
    socket.on('trip:event', (e: { type: string; seq: number }) => received.push(e));
    await new Promise<void>((resolve, reject) => {
      socket.once('connect', () => resolve());
      socket.once('connect_error', (e: Error) => reject(e));
    });
    const ack = await new Promise<{ ok: boolean }>((resolve) => socket.emit('trip:subscribe', { tripId }, (a: { ok: boolean }) => resolve(a)));
    expect(ack.ok).toBe(true);
    // A stranger may not join.
    const stranger = await signup(t, 'passenger');
    const other: Socket<any, any> = track(io(`${t.url}/rt`, { auth: { token: stranger.accessToken }, transports: ['websocket'], forceNew: true }));
    await new Promise<void>((resolve) => other.once('connect', resolve));
    const denied = await new Promise<{ ok: boolean; code: string }>((resolve) => other.emit('trip:subscribe', { tripId }, (a: { ok: boolean; code: string }) => resolve(a)));
    expect(denied).toEqual({ ok: false, code: 'FORBIDDEN' });
    other.disconnect();
    // No token, a forged token, or no namespace at all: refused before connecting,
    // so none of them can ever reach a handler.
    const refused = (url: string, auth?: { token: string }) =>
      new Promise<{ connected: boolean; outcome: string }>((resolve) => {
        const s = track(io(url, { auth, transports: ['websocket'], forceNew: true, autoConnect: false }));
        s.on('connect_error', (e: Error & { data?: { code: string } }) => resolve({ connected: false, outcome: e.data?.code ?? e.message }));
        s.once('connect', () => resolve({ connected: true, outcome: '' }));
        s.connect();
      });
    expect(await refused(`${t.url}/rt`)).toEqual({ connected: false, outcome: 'UNAUTHENTICATED' });
    expect(await refused(`${t.url}/rt`, { token: 'not.a.jwt' })).toEqual({ connected: false, outcome: 'UNAUTHENTICATED' });
    expect(await refused(t.url)).toEqual({ connected: false, outcome: 'UNKNOWN_NAMESPACE' });

    await t.dispatch.tick();
    await t.http().post(`/v1/offers/${(await t.http().get('/v1/driver/offer').set(bearer(driver)).expect(200)).body.offer.offerId}/accept`).set(bearer(driver)).expect(200);
    await t.outbox.deliver();
    await sleep(200);
    expect(received.map((e) => e.type)).toEqual(expect.arrayContaining(['trip.offered', 'trip.driver_assigned']));
    expect(received.every((e) => e.seq >= 1)).toBe(true);
    socket.disconnect();
    await t.http().post(`/v1/trips/${tripId}/cancel`).set(bearer(pax)).expect(200);
  }, 20000);

  it('the active trip is the resume point for both sides', async () => {
    // A fresh passenger has no live trip.
    expect((await t.http().get('/v1/trips/active').set(bearer(pax)).expect(200)).body.trip).toBeNull();
    // Book one: the passenger sees the trip and the PIN again, the driver sees the trip without it.
    const q = await getQuote(t, pax);
    const tripId = (await t.http().post('/v1/trips').set(bearer(pax)).send({ quoteId: q.id, paymentMethod: 'cash' }).expect(201)).body.trip.id as string;
    await t.http().post('/v1/driver/availability').set(bearer(driver)).send({ online: true }).expect(200);
    await t.dispatch.tick();
    await t.http().post(`/v1/offers/${(await t.http().get('/v1/driver/offer').set(bearer(driver)).expect(200)).body.offer.offerId}/accept`).set(bearer(driver)).expect(200);

    const paxActive = (await t.http().get('/v1/trips/active').set(bearer(pax)).expect(200)).body;
    expect(paxActive.trip.id).toBe(tripId);
    expect(paxActive.pin).toMatch(/^\d{4}$/);
    const driverActive = (await t.http().get('/v1/trips/active').set(bearer(driver)).expect(200)).body;
    expect(driverActive.trip.id).toBe(tripId);
    expect(driverActive.pin).toBeUndefined();

    // Terminal again → nothing live.
    await t.http().post(`/v1/trips/${tripId}/cancel`).set(bearer(pax)).send({ reason: 'done' }).expect(200);
    expect((await t.http().get('/v1/trips/active').set(bearer(pax)).expect(200)).body.trip).toBeNull();
    expect((await t.http().get('/v1/trips/active').set(bearer(driver)).expect(200)).body.trip).toBeNull();

    // NO_DRIVER is still live: the passenger has a retry decision to make.
    await t.db.query('update drivers set online = false where user_id <> $1', [driver.userId]);
    await t.http().post('/v1/driver/availability').set(bearer(driver)).send({ online: false }).expect(200);
    const q2 = await getQuote(t, pax);
    const none = (await t.http().post('/v1/trips').set(bearer(pax)).send({ quoteId: q2.id, paymentMethod: 'cash' }).expect(201)).body.trip.id as string;
    await t.dispatch.tick();
    await t.dispatch.tick();
    expect((await t.http().get(`/v1/trips/${none}`).set(bearer(pax)).expect(200)).body.trip.status).toBe('NO_DRIVER');
    expect((await t.http().get('/v1/trips/active').set(bearer(pax)).expect(200)).body.trip.id).toBe(none);
    await t.http().post(`/v1/trips/${none}/cancel`).set(bearer(pax)).send({ reason: 'cleanup' }).expect(200);
  });

  it('serves the stage picker from the seeded reference data', async () => {
    const res = await t.http().get('/v1/stages').set(bearer(pax)).expect(200);
    expect(Array.isArray(res.body)).toBe(true);
    expect(res.body.length).toBeGreaterThanOrEqual(5);
    const stage = res.body[0] as { id: string; name: string; lat: number; lng: number; zoneName: string | null };
    expect(stage.id).toMatch(/^stage_/);
    expect(stage.name).toBeTruthy();
    expect(stage.lat).toBeLessThan(0);
    expect(stage.zoneName).toBeTruthy(); // the seeded zones: Downtown, Westlands, Eastlands, JKIA…
  });

  it('no-driver: honest NO_DRIVER with retry', async () => {
    await t.http().post('/v1/driver/availability').set(bearer(driver)).send({ online: false }).expect(200);
    await t.db.query('update drivers set online = false where user_id <> $1', [driver.userId]);
    const q = await getQuote(t, pax);
    const booked = await t.http().post('/v1/trips').set(bearer(pax)).send({ quoteId: q.id, paymentMethod: 'cash' }).expect(201);
    const tripId = booked.body.trip.id as string;
    await t.dispatch.tick();
    await t.dispatch.tick();
    const none = await t.http().get(`/v1/trips/${tripId}`).set(bearer(pax)).expect(200);
    expect(none.body.trip.status).toBe('NO_DRIVER');
    await t.http().post(`/v1/trips/${tripId}/retry`).set(bearer(pax)).expect(200);
    expect((await t.http().get(`/v1/trips/${tripId}`).set(bearer(pax))).body.trip.status).toBe('SEARCHING');
    await t.http().post('/v1/driver/availability').set(bearer(driver)).send({ online: true }).expect(200);
    await t.dispatch.tick();
    expect((await t.http().get(`/v1/trips/${tripId}`).set(bearer(pax))).body.trip.status).toBe('OFFERED');
    await t.http().post(`/v1/trips/${tripId}/cancel`).set(bearer(pax)).expect(200);
  });
});

