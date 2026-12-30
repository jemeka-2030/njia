import { closeApp, createTestApp, freshSchema, type TestApp } from './app.js';
import { bearer, createDriver, ensureAdmin, getQuote, signup, type Session } from './helpers.js';
import { REQUIRED_DOCUMENTS } from '@njia/domain';

/** Books, matches and drives a trip to completion as this driver. */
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

describe('the driver depth — earnings, the documents shelf and spoofed locations', () => {
  let t: TestApp;
  let pax: Session;
  let driver: Session;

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

  it("shows the week's take-home and the trips behind it", async () => {
    const done = await completeTrip(t, pax, driver);

    const earned = (await t.http().get('/v1/driver/earnings').set(bearer(driver)).expect(200)).body;
    expect(earned.weekNetMinor).toBeGreaterThan(0);
    expect(earned.days).toHaveLength(1);
    expect(earned.days[0].trips).toBe(1);
    expect(earned.days[0].netMinor).toBe(earned.weekNetMinor);

    const row = earned.trips.find((r: { tripId: string }) => r.tripId === done);
    expect(row).toBeDefined();
    expect(row.grossMinor).toBeGreaterThan(0);
    // The platform fee is taken before the number ever reaches the screen.
    expect(row.netMinor).toBeLessThan(row.grossMinor);
    expect(row.netMinor).toBeGreaterThan(0);

    // The window is the caller's: one day back still finds today's trip.
    const day = (await t.http().get('/v1/driver/earnings?days=1').set(bearer(driver)).expect(200)).body;
    expect(day.weekNetMinor).toBe(earned.weekNetMinor);
    // Anything outside 1–31 falls back to the default, not an error.
    await t.http().get('/v1/driver/earnings?days=0').set(bearer(driver)).expect(400);
    await t.http().get('/v1/driver/earnings').set(bearer(pax)).expect(403);
  });

  it('shelves the documents with their expiry badges and what is missing', async () => {
    // A fresh driver has put one document on file and nothing else.
    const fresh = await signup(t, 'driver');
    await t.http()
      .post('/v1/driver/documents')
      .set(bearer(fresh))
      .send({ type: 'driving_licence', expiresAt: '2030-01-01T00:00:00.000Z', storageKey: 'docs/x/licence.jpg' })
      .expect(201);

    const shelf = (await t.http().get('/v1/driver/documents').set(bearer(fresh)).expect(200)).body;
    expect(shelf.documents).toHaveLength(1);
    expect(shelf.documents[0]).toMatchObject({ type: 'driving_licence', status: 'pending', state: 'ok' });
    expect(shelf.missing).toEqual(expect.arrayContaining(REQUIRED_DOCUMENTS.filter((r) => r !== 'driving_licence')));

    // An expired document wears its badge.
    await t.http()
      .post('/v1/driver/documents')
      .set(bearer(fresh))
      .send({ type: 'national_id', expiresAt: '2020-01-01T00:00:00.000Z', storageKey: 'docs/x/id.jpg' })
      .expect(201);
    const updated = (await t.http().get('/v1/driver/documents').set(bearer(fresh)).expect(200)).body;
    expect(updated.documents.find((d: { type: string }) => d.type === 'national_id')).toMatchObject({ state: 'expired' });

    // The verified driver from earlier has the full shelf and nothing missing.
    const full = (await t.http().get('/v1/driver/documents').set(bearer(driver)).expect(200)).body;
    expect(full.missing).toEqual([]);
    expect(full.documents.filter((d: { status: string }) => d.status === 'verified')).toHaveLength(REQUIRED_DOCUMENTS.length);

    await t.http().get('/v1/driver/documents').set(bearer(pax)).expect(403);
  });

  it('flags a spoofed position to the safety desk — and never to the driver', async () => {
    const honest = await createDriver(t, { lat: -1.2925, lng: 36.8225 });
    const at = new Date().toISOString();
    const res = await t.http()
      .post('/v1/driver/locations')
      .set(bearer(driver))
      .send({ points: [{ lat: -1.2926, lng: 36.8226, at, speedMps: 5, isMock: true }] })
      .expect(202);
    // The driver is told what was accepted, never what was noticed.
    expect(res.body).not.toHaveProperty('mock');
    expect(res.body).not.toHaveProperty('flagged');
    expect(res.body.accepted).toBe(1);

    await t.http()
      .post('/v1/driver/locations')
      .set(bearer(honest))
      .send({ points: [{ lat: -1.2926, lng: 36.8226, at, speedMps: 5 }] })
      .expect(202);

    const flagged = (await t.db.query<{ mock: Date | null }>('select mock_locations_at as mock from drivers where user_id = $1', [driver.userId])).rows[0];
    const clean = (await t.db.query<{ mock: Date | null }>('select mock_locations_at as mock from drivers where user_id = $1', [honest.userId])).rows[0];
    expect(flagged?.mock).not.toBeNull();
    expect(clean?.mock).toBeNull();

    // The summary the driver reads stays silent about it.
    const me = (await t.http().get('/v1/driver/me').set(bearer(driver)).expect(200)).body;
    expect(JSON.stringify(me)).not.toContain('mock');

    // The safety desk sees it.
    const admin = await ensureAdmin(t);
    const desk = (await t.http().get('/v1/admin/drivers').set('Authorization', `Bearer ${admin}`).expect(200)).body.drivers;
    expect(desk.find((d: { user_id: string }) => d.user_id === driver.userId).mock_locations_at).not.toBeNull();
    expect(desk.find((d: { user_id: string }) => d.user_id === honest.userId).mock_locations_at).toBeNull();
    await t.db.query('update drivers set online = false where user_id = $1', [honest.userId]);
  });
});
