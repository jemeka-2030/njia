import { closeApp, createTestApp, freshSchema } from './app.js';
import { bearer, createDriver, ensureAdmin, getQuote, nextPhone, signup, sleep, type Session } from './helpers.js';
import { TokensService } from '../src/auth/tokens.service.js';
import { newId } from '../src/common/ids.js';
import { eventSchemas } from '@njia/contracts';

const ORIGIN = { lat: -1.2921, lng: 36.8219 };
const DEST = { lat: -1.31, lng: 36.86 };

type App = Awaited<ReturnType<typeof createTestApp>>;

/** A staff token for a role, minted directly like the tests mint admin. */
async function staffToken(t: App, role: 'support' | 'safety' | 'finance'): Promise<{ token: string; userId: string }> {
  const userId = newId('user');
  await t.db.query('insert into users (id, phone, role) values ($1, $2, $3)', [userId, nextPhone(), role]);
  return { token: t.app.get(TokensService).access(userId, role, undefined), userId };
}

/** Books a trip, accepts it as the driver, and starts it — a trip in progress. */
async function inProgressTrip(t: App, driver: Session): Promise<{ tripId: string; pax: Session }> {
  const pax = await signup(t, 'passenger');
  const q = await getQuote(t, pax, ORIGIN, DEST);
  const tripId = (await t.http().post('/v1/trips').set(bearer(pax)).send({ quoteId: q.id, paymentMethod: 'cash' }).expect(201)).body.trip.id as string;
  await t.dispatch.tick();
  const offer = (await t.http().get('/v1/driver/offer').set(bearer(driver)).expect(200)).body.offer;
  await t.http().post(`/v1/offers/${offer.offerId}/accept`).set(bearer(driver)).expect(200);
  await t.http().post(`/v1/trips/${tripId}/pickup`).set(bearer(driver)).expect(200);
  await t.http().post(`/v1/trips/${tripId}/arrive`).set(bearer(driver)).expect(200);
  await t.http().post(`/v1/trips/${tripId}/start`).set(bearer(driver)).send({ pin: t.trips.pinFor(tripId) }).expect(200);
  return { tripId, pax };
}

/** Frees the driver for the next trip (a busy driver is offered nothing). */
async function finishTrip(t: App, driver: Session, tripId: string): Promise<void> {
  await t.http().post(`/v1/trips/${tripId}/complete`).set(bearer(driver)).send({ distanceMeters: 3000, durationSeconds: 600 }).expect(200);
}

