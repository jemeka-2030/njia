import { createHmac } from 'node:crypto';
import { request as rawRequest } from 'node:http';
import { closeApp, createTestApp, freshSchema } from './app.js';
import { bearer, createDriver, ensureAdmin, getQuote, nextPhone, signup, type Session } from './helpers.js';
import { TokensService } from '../src/auth/tokens.service.js';
import { newId } from '../src/common/ids.js';

const ORIGIN = { lat: -1.2921, lng: 36.8219 };
const DEST = { lat: -1.31, lng: 36.86 };

type App = Awaited<ReturnType<typeof createTestApp>>;

async function completedTrip(t: App, pax: Session, driver: Session, method: 'cash' | 'mpesa') {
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

const webhook = (t: App, body: string, signature: string, path = '/v1/webhooks/payments/mock') => {
  const bytes = Buffer.from(body, 'utf8');
  const u = new URL(t.url);
  return new Promise<{ status: number; body: Record<string, unknown> }>((resolve, reject) => {
    const req = rawRequest({ host: '127.0.0.1', port: u.port, method: 'POST', path, headers: { 'content-type': 'application/json', 'content-length': String(bytes.length), 'x-njia-signature': signature } }, (res) => {
      let raw = '';
      res.on('data', (c) => (raw += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: raw ? JSON.parse(raw) : {} }));
    });
    req.on('error', reject);
    req.end(bytes);
  });
};

const auditRows = (t: App, action: string) => t.db.query<{ id: string; actor_id: string | null; actor_role: string | null; action: string; subject_type: string; subject_id: string; detail: Record<string, unknown> }>('select * from audit_log where action = $1 order by id', [action]);

