import { closeApp, createTestApp, freshSchema, type TestApp } from './app.js';
import { bearer, createDriver, getQuote, signup, type Session } from './helpers.js';

/** Books, matches and drives a trip to completion. Returns its id. */
async function completeTrip(t: TestApp, pax: Session, driver: Session): Promise<string> {
  const q = await getQuote(t, pax);
  const booked = await t.http().post('/v1/trips').set(bearer(pax)).send({ quoteId: q.id, paymentMethod: 'cash' }).expect(201);
  const tripId = booked.body.trip.id as string;
  const pin = booked.body.pin as string;
  await t.dispatch.tick();
  const offer = (await t.http().get('/v1/driver/offer').set(bearer(driver)).expect(200)).body.offer;
  await t.http().post(`/v1/offers/${offer.offerId}/accept`).set(bearer(driver)).expect(200);
  await t.http().post(`/v1/trips/${tripId}/pickup`).set(bearer(driver)).expect(200);
  await t.http().post(`/v1/trips/${tripId}/arrive`).set(bearer(driver)).expect(200);
  await t.http().post(`/v1/trips/${tripId}/start`).set(bearer(driver)).send({ pin }).expect(200);
  await t.http().post(`/v1/trips/${tripId}/complete`).set(bearer(driver)).send({ distanceMeters: 7500, durationSeconds: 1500 }).expect(200);
  return tripId;
}

/**
 * A finished trip plus its passenger rating, arranged directly in the database —
 * the history Line-up needs before it can tell two drivers apart. The quote is
 * real (trips.quote_id references quotes); the id is unique per driver and n.
 */
async function seedCompletedTrip(t: TestApp, pax: Session, driverId: string, n: number, quoteId: string, stars: number): Promise<void> {
  const tag = `${driverId.slice(4, 16)}_${n}`;
  await t.db.query(
    `insert into trips (id, passenger_id, driver_id, status, trip_class, pickup, destination, stops, quote_id, quoted_minor, payment_method, created_at, updated_at, completed_at)
     values ($1, $2, $3, 'COMPLETED', 'tatu', '{"lat":-1.29,"lng":36.82}'::jsonb, '{"lat":-1.3,"lng":36.8}'::jsonb, '[]'::jsonb, $4, 100000, 'cash', now() - make_interval(days => $5), now(), now())`,
    [`trip_hist_${tag}`, pax.userId, driverId, quoteId, n],
  );
  await t.db.query('insert into driver_ratings (id, trip_id, driver_id, passenger_id, stars) values ($1, $2, $3, $4, $5)', [
    `rating_hist_${tag}`,
    `trip_hist_${tag}`,
    driverId,
    pax.userId,
    stars,
  ]);
}

