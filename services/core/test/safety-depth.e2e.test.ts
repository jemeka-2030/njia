import { closeApp, createTestApp, freshSchema, type TestApp } from './app.js';
import { bearer, createDriver, ensureAdmin, getQuote, signup, type Session } from './helpers.js';

/** A trip that is accepted and underway — the state a driver is actually in
 *  when they decide they do not feel safe. */
async function liveTrip(t: TestApp, pax: Session, driver: Session): Promise<string> {
  const q = await getQuote(t, pax);
  const tripId = (await t.http().post('/v1/trips').set(bearer(pax)).send({ quoteId: q.id, paymentMethod: 'cash' }).expect(201)).body.trip.id as string;
  await t.dispatch.tick();
  const offer = (await t.http().get('/v1/driver/offer').set(bearer(driver)).expect(200)).body.offer;
  await t.http().post(`/v1/offers/${offer.offerId}/accept`).set(bearer(driver)).expect(200);
  await t.http().post(`/v1/trips/${tripId}/pickup`).set(bearer(driver)).expect(200);
  return tripId;
}

describe('the safety depth — staged destinations, the fare-lock report, the ladder and NTSA', () => {
  let t: TestApp;
  let pax: Session;
  let driver: Session;
  let admin: string;

  beforeAll(async () => {
    await freshSchema();
    t = await createTestApp();
    pax = await signup(t, 'passenger');
    driver = await createDriver(t, { lat: -1.2925, lng: 36.8225 });
    admin = await ensureAdmin(t);
  });
  afterAll(() => closeApp(t));

  afterEach(async () => {
    await t.db.query('update drivers set active_trip_id = null');
  });

  it('masks the destination from the driver until the pickup PIN', async () => {
    const q = await getQuote(t, pax);
    const tripId = (await t.http().post('/v1/trips').set(bearer(pax)).send({ quoteId: q.id, paymentMethod: 'cash' }).expect(201)).body.trip.id as string;
    await t.dispatch.tick();
    const offer = (await t.http().get('/v1/driver/offer').set(bearer(driver)).expect(200)).body.offer;
    // The offer names the zone, never the address — by design.
    expect(offer.destinationZone).toBeTruthy();
    expect(offer.pickup).toBeTruthy();
    const accepted = (await t.http().post(`/v1/offers/${offer.offerId}/accept`).set(bearer(driver)).expect(200)).body.trip;
    expect(accepted.destinationMasked).toBe(true);
    expect(accepted.destination.lat).toBe(0);
    expect(accepted.destination.name ?? null).toBeNull();
    expect(accepted.stops).toEqual([]);

    // The driver's own read of the trip is masked too — not just the accept.
    const mine = (await t.http().get(`/v1/trips/${tripId}`).set(bearer(driver)).expect(200)).body.trip;
    expect(mine.destinationMasked).toBe(true);
    expect(mine.destination.name ?? null).toBeNull();

    // The passenger always sees their own destination in full.
    const hers = (await t.http().get(`/v1/trips/${tripId}`).set(bearer(pax)).expect(200)).body.trip;
    expect(hers.destinationMasked ?? false).toBe(false);
    expect(hers.destination.name).toBeTruthy();

    await t.http().post(`/v1/trips/${tripId}/pickup`).set(bearer(driver)).expect(200);
    const arrived = (await t.http().get(`/v1/trips/${tripId}`).set(bearer(driver)).expect(200)).body.trip;
    expect(arrived.destinationMasked).toBe(true);

    // The PIN starts the meter — and the reveal.
    await t.http().post(`/v1/trips/${tripId}/arrive`).set(bearer(driver)).expect(200);
    await t.http().post(`/v1/trips/${tripId}/start`).set(bearer(driver)).send({ pin: t.trips.pinFor(tripId) }).expect(200);
    const started = (await t.http().get(`/v1/trips/${tripId}`).set(bearer(driver)).expect(200)).body.trip;
    expect(started.destinationMasked).toBe(false);
    expect(started.destination.name).toBeTruthy();
    expect(started.destination.lat).not.toBe(0);

    await t.http().post(`/v1/trips/${tripId}/complete`).set(bearer(driver)).send({ distanceMeters: 7500, durationSeconds: 1500 }).expect(200);
  });

  it('keeps the fare-lock promise after the ride: the delta report travels with the receipt', async () => {
    const q = await getQuote(t, pax);
    const tripId = (await t.http().post('/v1/trips').set(bearer(pax)).send({ quoteId: q.id, paymentMethod: 'cash' }).expect(201)).body.trip.id as string;
    await t.dispatch.tick();
    const offer = (await t.http().get('/v1/driver/offer').set(bearer(driver)).expect(200)).body.offer;
    await t.http().post(`/v1/offers/${offer.offerId}/accept`).set(bearer(driver)).expect(200);
    await t.http().post(`/v1/trips/${tripId}/pickup`).set(bearer(driver)).expect(200);
    await t.http().post(`/v1/trips/${tripId}/arrive`).set(bearer(driver)).expect(200);
    await t.http().post(`/v1/trips/${tripId}/start`).set(bearer(driver)).send({ pin: t.trips.pinFor(tripId) }).expect(200);
    // A much longer ride than the quote: the receipt must say why, line by line.
    const done = await t.http().post(`/v1/trips/${tripId}/complete`).set(bearer(driver)).send({ distanceMeters: 42000, durationSeconds: 5400 }).expect(200);
    expect(done.body.fareChange.requiresExplanation).toBe(true);
    expect(done.body.fareChange.deltaMinor).toBeGreaterThan(0);
    expect(done.body.fareChange.lines.length).toBeGreaterThan(0);

    const receipt = (await t.http().get(`/v1/trips/${tripId}`).set(bearer(pax)).expect(200)).body.trip;
    expect(receipt.fareChange).toMatchObject({ requiresExplanation: true });
    expect(receipt.fareChange.quotedMinor).toBeGreaterThan(0);
    expect(receipt.fareChange.actualMinor).toBe(receipt.finalBreakdown.totalMinor);
    expect(receipt.fareChange.lines.some((l: { deltaMinor: number }) => l.deltaMinor > 0)).toBe(true);
  });

  it('gives the driver a discreet alert that changes nothing on their screen', async () => {
    const tripId = await liveTrip(t, pax, driver);

    const alert = await t.http().post(`/v1/trips/${tripId}/driver-safety`).set(bearer(driver)).expect(201);
    expect(alert.body).toMatchObject({ tripId, trigger: 'driver_unsafe', status: 'open' });
    expect(alert.body.snapshot.driver).toBeTruthy();

    // The response says nothing about the driver's own screen state: the
    // only fields are the incident's. Repeated triggers join the alert.
    const again = await t.http().post(`/v1/trips/${tripId}/driver-safety`).set(bearer(driver)).expect(201);
    expect(again.body.incidentId).toBe(alert.body.incidentId);

    // The passenger has no such button; a stranger neither.
    await t.http().post(`/v1/trips/${tripId}/driver-safety`).set(bearer(pax)).expect(403);
    const other = await signup(t, 'driver');
    await t.http().post(`/v1/trips/${tripId}/driver-safety`).set(bearer(other)).expect(403);

    // The response centre sees it in the queue like any alert.
    const queue = (await t.http().get('/v1/incidents').set('Authorization', `Bearer ${admin}`).expect(200)).body;
    expect(queue.incidents.some((i: { incidentId: string; trigger: string }) => i.incidentId === alert.body.incidentId && i.trigger === 'driver_unsafe')).toBe(true);

    await t.http().post(`/v1/incidents/${alert.body.incidentId}/resolve`).set('Authorization', `Bearer ${admin}`).send({ code: 'RESOLVED_SAFELY', notes: 'Response centre called the driver.' }).expect(200);

    await t.http().post(`/v1/trips/${tripId}/arrive`).set(bearer(driver)).expect(200);
    await t.http().post(`/v1/trips/${tripId}/start`).set(bearer(driver)).send({ pin: t.trips.pinFor(tripId) }).expect(200);
    await t.http().post(`/v1/trips/${tripId}/complete`).set(bearer(driver)).send({ distanceMeters: 3000, durationSeconds: 600 }).expect(200);
  });

  it('walks the escalation ladder while nobody answers, and NTSA export carries the clock', async () => {
    const tripId = await liveTrip(t, pax, driver);

    // The passenger's SOS opens the alert.
    const sos = await t.http().post(`/v1/trips/${tripId}/sos`).set(bearer(pax)).expect(201);
    const incidentId = sos.body.incidentId as string;

    // Within the SLA: the response agent owns it.
    const fresh = (await t.http().get('/v1/incidents').set('Authorization', `Bearer ${admin}`).expect(200)).body.incidents.find((i: { incidentId: string }) => i.incidentId === incidentId);
    expect(fresh.escalationLevel).toBe(1);
    expect(fresh.escalatedAt).toBeNull();

    // The clock runs past the SLA with nobody looking: the lead is called.
    await t.db.query('update incidents set opened_at = now() - make_interval(secs => 100) where id = $1', [incidentId]);
    const breached = (await t.http().get('/v1/incidents').set('Authorization', `Bearer ${admin}`).expect(200)).body.incidents.find((i: { incidentId: string }) => i.incidentId === incidentId);
    expect(breached.escalatedAt).not.toBeNull();
    expect(breached.escalationLevel).toBe(2);
    expect(breached.escalationTo).toBe('incident lead');
    const escalations = (await t.db.query<{ n: string }>("select count(*)::text as n from audit_log where action = 'incident.escalate' and subject_id = $1", [incidentId])).rows;
    expect(Number(escalations[0].n)).toBe(1);

    // Still unanswered at twice the SLA: the ops manager and emergency services.
    await t.db.query('update incidents set opened_at = now() - make_interval(secs => 300) where id = $1', [incidentId]);
    const critical = (await t.http().get('/v1/incidents').set('Authorization', `Bearer ${admin}`).expect(200)).body.incidents.find((i: { incidentId: string }) => i.incidentId === incidentId);
    expect(critical.escalationLevel).toBe(3);
    expect(critical.escalationTo).toContain('emergency services');

    // An emergency resolution makes the NTSA report an obligation.
    await t.http().post(`/v1/incidents/${incidentId}/resolve`).set('Authorization', `Bearer ${admin}`).send({ code: 'ESCALATED_EMERGENCY', notes: 'Driver rerouted; passenger safe.' }).expect(200);
    const resolved = (await t.http().get('/v1/incidents?status=resolved').set('Authorization', `Bearer ${admin}`).expect(200)).body.incidents.find((i: { incidentId: string }) => i.incidentId === incidentId);
    expect(resolved.ntsaReportable).toBe(true);
    expect(resolved.escalationLevel).toBeNull(); // the ladder stops once closed

    // The export: snapshot, timeline, the 24-hour deadline stated.
    const report = (await t.http().get(`/v1/incidents/${incidentId}/ntsa-report`).set('Authorization', `Bearer ${admin}`).expect(200)).body;
    expect(report.reportId).toBe(`ntsa_${incidentId}`);
    expect(report.snapshot.trip.id).toBe(tripId);
    expect(report.timeline.length).toBeGreaterThan(3);
    expect(report.reportingDeadline24h).toBeTruthy();
    expect(report.exportedWithinDeadline).toBe(true);
    expect(report.reportingObligation).toContain('NTSA');
    const exportAudits = (await t.db.query<{ n: string }>("select count(*)::text as n from audit_log where action = 'incident.ntsa_export' and subject_id = $1", [incidentId])).rows;
    expect(Number(exportAudits[0].n)).toBe(1);

    // The passenger never exports accident reports.
    await t.http().get(`/v1/incidents/${incidentId}/ntsa-report`).set(bearer(pax)).expect(403);

    // A calm resolution is not an accident: no obligation, still exportable.
    const calmPax = await signup(t, 'passenger');
    const calmDriver = await createDriver(t, { lat: -1.2925, lng: 36.8225 });
    const trip2 = await liveTrip(t, calmPax, calmDriver);
    const calm = (await t.http().post(`/v1/trips/${trip2}/sos`).set(bearer(calmPax)).expect(201)).body;
    await t.http().post(`/v1/incidents/${calm.incidentId}/resolve`).set('Authorization', `Bearer ${admin}`).send({ code: 'FALSE_ALARM' }).expect(200);
    const calmRow = (await t.http().get('/v1/incidents?status=resolved').set('Authorization', `Bearer ${admin}`).expect(200)).body.incidents.find((i: { incidentId: string }) => i.incidentId === calm.incidentId);
    expect(calmRow.ntsaReportable).toBe(false);
  });
});
