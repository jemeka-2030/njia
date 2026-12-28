import { createHmac } from 'node:crypto';
import { request as rawRequest } from 'node:http';
import { closeApp, createTestApp, freshSchema } from './app.js';
import { bearer, createDriver, getQuote, signup, type Session } from './helpers.js';

const ORIGIN = { lat: -1.2921, lng: 36.8219 };
const DEST = { lat: -1.31, lng: 36.86 };

async function completedTrip(t: Awaited<ReturnType<typeof createTestApp>>, pax: Session, driver: Session, method: 'cash' | 'mpesa') {
  const q = await getQuote(t, pax, ORIGIN, DEST);
  const tripId = (await t.http().post('/v1/trips').set(bearer(pax)).send({ quoteId: q.id, paymentMethod: method }).expect(201)).body.trip.id as string;
  await t.dispatch.tick();
  await t.http().post(`/v1/offers/${(await t.http().get('/v1/driver/offer').set(bearer(driver)).expect(200)).body.offer.offerId}/accept`).set(bearer(driver)).expect(200);
  await t.http().post(`/v1/trips/${tripId}/pickup`).set(bearer(driver)).expect(200);
  await t.http().post(`/v1/trips/${tripId}/arrive`).set(bearer(driver)).expect(200);
  await t.http().post(`/v1/trips/${tripId}/start`).set(bearer(driver)).send({ pin: t.trips.pinFor(tripId) }).expect(200);
  const done = await t.http().post(`/v1/trips/${tripId}/complete`).set(bearer(driver)).send({ distanceMeters: 7200, durationSeconds: 1200 }).expect(200);
  return { tripId, trip: done.body.trip };
}

const sign = (body: string) => createHmac('sha256', process.env.PAYMENT_WEBHOOK_SECRET!).update(body).digest('hex');


type App = Awaited<ReturnType<typeof createTestApp>>;
/**
 * Sends the exact bytes a provider would send, with Node's http client, so the
 * server's signature check operates on the same bytes we signed.
 */
const webhook = (t: App, obj: Record<string, unknown>, signature: string | null, path = '/v1/webhooks/payments/mock') => {
  const bytes = Buffer.from(JSON.stringify(obj), 'utf8');
  const u = new URL(t.url);
  return new Promise<{ status: number; body: Record<string, unknown> }>((resolve, reject) => {
    const headers: Record<string, string> = { 'content-type': 'application/json', 'content-length': String(bytes.length) };
    if (signature !== null) headers['x-njia-signature'] = signature;
    const req = rawRequest({ host: '127.0.0.1', port: u.port, method: 'POST', path, headers }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: body ? JSON.parse(body) : {} }));
    });
    req.on('error', reject);
    req.end(bytes);
  });
};
const signed = (obj: Record<string, unknown>) => sign(JSON.stringify(obj));
const expectStatus = (p: Promise<{ status: number; body: Record<string, unknown> }>, status: number) => p.then((r) => (r.status === status ? r.body : Promise.reject(new Error(`expected ${status}, got ${r.status}: ${JSON.stringify(r.body)}`))));

