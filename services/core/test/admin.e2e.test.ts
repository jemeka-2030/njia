import { closeApp, createTestApp, freshSchema } from './app.js';
import { bearer, createDriver, ensureAdmin, getQuote, signup, type Session } from './helpers.js';
import { TokensService } from '../src/auth/tokens.service.js';
import { newId } from '../src/common/ids.js';

const ORIGIN = { lat: -1.2921, lng: 36.8219 };
const DEST = { lat: -1.31, lng: 36.86 };

type App = Awaited<ReturnType<typeof createTestApp>>;

async function staffToken(t: App, role: 'support' | 'safety' | 'finance'): Promise<string> {
  const userId = newId('user');
  await t.db.query('insert into users (id, phone, role) values ($1, $2, $3)', [userId, `07${String(30000000 + Math.floor(Math.random() * 8e7))}`, role]);
  return t.app.get(TokensService).access(userId, role, undefined);
}

describe('the console read side — desks see what they are allowed to see', () => {
  let t: App;
  let admin: string;
  let support: string;
  let finance: string;
  let driver: Session;
  let liveTripId: string;

  beforeAll(async () => {
    await freshSchema();
    t = await createTestApp();
    admin = await ensureAdmin(t);
    support = await staffToken(t, 'support');
    finance = await staffToken(t, 'finance');
    driver = await createDriver(t);

    // A live trip for the wall.
    const pax = await signup(t, 'passenger');
    const q = await getQuote(t, pax, ORIGIN, DEST);
    liveTripId = (await t.http().post('/v1/trips').set(bearer(pax)).send({ quoteId: q.id, paymentMethod: 'cash' }).expect(201)).body.trip.id as string;
    await t.dispatch.tick();
    const offer = (await t.http().get('/v1/driver/offer').set(bearer(driver)).expect(200)).body.offer;
    await t.http().post(`/v1/offers/${offer.offerId}/accept`).set(bearer(driver)).expect(200);

    // And one finished trip, which must not appear.
    const pax2 = await signup(t, 'passenger');
    const q2 = await getQuote(t, pax2, ORIGIN, DEST);
    const dead = (await t.http().post('/v1/trips').set(bearer(pax2)).send({ quoteId: q2.id, paymentMethod: 'cash' }).expect(201)).body.trip.id as string;
    await t.dispatch.tick();
    await t.http().post(`/v1/trips/${dead}/cancel`).set(bearer(pax2)).send({ reason: 'changed mind' }).expect(200);
  });
  afterAll(() => closeApp(t));

  it('the Live wall shows trips in flight, and only staff may look', async () => {
    for (const token of [admin, support, finance]) {
      const wall = await t.http().get('/v1/admin/trips').set('Authorization', `Bearer ${token}`).expect(200);
      expect(wall.body.count).toBeGreaterThanOrEqual(1);
      expect(wall.body.trips.some((r: { id: string }) => r.id === liveTripId)).toBe(true);
      expect(wall.body.trips.every((r: { id: string }) => r.id !== undefined)).toBe(true);
      const live = wall.body.trips.find((r: { id: string }) => r.id === liveTripId);
      expect(live.driver_id).toBe(driver.userId);
      expect(live.passenger_phone).toMatch(/^\+254/);
    }
    const pax = await signup(t, 'passenger');
    await t.http().get('/v1/admin/trips').set(bearer(pax)).expect(403);
    await t.http().get('/v1/admin/trips').set(bearer(driver)).expect(403);
  });

  it('the driver desk lists drivers, pending verification on top', async () => {
    // A fresh, unverified driver joins the desk.
    const fresh = await signup(t, 'driver');
    await t.http().post('/v1/driver/documents').set(bearer(fresh)).send({ type: 'national_id', expiresAt: '2030-01-01T00:00:00.000Z', storageKey: 'docs/x.jpg' }).expect(201);
    const desk = await t.http().get('/v1/admin/drivers').set('Authorization', `Bearer ${support}`).expect(200);
    expect(desk.body.drivers[0].status).toBe('pending');
    expect(desk.body.drivers[0].pending_documents).toBe(1);
    const verified = desk.body.drivers.find((d: { user_id: string }) => d.user_id === driver.userId);
    expect(verified).toMatchObject({ status: 'verified', online: true, pending_documents: 0 });
    // Finance is not on the driver desk; passengers certainly are not.
    await t.http().get('/v1/admin/drivers').set('Authorization', `Bearer ${finance}`).expect(403);
    const pax = await signup(t, 'passenger');
    await t.http().get('/v1/admin/drivers').set(bearer(pax)).expect(403);
  });

  it('the audit viewer pages backwards through every privileged action', async () => {
    // Driver verifications are privileged actions; five more of them (on top of
    // the suite driver's own) give the viewer pages to walk.
    for (let i = 0; i < 5; i++) await createDriver(t);
    const page = await t.http().get('/v1/admin/audit?limit=5').set('Authorization', `Bearer ${admin}`).expect(200);
    expect(page.body.entries).toHaveLength(5);
    expect(Number(page.body.entries[0].id)).toBeGreaterThan(Number(page.body.entries[4].id)); // newest first
    expect(Number(page.body.nextBefore)).toBe(Number(page.body.entries[4].id));
    const next = await t.http().get(`/v1/admin/audit?limit=5&before=${page.body.nextBefore}`).set('Authorization', `Bearer ${admin}`).expect(200);
    expect(Number(next.body.entries[0].id)).toBeLessThan(Number(page.body.nextBefore));
    expect(next.body.entries.every((e: { action: string }) => e.action === 'driver.verify')).toBe(true);
    // Support and finance are not audit admins.
    await t.http().get('/v1/admin/audit').set('Authorization', `Bearer ${support}`).expect(403);
    await t.http().get('/v1/admin/audit').set('Authorization', `Bearer ${finance}`).expect(403);
  });

  it('the payout queue and the ledger balance, for the money desk only', async () => {
    for (const token of [admin, finance]) {
      const queue = await t.http().get('/v1/admin/payouts').set('Authorization', `Bearer ${token}`).expect(200);
      expect(queue.body.count).toBeGreaterThanOrEqual(0);
      const ledger = await t.http().get('/v1/admin/ledger').set('Authorization', `Bearer ${token}`).expect(200);
      expect(ledger.body.balanced).toBe(true);
      expect(ledger.body.trialBalanceMinor).toBe(0);
      expect(Array.isArray(ledger.body.accounts)).toBe(true);
    }
    await t.http().get('/v1/admin/payouts').set('Authorization', `Bearer ${support}`).expect(403);
    await t.http().get('/v1/admin/ledger').set('Authorization', `Bearer ${support}`).expect(403);
    const pax = await signup(t, 'passenger');
    await t.http().get('/v1/admin/payouts').set(bearer(pax)).expect(403);
  });
});