describe('the money desk — refunds, payouts and the audit log', () => {
  let t: App;
  let driver: Session;
  let money: Session;
  let admin: string;

  beforeAll(async () => {
    await freshSchema();
    t = await createTestApp();
    driver = await createDriver(t);
    admin = await ensureAdmin(t);
  });
  afterAll(() => closeApp(t));

  const trialBalance = async () => Number((await t.db.query<{ n: string }>('select (sum(debit_minor) - sum(credit_minor))::text as n from journal_lines')).rows[0].n);

  it('refunds a paid M-Pesa trip: money is taken back, the trip says refunded, the action is audited', async () => {
    const pax = await signup(t, 'passenger');
    const { tripId, trip } = await completedTrip(t, pax, driver, 'mpesa');
    const pay = await t.http().post(`/v1/trips/${tripId}/pay`).set(bearer(pax)).expect(201);
    const success = { providerTransactionId: `mock_${pay.body.intentId}`, status: 'SUCCESS' };
    await webhook(t, JSON.stringify(success), sign(JSON.stringify(success)));

    const refund = await t.http().post('/v1/admin/refunds').set('Authorization', `Bearer ${admin}`).send({ tripId, reason: 'Passenger was overcharged by the driver' }).expect(200);
    expect(refund.body).toMatchObject({ tripId, paymentState: 'refunded', totalMinor: trip.finalBreakdown.totalMinor, currency: 'KES' });
    expect((await t.http().get(`/v1/trips/${tripId}`).set(bearer(pax))).body.trip.paymentState).toBe('refunded');
    expect(await trialBalance()).toBe(0);

    // The refund takes back exactly what the completion credited.
    const accounts = await t.db.query<{ account: string; net: string }>('select account, (sum(debit_minor) - sum(credit_minor))::text as net from journal_lines group by account');
    const byAccount = Object.fromEntries(accounts.rows.map((r) => [r.account, Number(r.net)]));
    expect(byAccount[`driver_payable:${driver.userId}`]).toBe(0);
    expect(byAccount.platform_revenue).toBe(0);
    expect(byAccount.provider_clearing).toBe(0);

    const rows = (await auditRows(t, 'trip.refund')).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0].actor_id).toBeDefined();
    expect(rows[0].detail.reason).toBe('Passenger was overcharged by the driver');

    // The events stream tells the passenger, and a second refund is refused.
    const ev = await t.http().get(`/v1/trips/${tripId}/events`).set(bearer(pax)).expect(200);
    expect(ev.body.events.filter((e: { type: string }) => e.type === 'trip.payment_updated').map((e: { data: { state: string } }) => e.data.state)).toEqual(['pending', 'paid', 'refunded']);
    const again = await t.http().post('/v1/admin/refunds').set('Authorization', `Bearer ${admin}`).send({ tripId, reason: 'trying twice' }).expect(409);
    expect(again.body.error.code).toBe('NOT_PAID');
  });

  it('refuses to refund a cash trip or a trip that was never paid', async () => {
    const pax = await signup(t, 'passenger');
    const cash = await completedTrip(t, pax, driver, 'cash');
    const cashRefund = await t.http().post('/v1/admin/refunds').set('Authorization', `Bearer ${admin}`).send({ tripId: cash.tripId, reason: 'out of band please' }).expect(409);
    expect(cashRefund.body.error.code).toBe('NOT_MPESA_TRIP');
    const unpaid = await completedTrip(t, pax, driver, 'mpesa');
    const unpaidRefund = await t.http().post('/v1/admin/refunds').set('Authorization', `Bearer ${admin}`).send({ tripId: unpaid.tripId, reason: 'never paid' }).expect(409);
    expect(unpaidRefund.body.error.code).toBe('NOT_PAID');
    const unknown = await t.http().post('/v1/admin/refunds').set('Authorization', `Bearer ${admin}`).send({ tripId: 'trip_nope1234', reason: 'does not exist' }).expect(404);
    expect(unknown.body.error.code).toBe('NOT_FOUND');
  });

  it('only admin and finance may touch the money desk', async () => {
    const pax = await signup(t, 'passenger');
    await t.http().post('/v1/admin/refunds').set(bearer(pax)).send({ tripId: 'trip_x12345', reason: 'nope nope' }).expect(403);
    await t.http().post('/v1/admin/payouts').set(bearer(pax)).send({ driverId: driver.userId }).expect(403);
    await t.http().post('/v1/admin/refunds').set(bearer(driver)).send({ tripId: 'trip_x12345', reason: 'nope nope' }).expect(403);

    // Finance can: a real role, minted like the admin.
    const financeId = newId('user');
    await t.db.query("insert into users (id, phone, role) values ($1, $2, 'finance')", [financeId, nextPhone()]);
    const financeToken = t.app.get(TokensService).access(financeId, 'finance', undefined);
    const res = await t.http().post('/v1/admin/refunds').set('Authorization', `Bearer ${financeToken}`).send({ tripId: 'trip_x12345', reason: 'nope nope' }).expect(404);
    expect((res.body as { error: { code: string } }).error.code).toBe('NOT_FOUND'); // passed the guard, failed on the trip
  });

  it('pays a driver out — and only a verified callback moves the money', async () => {
    // The shared driver has trip history that would muddy the wallet: retire them
    // for the rest of the suite and start from a clean one.
    await t.http().post('/v1/driver/availability').set(bearer(driver)).send({ online: false }).expect(200);
    money = await createDriver(t); // a clean wallet: no earlier trips
    const pax = await signup(t, 'passenger');
    const { tripId, trip } = await completedTrip(t, pax, money, 'mpesa');
    const pay = await t.http().post(`/v1/trips/${tripId}/pay`).set(bearer(pax)).expect(201);
    const success = { providerTransactionId: `mock_${pay.body.intentId}`, status: 'SUCCESS' };
    await webhook(t, JSON.stringify(success), sign(JSON.stringify(success)));

    const due = trip.settlement.driverNetMinor;
    const summaryBefore = await t.http().get('/v1/driver/me').set(bearer(money)).expect(200);
    expect(summaryBefore.body.wallet.payoutDueMinor).toBe(due);

    // A partial payout: money is promised, not yet moved.
    const payout = await t.http().post('/v1/admin/payouts').set('Authorization', `Bearer ${admin}`).send({ driverId: money.userId, amountMinor: Math.floor(due / 2) }).expect(201);
    expect(payout.body).toMatchObject({ driverId: money.userId, amountMinor: Math.floor(due / 2), currency: 'KES', status: 'pending' });
    const mid = await t.http().get('/v1/driver/me').set(bearer(money)).expect(200);
    expect(mid.body.wallet.payableMinor).toBe(due); // still owed: the ledger has not moved
    expect((await auditRows(t, 'payout.initiate')).rows).toHaveLength(1);

    // Settle the rest, and try to overpay: refused.
    const tooMuch = await t.http().post('/v1/admin/payouts').set('Authorization', `Bearer ${admin}`).send({ driverId: money.userId, amountMinor: due + 10000 }).expect(409);
    expect(tooMuch.body.error.code).toBe('EXCEEDS_DUE');

    // The provider confirms the first payout — now the ledger moves.
    const callback = { kind: 'payout', providerTransactionId: `mockpay_${payout.body.payoutId}`, status: 'SUCCESS' };
    const settled = (await webhook(t, JSON.stringify(callback), sign(JSON.stringify(callback)))).body;
    expect(settled).toEqual({ received: true, status: 'paid' });
    expect((await auditRows(t, 'payout.settled')).rows).toHaveLength(1);

    // The duplicate callback changes nothing twice.
    const dup = (await webhook(t, JSON.stringify(callback), sign(JSON.stringify(callback)))).body;
    expect(dup).toEqual({ received: true, duplicate: true, status: 'paid' });
    const entries = Number((await t.db.query<{ n: string }>("select count(*)::text as n from journal_entries where source_type = 'payout'")).rows[0].n);
    expect(entries).toBe(1);

    // The wallet sees the money gone; the remaining due can be paid out in full by default.
    const after = await t.http().get('/v1/driver/me').set(bearer(money)).expect(200);
    expect(after.body.wallet.payoutDueMinor).toBe(due - Math.floor(due / 2));
    const rest = await t.http().post('/v1/admin/payouts').set('Authorization', `Bearer ${admin}`).send({ driverId: money.userId }).expect(201);
    expect(rest.body.amountMinor).toBe(due - Math.floor(due / 2));
    const restCallback = { kind: 'payout', providerTransactionId: `mockpay_${rest.body.payoutId}`, status: 'SUCCESS' };
    await webhook(t, JSON.stringify(restCallback), sign(JSON.stringify(restCallback)));
    const final = await t.http().get('/v1/driver/me').set(bearer(money)).expect(200);
    expect(final.body.wallet.payoutDueMinor).toBe(0);
    expect(await trialBalance()).toBe(0);
  });

  it('refuses a payout when nothing is due, and records a failed payout', async () => {
    await t.http().post('/v1/driver/availability').set(bearer(money)).send({ online: false }).expect(200);
    const fresh = await createDriver(t, { lat: -1.29, lng: 36.82 });
    const nothing = await t.http().post('/v1/admin/payouts').set('Authorization', `Bearer ${admin}`).send({ driverId: fresh.userId }).expect(409);
    expect(nothing.body.error.code).toBe('NOTHING_DUE');

    const pax = await signup(t, 'passenger');
    const { tripId, trip } = await completedTrip(t, pax, fresh, 'mpesa');
    const pay = await t.http().post(`/v1/trips/${tripId}/pay`).set(bearer(pax)).expect(201);
    const success = { providerTransactionId: `mock_${pay.body.intentId}`, status: 'SUCCESS' };
    await webhook(t, JSON.stringify(success), sign(JSON.stringify(success)));
    const payout = await t.http().post('/v1/admin/payouts').set('Authorization', `Bearer ${admin}`).send({ driverId: fresh.userId }).expect(201);
    const failed = { kind: 'payout', providerTransactionId: `mockpay_${payout.body.payoutId}`, status: 'FAILED', failureReason: 'B2C_TIMEOUT' };
    const res = (await webhook(t, JSON.stringify(failed), sign(JSON.stringify(failed)))).body;
    expect(res).toEqual({ received: true, status: 'failed' });
    const entries = Number((await t.db.query<{ n: string }>('select count(*)::text as n from journal_entries where source_type = $1 and source_id = $2', ['payout', payout.body.payoutId])).rows[0].n);
    expect(entries).toBe(0); // no money moved for THIS payout
    const wallet = await t.http().get('/v1/driver/me').set(bearer(fresh)).expect(200);
    expect(wallet.body.wallet.payoutDueMinor).toBe(trip.settlement.driverNetMinor); // still owed
    expect((await auditRows(t, 'payout.failed')).rows).toHaveLength(1);
  });

  it('a signed callback that is not JSON is a 400, never a crash', async () => {
    const garbage = 'this is not json at all';
    const res = await webhook(t, garbage, sign(garbage));
    expect(res.status).toBe(400);
    expect((res.body as { error: { code: string } }).error.code).toMatch(/^(VALIDATION|BAD_REQUEST)$/);
  });

  it('keeps the audit log append-only', async () => {
    const row = (await auditRows(t, 'driver.verify')).rows;
    expect(row.length).toBeGreaterThan(0);
    await expect(t.db.query('update audit_log set detail = \'{}\'::jsonb where id = $1', [row[0].id])).rejects.toThrow(/append-only/);
    await expect(t.db.query('delete from audit_log where id = $1', [row[0].id])).rejects.toThrow(/append-only/);
  });
  it('a driver requests a payout; staff approve; only the callback moves money', async () => {
    const pax2 = await signup(t, 'passenger');
    const seeker = await createDriver(t); // a clean wallet for the request flow

    // Nothing due yet: the request is refused with the honest reason.
    const none = await t.http().post('/v1/driver/payouts').set(bearer(seeker)).expect(409);
    expect(none.body.error.code).toBe('NOTHING_DUE');

    const { tripId, trip } = await completedTrip(t, pax2, seeker, 'mpesa');
    const pay = await t.http().post(`/v1/trips/${tripId}/pay`).set(bearer(pax2)).expect(201);
    const success = { providerTransactionId: `mock_${pay.body.intentId}`, status: 'SUCCESS' };
    await webhook(t, JSON.stringify(success), sign(JSON.stringify(success)));
    const due = trip.settlement.driverNetMinor;

    // The driver asks; the money desk queue holds it as requested.
    const request = await t.http().post('/v1/driver/payouts').set(bearer(seeker)).expect(201);
    expect(request.body).toMatchObject({ driverId: seeker.userId, amountMinor: due, currency: 'KES', status: 'requested' });

    // Velocity: one open request at a time, from the driver themselves only.
    const again = await t.http().post('/v1/driver/payouts').set(bearer(seeker)).expect(409);
    expect(again.body.error.code).toBe('PAYOUT_OPEN');
    await t.http().post('/v1/driver/payouts').set(bearer(pax2)).expect(403);
    expect((await auditRows(t, 'payout.request')).rows).toHaveLength(1);

    // The wallet has not moved: a request promises nothing.
    const mid = await t.http().get('/v1/driver/me').set(bearer(seeker)).expect(200);
    expect(mid.body.wallet.payoutDueMinor).toBe(due);

    // Approval starts the B2C transfer; a passenger cannot approve.
    await t.http().post(`/v1/admin/payouts/${request.body.payoutId}/approve`).set(bearer(pax2)).expect(403);
    const approved = await t.http().post(`/v1/admin/payouts/${request.body.payoutId}/approve`).set('Authorization', `Bearer ${admin}`).expect(200);
    expect(approved.body).toMatchObject({ status: 'pending', amountMinor: due });
    expect(approved.body.providerTransactionId).toBeTruthy();
    expect((await auditRows(t, 'payout.approve')).rows).toHaveLength(1);

    // Approving a payout that is no longer requested is refused.
    const reApprove = await t.http().post(`/v1/admin/payouts/${request.body.payoutId}/approve`).set('Authorization', `Bearer ${admin}`).expect(409);
    expect(reApprove.body.error.code).toBe('PAYOUT_NOT_REQUESTED');

    // Only the verified callback moves the money, exactly once.
    const callback = { kind: 'payout', providerTransactionId: approved.body.providerTransactionId, status: 'SUCCESS' };
    const settled = (await webhook(t, JSON.stringify(callback), sign(JSON.stringify(callback)))).body;
    expect(settled).toEqual({ received: true, status: 'paid' });
    const after = await t.http().get('/v1/driver/me').set(bearer(seeker)).expect(200);
    expect(after.body.wallet.payoutDueMinor).toBe(0);
    expect(await trialBalance()).toBe(0);
  });

});