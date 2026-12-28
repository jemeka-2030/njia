import { closeApp, createTestApp, freshSchema } from './app.js';
import { bearer, createDriver, getQuote, signup, sleep, type Session } from './helpers.js';

const AT_PICKUP = { lat: -1.2921, lng: 36.8219 };
const NEARBY = { lat: -1.2925, lng: 36.8225 };
const DEST = { lat: -1.31, lng: 36.86 };

async function book(t: Awaited<ReturnType<typeof createTestApp>>, pax: Session) {
  const q = await getQuote(t, pax, AT_PICKUP, DEST);
  const res = await t.http().post('/v1/trips').set(bearer(pax)).send({ quoteId: q.id, paymentMethod: 'cash' }).expect(201);
  return res.body.trip.id as string;
}

describe('dispatch — never two trips on one driver, never an ineligible driver', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  beforeAll(async () => {
    await freshSchema();
    // A short but real offer TTL so expiry can be exercised without tampering with the round.
    t = await createTestApp({ DISPATCH_TTL_MS: '1500' });
  });
  afterAll(() => closeApp(t));

  it('offers two trips to two drivers and honestly reports three as unserved', async () => {
    const a = await createDriver(t, { lat: NEARBY.lat + 0.001, lng: NEARBY.lng });
    const b = await createDriver(t, { lat: NEARBY.lat - 0.002, lng: NEARBY.lng + 0.001 });
    const pax = await Promise.all([signup(t, 'passenger'), signup(t, 'passenger'), signup(t, 'passenger'), signup(t, 'passenger'), signup(t, 'passenger')]);
    const trips = await Promise.all(pax.map((p) => book(t, p)));
    await t.dispatch.tick();
    const statuses = async () => (await t.db.query<{ id: string; status: string }>('select id, status from trips where id = any($1::text[])', [trips])).rows.map((r) => r.status);
    const afterFirstTick = await statuses();
    expect(afterFirstTick.filter((s) => s === 'OFFERED').length).toBe(2);
    // The other three cannot be served while both drivers hold offers: told so immediately.
    expect(afterFirstTick.filter((s) => s === 'NO_DRIVER').length).toBe(3);
    // Both drivers accept concurrently.
    const results = await Promise.all([a, b].map((d) => t.http().get('/v1/driver/offer').set(bearer(d)).then((r) => t.http().post(`/v1/offers/${r.body.offer.offerId}/accept`).set(bearer(d)))));
    expect(results.map((r) => r.status).sort()).toEqual([200, 200]);
    const final = await statuses();
    expect(final.filter((s) => s === 'DRIVER_ASSIGNED').length).toBe(2);
    expect(final.filter((s) => s === 'NO_DRIVER').length).toBe(3);
    const active = await t.db.query<{ n: string }>("select count(*)::text as n from trips where status in ('DRIVER_ASSIGNED', 'DRIVER_EN_ROUTE', 'DRIVER_ARRIVED', 'IN_PROGRESS')");
    expect(active.rows[0].n).toBe('2');
  });

  it('a driver holds at most one open offer; a double-tapped accept wins once', async () => {
    const d = await createDriver(t, { lat: NEARBY.lat, lng: NEARBY.lng + 0.004 });
    const [p1, p2] = await Promise.all([signup(t, 'passenger'), signup(t, 'passenger')]);
    await Promise.all([book(t, p1), book(t, p2)]);
    await Promise.all([t.dispatch.tick(), t.dispatch.tick()]);
    const open = await t.db.query<{ id: string; trip_id: string }>('select id, trip_id from offers where driver_id = $1 and outcome is null', [d.userId]);
    expect(open.rows.length).toBe(1);
    // The database refuses a second open offer for the same driver, whatever the application does.
    await expect(
      t.db.query("insert into offers (id, trip_id, driver_id, round_index, offered_at, expires_at) values ('trip_forced.o9', $1, $2, 0, now(), now() + interval '1 minute')", [open.rows[0].trip_id, d.userId]),
    ).rejects.toThrow(/offers_one_open_per_driver/);
    const openId = (await t.db.query<{ id: string }>('select id from offers where driver_id = $1 and outcome is null', [d.userId])).rows[0].id;
    const attempts = await Promise.all([1, 2].map(() => t.http().post(`/v1/offers/${openId}/accept`).set(bearer(d))));
    expect(attempts.filter((r) => r.status === 200).length).toBe(1);
    expect(attempts.filter((r) => r.status === 409).length).toBe(1);
    const assigned = await t.db.query<{ n: string }>("select count(*)::text as n from trips where driver_id = $1 and status in ('DRIVER_ASSIGNED', 'DRIVER_EN_ROUTE', 'DRIVER_ARRIVED', 'IN_PROGRESS')", [d.userId]);
    expect(assigned.rows[0].n).toBe('1');
    // And the database refuses a second active trip for the same driver.
    await expect(
      t.db.query("insert into trips (id, passenger_id, driver_id, status, trip_class, pickup, destination, stops, quote_id, quoted_minor, payment_method, created_at, updated_at) values ('trip_force_x', $1, $2, 'DRIVER_ASSIGNED', 'tatu', '{}', '{}', '[]', (select quote_id from trips where driver_id = $2 limit 1), 1, 'cash', now(), now())", [p1.userId, d.userId]),
    ).rejects.toThrow(/trips_one_active_per_driver/);
  });

  it('never offers to offline, expired, rest-locked, stale, unverified or busy drivers — and says why', async () => {
    await t.db.query('update drivers set online = false');
    const offline = await createDriver(t, { lat: NEARBY.lat, lng: NEARBY.lng, online: false });
    const expired = await createDriver(t, { lat: NEARBY.lat, lng: NEARBY.lng + 0.0005 });
    await t.db.query("update driver_documents set expires_at = now() - interval '1 day' where driver_id = $1 and type = 'psv_badge'", [expired.userId]);
    const locked = await createDriver(t, { lat: NEARBY.lat, lng: NEARBY.lng + 0.001 });
    await t.db.query("update drivers set rest_locked_until = now() + interval '2 hours' where user_id = $1", [locked.userId]);
    const stale = await createDriver(t, { lat: NEARBY.lat, lng: NEARBY.lng + 0.0015 });
    await t.db.query("update drivers set location_at = now() - interval '5 minutes' where user_id = $1", [stale.userId]);
    const unverified = await signup(t, 'driver');
    await t.db.query("update drivers set online = true, lat = $2, lng = $3, location_at = now() where user_id = $1", [unverified.userId, NEARBY.lat, NEARBY.lng + 0.002]);
    const eligible = await createDriver(t, { lat: NEARBY.lat, lng: NEARBY.lng + 0.0025 });
    const pax = await signup(t, 'passenger');
    const tripId = await book(t, pax);
    await t.dispatch.tick();
    const offered = await t.db.query<{ driver_id: string }>('select driver_id from offers where trip_id = $1', [tripId]);
    expect(offered.rows.map((o) => o.driver_id)).toEqual([eligible.userId]);
    for (const d of [offline, expired, locked, stale, unverified]) {
      expect((await t.http().get('/v1/driver/offer').set(bearer(d))).body.offer).toBeNull();
    }
    const audit = await t.db.query<{ payload: { excluded: Array<{ driverId: string; reason: string }> } }>("select payload from outbox where topic = 'dispatch.decision' and (payload->>'tripId') = $1", [tripId]);
    const reasons = Object.fromEntries(audit.rows[0].payload.excluded.map((e) => [e.driverId, e.reason]));
    expect(reasons[expired.userId]).toMatch(/^DOCUMENT_EXPIRED/);
    // unverified, offline, rest-locked and stale drivers are all removed by the SQL pre-filter, before the audit stage.
    expect(reasons[unverified.userId]).toBeUndefined();
    // A second trip booked while the first offer is open must not go to the busy driver.
    const other = await signup(t, 'passenger');
    const second = await book(t, other);
    await t.dispatch.tick();
    expect((await t.db.query('select 1 from offers where trip_id = $1 and driver_id = $2', [second, eligible.userId])).rowCount).toBe(0);
    // Nobody else qualifies, so the second passenger is told right away rather than left waiting.
    expect((await t.http().get(`/v1/trips/${second}`).set(bearer(other))).body.trip.status).toBe('NO_DRIVER');
    await t.http().post(`/v1/offers/${(await t.http().get('/v1/driver/offer').set(bearer(eligible)).expect(200)).body.offer.offerId}/decline`).set(bearer(eligible)).expect(200);
    await t.dispatch.tick();
    expect((await t.http().get(`/v1/trips/${tripId}`).set(bearer(pax))).body.trip.status).toBe('NO_DRIVER');
    await t.dispatch.tick();
    expect((await t.http().get(`/v1/trips/${second}`).set(bearer(other))).body.trip.status).toBe('NO_DRIVER');
  });

  it('a decline passes the trip down the ranked list; an expired offer does too', async () => {
    await t.db.query('update drivers set online = false');
    const close = await createDriver(t, { lat: NEARBY.lat + 0.0002, lng: NEARBY.lng });
    const next = await createDriver(t, { lat: NEARBY.lat + 0.004, lng: NEARBY.lng });
    const pax = await signup(t, 'passenger');
    const tripId = await book(t, pax);
    await t.dispatch.tick();
    const first = (await t.http().get('/v1/driver/offer').set(bearer(close)).expect(200)).body.offer;
    expect(first.reasons[0]).toBe('closest');
    await t.http().post(`/v1/offers/${first.offerId}/decline`).set(bearer(close)).expect(200);
    const second = (await t.http().get('/v1/driver/offer').set(bearer(next)).expect(200)).body.offer;
    expect(second.tripId).toBe(tripId);
    expect(second.offerId.endsWith('o1')).toBe(true);
    expect((await t.http().post(`/v1/offers/${first.offerId}/accept`).set(bearer(close))).status).toBe(409);
    // Let the second offer lapse naturally; the chain is exhausted.
    await sleep(1600);
    await t.dispatch.tick();
    expect((await t.http().get(`/v1/trips/${tripId}`).set(bearer(pax))).body.trip.status).toBe('NO_DRIVER');
    await t.http().post(`/v1/trips/${tripId}/retry`).set(bearer(pax)).expect(200);
    await t.dispatch.tick();
    const third = (await t.http().get('/v1/driver/offer').set(bearer(close)).expect(200)).body.offer;
    expect(third.tripId).toBe(tripId);
    expect(third.offerId).not.toBe(first.offerId);
  });

  it('concurrent scheduler ticks never double-offer a trip', async () => {
    await t.db.query("update drivers set online = false where user_id in (select user_id from offers where outcome is null)");
    const d = await createDriver(t, { lat: NEARBY.lat, lng: NEARBY.lng + 0.006 });
    const pax = await signup(t, 'passenger');
    const tripId = await book(t, pax);
    await Promise.all([t.dispatch.tick(), t.dispatch.tick(), t.dispatch.tick()]);
    const open = await t.db.query<{ n: string }>("select count(*)::text as n from offers where trip_id = $1 and outcome is null", [tripId]);
    expect(open.rows[0].n).toBe('1');
    const accepted = await t.http().post(`/v1/offers/${(await t.http().get('/v1/driver/offer').set(bearer(d)).expect(200)).body.offer.offerId}/accept`).set(bearer(d)).expect(200);
    expect(accepted.body.trip.status).toBe('DRIVER_ASSIGNED');
    const events = await t.db.query<{ n: string }>("select count(*)::text as n from trip_events where trip_id = $1 and type = 'trip.offered'", [tripId]);
    expect(events.rows[0].n).toBe('1');
  });
});