describe('ratings, places and history — the passenger depth', () => {
  let t: TestApp;
  let pax: Session;
  let driver: Session;
  let doneTripId: string;

  beforeAll(async () => {
    await freshSchema();
    t = await createTestApp();
    pax = await signup(t, 'passenger');
    driver = await createDriver(t, { lat: -1.2925, lng: 36.8225 });
  });
  afterAll(() => closeApp(t));

  afterEach(async () => {
    await t.db.query('update drivers set active_trip_id = null');
  });

  it('rates a completed trip in both directions, exactly once, and shows the pair', async () => {
    doneTripId = await completeTrip(t, pax, driver);

    const before = (await t.http().get(`/v1/trips/${doneTripId}/rating`).set(bearer(pax)).expect(200)).body;
    expect(before.rateable).toBe(true);
    expect(before.passengerToDriver).toBeNull();

    const rated = await t.http()
      .post(`/v1/trips/${doneTripId}/rating`)
      .set(bearer(pax))
      .send({ stars: 5, tags: ['safe_driving', 'clean_vehicle'], comment: '  smooth ride  ' })
      .expect(201);
    expect(rated.body.direction).toBe('passenger_to_driver');
    expect(rated.body.comment).toBe('smooth ride');

    const again = await t.http().post(`/v1/trips/${doneTripId}/rating`).set(bearer(pax)).send({ stars: 4 }).expect(409);
    expect(again.body.error.code).toBe('ALREADY_RATED');

    const back = await t.http().post(`/v1/trips/${doneTripId}/rating`).set(bearer(driver)).send({ stars: 5, tags: ['on_time'] }).expect(201);
    expect(back.body.direction).toBe('driver_to_passenger');

    const pair = (await t.http().get(`/v1/trips/${doneTripId}/rating`).set(bearer(pax)).expect(200)).body;
    expect(pair.passengerToDriver).toEqual({ stars: 5, tags: ['safe_driving', 'clean_vehicle'], comment: 'smooth ride' });
    expect(pair.driverToPassenger).toEqual({ stars: 5, tags: ['on_time'], comment: null });
  });

  it('refuses the ratings that must not exist', async () => {
    const q = await getQuote(t, pax);
    const live = (await t.http().post('/v1/trips').set(bearer(pax)).send({ quoteId: q.id, paymentMethod: 'cash' }).expect(201)).body.trip.id as string;

    const early = await t.http().post(`/v1/trips/${live}/rating`).set(bearer(pax)).send({ stars: 5 }).expect(409);
    expect(early.body.error.code).toBe('TRIP_NOT_COMPLETED');
    // A stranger may not rate someone else's finished trip.
    const stranger = await signup(t, 'passenger');
    const notTheirs = await t.http().post(`/v1/trips/${doneTripId}/rating`).set(bearer(stranger)).send({ stars: 5 }).expect(403);
    expect(notTheirs.body.error.code).toBe('NOT_PARTICIPANT');
    await t.http().post(`/v1/trips/${live}/rating`).set(bearer(pax)).send({ stars: 3.5 }).expect(400);
    await t.http().post(`/v1/trips/${live}/rating`).set(bearer(pax)).send({ stars: 5, tags: ['made_up_tag'] }).expect(400);
    // A rider-side tag is the wrong vocabulary for rating a driver.
    await t.http().post(`/v1/trips/${live}/rating`).set(bearer(pax)).send({ stars: 5, tags: ['on_time'] }).expect(400);

    await t.http().post(`/v1/trips/${live}/cancel`).set(bearer(pax)).send({ reason: 'changed plans' }).expect(200);
    const noDriver = await t.http().post(`/v1/trips/${live}/rating`).set(bearer(pax)).send({ stars: 5 }).expect(409);
    expect(noDriver.body.error.code).toBe('NO_DRIVER_TO_RATE');
  });

  it("lets the passenger's verdict steer dispatch toward the better driver", async () => {
    const good = await createDriver(t, { lat: -1.2925, lng: 36.8225 });
    const bad = await createDriver(t, { lat: -1.2925, lng: 36.8225 });
    // The floor driver from earlier tests steps aside for this heat.
    await t.db.query('update drivers set online = false where user_id = $1', [driver.userId]);
    const seedQuote = (await getQuote(t, pax)).id as string;
    for (let i = 0; i < 10; i++) {
      await seedCompletedTrip(t, pax, good.userId, i, seedQuote, 5);
      await seedCompletedTrip(t, pax, bad.userId, i, seedQuote, 1);
    }

    const traveller = await signup(t, 'passenger');
    const q = await getQuote(t, traveller);
    const tripId = (await t.http().post('/v1/trips').set(bearer(traveller)).send({ quoteId: q.id, paymentMethod: 'cash' }).expect(201)).body.trip.id as string;
    await t.dispatch.tick();

    const goodOffer = (await t.http().get('/v1/driver/offer').set(bearer(good)).expect(200)).body.offer;
    const badOffer = (await t.http().get('/v1/driver/offer').set(bearer(bad)).expect(200)).body.offer;
    expect(goodOffer?.tripId).toBe(tripId);
    expect(goodOffer.reasons).toContain('quality_tags');
    expect(badOffer).toBeNull();

    // Put the board back: decline hands the trip down, then the passenger cancels.
    await t.http().post(`/v1/offers/${goodOffer.offerId}/decline`).set(bearer(good)).expect(200);
    await t.dispatch.tick();
    await t.http().post(`/v1/trips/${tripId}/cancel`).set(bearer(traveller)).send({ reason: 'cleanup' }).expect(200);
    await t.db.query('update drivers set online = false where user_id = any ($1::text[])', [[good.userId, bad.userId]]);
    await t.http().post('/v1/driver/availability').set(bearer(driver)).send({ online: true }).expect(200);
  });

  it('saves places, keeps them to ten, and never shows another passenger’s', async () => {
    const stage = (await t.http().get('/v1/stages').set(bearer(pax)).expect(200)).body[0];

    const saved = await t.http().post('/v1/places').set(bearer(pax)).send({ name: 'Home', lat: -1.2921, lng: 36.8219, stageId: stage.id }).expect(201);
    expect(saved.body.id).toMatch(/^place_/);
    const listed = (await t.http().get('/v1/places').set(bearer(pax)).expect(200)).body;
    expect(listed).toHaveLength(1);
    expect(listed[0]).toMatchObject({ name: 'Home', stageName: stage.name });

    const other = await signup(t, 'passenger');
    expect((await t.http().get('/v1/places').set(bearer(other)).expect(200)).body).toHaveLength(0);
    await t.http().delete(`/v1/places/${saved.body.id}`).set(bearer(other)).expect(404);
    await t.http().get('/v1/places').set(bearer(driver)).expect(403);

    await t.http().post('/v1/places').set(bearer(pax)).send({ name: '', lat: -1.3, lng: 36.8 }).expect(400);
    await t.http().post('/v1/places').set(bearer(pax)).send({ name: 'Nowhere', lat: -1.3, lng: 36.8, stageId: 'stage_missing' }).expect(404);

    // "Home" already takes one of the ten slots.
    for (let i = 0; i < 9; i++) {
      await t.http().post('/v1/places').set(bearer(pax)).send({ name: `P${i}`, lat: -1.29, lng: 36.82 + i / 1000 }).expect(201);
    }
    const full = await t.http().post('/v1/places').set(bearer(pax)).send({ name: 'One too many', lat: -1.3, lng: 36.8 }).expect(409);
    expect(full.body.error.code).toBe('TOO_MANY_PLACES');

    const ids = (await t.http().get('/v1/places').set(bearer(pax)).expect(200)).body.map((r: { id: string }) => r.id);
    await t.http().delete(`/v1/places/${ids[0]}`).set(bearer(pax)).expect(204);
    await t.http().post('/v1/places').set(bearer(pax)).send({ name: 'Freed', lat: -1.3, lng: 36.8 }).expect(201);
  });

  it('shows the receipt drawer, one page at a time, with the stars', async () => {
    const done = await completeTrip(t, pax, driver);
    const q = await getQuote(t, pax);
    const cancelled = (await t.http().post('/v1/trips').set(bearer(pax)).send({ quoteId: q.id, paymentMethod: 'cash' }).expect(201)).body.trip.id as string;
    await t.http().post(`/v1/trips/${cancelled}/cancel`).set(bearer(pax)).send({ reason: 'never mind' }).expect(200);

    // Every page is a cursor walk: no trip twice, none skipped.
    const seen: string[] = [];
    let before: string | null = null;
    for (;;) {
      // The annotation breaks the inferred-any loop the typechecker sees in
      // `before = page.nextBefore` below.
      const page: { trips: Array<{ tripId: string }>; nextBefore: string | null } = (
        await t.http()
          .get(`/v1/trips?limit=3${before ? `&before=${encodeURIComponent(before)}` : ''}`)
          .set(bearer(pax))
          .expect(200)
      ).body;
      for (const row of page.trips) {
        expect(seen).not.toContain(row.tripId);
        seen.push(row.tripId);
      }
      before = page.nextBefore ?? null;
      if (!before) break;
    }
    expect(seen).toContain(done);
    expect(seen).toContain(cancelled);

    const all = (await t.http().get('/v1/trips?limit=50').set(bearer(pax)).expect(200)).body.trips;
    const doneRow = all.find((r: { tripId: string }) => r.tripId === done);
    expect(doneRow.status).toBe('COMPLETED');
    expect(doneRow.totalMinor).toBeGreaterThan(0);
    expect(doneRow.myRatingStars).toBeNull();
    const cancelledRow = all.find((r: { tripId: string }) => r.tripId === cancelled);
    expect(cancelledRow.status).toBe('CANCELLED_BY_PASSENGER');

    await t.http().post(`/v1/trips/${done}/rating`).set(bearer(pax)).send({ stars: 5 }).expect(201);
    const after = (await t.http().get('/v1/trips?limit=50').set(bearer(pax)).expect(200)).body.trips.find((r: { tripId: string }) => r.tripId === done);
    expect(after.myRatingStars).toBe(5);

    // History is private to its passenger.
    const other = await signup(t, 'passenger');
    expect((await t.http().get('/v1/trips').set(bearer(other)).expect(200)).body.trips).toHaveLength(0);
    await t.http().get('/v1/trips').set(bearer(driver)).expect(403);
  });
});