describe('incidents — an SOS is frozen evidence with an SLA clock', () => {
  let t: App;
  let driver: Session;
  let support: { token: string; userId: string };
  let safety: { token: string; userId: string };

  beforeAll(async () => {
    await freshSchema();
    t = await createTestApp({ INCIDENT_SLA_SECONDS: '1' });
    driver = await createDriver(t);
    await t.db.query("update drivers set plate = 'KDA 123X' where user_id = $1", [driver.userId]);
    void ensureAdmin;
    support = await staffToken(t, 'support');
    safety = await staffToken(t, 'safety');
  });
  afterAll(() => closeApp(t));

  it('raises an SOS on a live trip, with the driver, vehicle and location in the snapshot', async () => {
    const { tripId, pax } = await inProgressTrip(t, driver);
    const sos = await t.http().post(`/v1/trips/${tripId}/sos`).set(bearer(pax)).expect(201);
    expect(sos.body).toMatchObject({ tripId, status: 'open', trigger: 'passenger_sos', slaSeconds: 1, slaBreached: false });
    expect(sos.body.snapshot.driver).toMatchObject({ id: driver.userId, plate: 'KDA 123X' });
    expect(sos.body.snapshot.driver.phone).toMatch(/^\+254/);
    expect(sos.body.snapshot.driver.lastLocation).toMatchObject({ lat: -1.2921, lng: 36.8219 });
    expect(sos.body.snapshot.trip.status).toBe('IN_PROGRESS');
    expect(sos.body.snapshot.passenger.id).toBe(pax.userId);

    // The event is published in the contract's shape.
    const row = (await t.db.query<{ topic: string; payload: unknown }>("select topic, payload from outbox where topic = 'incident.event' order by id desc limit 1")).rows[0];
    const parsed = eventSchemas['incident.event'].safeParse(row.payload);
    if (!parsed.success) throw new Error(`incident.event does not match the contract: ${JSON.stringify(parsed.error.issues)}`);
    expect(parsed.data).toMatchObject({ type: 'incident.opened', tripId, status: 'open' });

    // Repeated taps join the open alert — one incident, not a queue of duplicates.
    const again = await t.http().post(`/v1/trips/${tripId}/sos`).set(bearer(pax)).expect(201);
    expect(again.body.incidentId).toBe(sos.body.incidentId);
    expect(Number((await t.db.query<{ n: string }>('select count(*)::text as n from incidents')).rows[0].n)).toBe(1);
    await finishTrip(t, driver, tripId);
  });

  it('refuses an SOS from a stranger, and on a finished trip', async () => {
    const { tripId, pax } = await inProgressTrip(t, driver);
    const stranger = await signup(t, 'passenger');
    const nosy = await t.http().post(`/v1/trips/${tripId}/sos`).set(bearer(stranger)).expect(403);
    expect(nosy.body.error.code).toBe('NOT_PARTICIPANT');
    await finishTrip(t, driver, tripId);
    const late = await t.http().post(`/v1/trips/${tripId}/sos`).set(bearer(pax)).expect(409);
    expect(late.body.error.code).toBe('TRIP_NOT_LIVE');
  });

  it('a support operator acknowledges within the SLA, and it is audited', async () => {
    const { tripId, pax } = await inProgressTrip(t, driver);
    const sos = await t.http().post(`/v1/trips/${tripId}/sos`).set(bearer(pax)).expect(201);
    // Staff only: passengers and drivers cannot work the queue.
    await t.http().get('/v1/incidents').set(bearer(pax)).expect(403);
    await t.http().get('/v1/incidents').set(bearer(driver)).expect(403);
    const ack = await t.http().post(`/v1/incidents/${sos.body.incidentId}/acknowledge`).set('Authorization', `Bearer ${support.token}`).expect(200);
    expect(ack.body).toMatchObject({ status: 'acknowledged', acknowledgedBy: support.userId });
    expect(ack.body.firstResponseAt).toBeTruthy();
    expect((await t.db.query<{ n: string }>('select count(*)::text as n from audit_log where action = $1 and subject_id = $2', ['incident.acknowledge', sos.body.incidentId])).rows[0].n).toBe('1');
    // Picking it up twice is refused.
    await t.http().post(`/v1/incidents/${sos.body.incidentId}/acknowledge`).set('Authorization', `Bearer ${safety.token}`).expect(409);
    await finishTrip(t, driver, tripId);
  });

  it('resolves with an honest code, marking the first response if nobody looked', async () => {
    const { tripId, pax } = await inProgressTrip(t, driver);
    const sos = await t.http().post(`/v1/trips/${tripId}/sos`).set(bearer(pax)).expect(201);
    const resolve = await t.http().post(`/v1/incidents/${sos.body.incidentId}/resolve`).set('Authorization', `Bearer ${safety.token}`).send({ code: 'ESCALATED_EMERGENCY', notes: 'Police notified, passenger safe' }).expect(200);
    expect(resolve.body).toMatchObject({ status: 'resolved', resolutionCode: 'ESCALATED_EMERGENCY', resolvedBy: safety.userId });
    expect(resolve.body.firstResponseAt).toBeTruthy();
    await t.http().post(`/v1/incidents/${sos.body.incidentId}/resolve`).set('Authorization', `Bearer ${safety.token}`).send({ code: 'FALSE_ALARM' }).expect(409);
    await t.http().post(`/v1/incidents/${sos.body.incidentId}/acknowledge`).set('Authorization', `Bearer ${support.token}`).expect(409);
    await finishTrip(t, driver, tripId);
    // A bad code is a 400.
    const { tripId: t2, pax: pax2 } = await inProgressTrip(t, driver);
    const sos2 = await t.http().post(`/v1/trips/${t2}/sos`).set(bearer(pax2)).expect(201);
    await t.http().post(`/v1/incidents/${sos2.body.incidentId}/resolve`).set('Authorization', `Bearer ${support.token}`).send({ code: 'NOPE' }).expect(400);
    await finishTrip(t, driver, t2);
  });

  it('queues the oldest open alert first and flags SLA breaches', async () => {
    // Two open incidents on two live trips, one aged past the SLA (1 s here).
    const secondDriver = await createDriver(t);
    const a = await inProgressTrip(t, driver);
    const sosA = await t.http().post(`/v1/trips/${a.tripId}/sos`).set(bearer(a.pax)).expect(201);
    await sleep(2600); // comfortably past the 1-second SLA even on a slow runner
    const b = await inProgressTrip(t, secondDriver);
    await t.http().post(`/v1/trips/${b.tripId}/sos`).set(bearer(b.pax)).expect(201);

    const queue = await t.http().get('/v1/incidents').set('Authorization', `Bearer ${support.token}`).expect(200);
    expect(queue.body.liveCount).toBeGreaterThanOrEqual(2);
    const ids: string[] = queue.body.incidents.map((i: { incidentId: string }) => i.incidentId);
    const idxA = ids.indexOf(sosA.body.incidentId);
    const idxB = ids.indexOf(queue.body.incidents.find((i: { tripId: string }) => i.tripId === b.tripId).incidentId);
    expect(idxA).toBeGreaterThanOrEqual(0);
    expect(idxB).toBeGreaterThanOrEqual(0);
    expect(idxA).toBeLessThan(idxB); // the older alert comes first
    expect(queue.body.incidents[idxA].slaBreached).toBe(true); // aged past the 1-second SLA
    expect(queue.body.incidents[idxB].slaBreached).toBe(false);

    // The status filter narrows the room.
    const resolvedOnly = await t.http().get('/v1/incidents?status=resolved').set('Authorization', `Bearer ${support.token}`).expect(200);
    expect(resolvedOnly.body.incidents.every((i: { status: string }) => i.status === 'resolved')).toBe(true);
  });
});