describe('payments — nothing is paid until a verified callback says so', () => {
  let t: App;
  let driver: Session;
  beforeAll(async () => {
    await freshSchema();
    t = await createTestApp();
    driver = await createDriver(t);
  });
  afterAll(() => closeApp(t));

  const lines = async () => (await t.db.query<{ account: string; d: string; c: string }>('select account, coalesce(sum(debit_minor),0)::text as d, coalesce(sum(credit_minor),0)::text as c from journal_lines group by account')).rows;
  const netByAccount = async () => Object.fromEntries((await lines()).map((l) => [l.account, Number(l.d) - Number(l.c)]));

  it('walks an M-Pesa trip: pending → verified callback → paid, with a balanced ledger', async () => {
    const pax = await signup(t, 'passenger');
    const { tripId, trip } = await completedTrip(t, pax, driver, 'mpesa');
    expect(trip.status).toBe('COMPLETED');
    expect(trip.paymentState).toBe('unpaid');
    // No ledger entry exists before the payment is verified.
    expect((await lines()).filter((l) => l.account.includes(driver.userId))).toHaveLength(0);

    const pay = await t.http().post(`/v1/trips/${tripId}/pay`).set(bearer(pax)).expect(201);
    expect(pay.body.status).toBe('pending');
    expect(pay.body.amountMinor).toBe(trip.finalBreakdown.totalMinor);
    expect((await t.http().get(`/v1/trips/${tripId}`).set(bearer(pax))).body.trip.paymentState).toBe('pending');
    const again = await t.http().post(`/v1/trips/${tripId}/pay`).set(bearer(pax)).expect(409);
    expect(again.body.error.code).toBe('ALREADY_PAID');

    const success = { providerTransactionId: `mock_${pay.body.intentId}`, status: 'SUCCESS' };
    await expectStatus(webhook(t, success, 'deadbeef'), 401); // wrong signature
    await expectStatus(webhook(t, success, null), 401); // unsigned
    await expectStatus(webhook(t, { ...success, status: 'SUCCESS ' }, signed(success)), 401); // bytes do not match the signature
    await expectStatus(webhook(t, success, signed(success), '/v1/webhooks/payments/unknown'), 404);
    await expectStatus(webhook(t, { status: 'SUCCESS' }, signed({ status: 'SUCCESS' })), 400); // well-signed but incomplete
    // Nothing above changed the trip.
    expect((await t.http().get(`/v1/trips/${tripId}`).set(bearer(pax))).body.trip.paymentState).toBe('pending');

    const ok = { body: await expectStatus(webhook(t, success, signed(success)), 200) };
    expect(ok.body).toEqual({ received: true, status: 'paid' });
    expect((await t.http().get(`/v1/trips/${tripId}`).set(bearer(pax))).body.trip.paymentState).toBe('paid');
    const summary = await t.http().get('/v1/driver/me').set(bearer(driver)).expect(200);
    expect(summary.body.wallet.payoutDueMinor).toBe(trip.settlement.driverNetMinor);

    const byAccount = await netByAccount();
    expect(byAccount.provider_clearing).toBe(trip.finalBreakdown.totalMinor);
    expect(byAccount.platform_revenue).toBe(-trip.settlement.platformFeeMinor);
    expect(byAccount[`driver_payable:${driver.userId}`]).toBe(-trip.settlement.driverNetMinor);
    const entries = async () => Number((await t.db.query<{ n: string }>('select count(*)::text as n from journal_entries')).rows[0].n);

    // The same callback again does the same nothing twice.
    const before = await entries();
    const dup = { body: await expectStatus(webhook(t, success, signed(success)), 200) };
    expect(dup.body).toEqual({ received: true, duplicate: true, status: 'paid' });
    expect(await entries()).toBe(before);
    const ev = await t.http().get(`/v1/trips/${tripId}/events`).set(bearer(pax)).expect(200);
    expect(ev.body.events.filter((e: { type: string }) => e.type === 'trip.payment_updated').map((e: { data: { state: string } }) => e.data.state)).toEqual(['pending', 'paid']);
  });

  it('a failed callback leaves the trip unpaid and lets the passenger try again', async () => {
    const pax = await signup(t, 'passenger');
    const { tripId } = await completedTrip(t, pax, driver, 'mpesa');
    const pay = await t.http().post(`/v1/trips/${tripId}/pay`).set(bearer(pax)).expect(201);
    const failed = { providerTransactionId: `mock_${pay.body.intentId}`, status: 'FAILED', failureReason: 'INSUFFICIENT_FUNDS' };
    const res = { body: await expectStatus(webhook(t, failed, signed(failed)), 200) };
    expect(res.body.status).toBe('failed');
    expect((await t.http().get(`/v1/trips/${tripId}`).set(bearer(pax))).body.trip.paymentState).toBe('failed');
    const retry = await t.http().post(`/v1/trips/${tripId}/pay`).set(bearer(pax)).expect(201);
    const success = { providerTransactionId: `mock_${retry.body.intentId}`, status: 'SUCCESS' };
    await expectStatus(webhook(t, success, signed(success)), 200);
    expect((await t.http().get(`/v1/trips/${tripId}`).set(bearer(pax))).body.trip.paymentState).toBe('paid');
    const trial = await t.db.query<{ net: string }>('select (sum(debit_minor) - sum(credit_minor))::text as net from journal_lines');
    expect(Number(trial.rows[0].net)).toBe(0);
  });

  it('refuses payment for a cash trip, an unfinished trip, or by a stranger', async () => {
    const pax = await signup(t, 'passenger');
    const { tripId } = await completedTrip(t, pax, driver, 'cash');
    const cash = await t.http().post(`/v1/trips/${tripId}/pay`).set(bearer(pax)).expect(409);
    expect(cash.body.error.code).toBe('NOT_MPESA_TRIP');
    const stranger = await signup(t, 'passenger');
    await t.http().post(`/v1/trips/${tripId}/pay`).set(bearer(stranger)).expect(403);
    const q = await getQuote(t, pax, ORIGIN, DEST);
    const open = (await t.http().post('/v1/trips').set(bearer(pax)).send({ quoteId: q.id, paymentMethod: 'mpesa' }).expect(201)).body.trip.id as string;
    const early = await t.http().post(`/v1/trips/${open}/pay`).set(bearer(pax)).expect(409);
    expect(early.body.error.code).toBe('TRIP_NOT_COMPLETED');
    await t.http().post(`/v1/trips/${open}/cancel`).set(bearer(pax)).expect(200);
  });
});
