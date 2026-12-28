import { closeApp, createTestApp, freshSchema } from './app.js';
import { bearer, createDriver, createVerifiedOfflineDriver } from './helpers.js';

const H = 3_600_000;

describe('rest guard — eight hours on, four hours off', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  beforeAll(async () => {
    await freshSchema();
    t = await createTestApp();
  });
  afterAll(() => closeApp(t));

  it('blocks going online during the required rest after eight hours of service', async () => {
    const d = await createVerifiedOfflineDriver(t);
    const now = Date.now();
    await t.db.query('insert into availability_sessions (driver_id, online_at, offline_at) values ($1, to_timestamp($2 / 1000.0), to_timestamp($3 / 1000.0))', [d.userId, now - 8 * H - 10 * 60_000, now - 10 * 60_000]);
    const res = await t.http().post('/v1/driver/availability').set(bearer(d)).send({ online: true }).expect(409);
    expect(res.body.error.code).toBe('REST_LOCKED');
    expect(res.body.error.details.lockedUntil).toBeTruthy();
    const summary = await t.http().get('/v1/driver/me').set(bearer(d)).expect(200);
    expect(summary.body.canGoOnline).toBe(false);
    expect(summary.body.rest.violations).toBe(0);
  });

  it('allows going online once the rest is complete', async () => {
    const d = await createVerifiedOfflineDriver(t);
    const now = Date.now();
    await t.db.query('insert into availability_sessions (driver_id, online_at, offline_at) values ($1, to_timestamp($2 / 1000.0), to_timestamp($3 / 1000.0))', [d.userId, now - 13 * H, now - 4 * H - 60_000]);
    await t.http().post('/v1/driver/availability').set(bearer(d)).send({ online: true }).expect(200);
    const summary = await t.http().get('/v1/driver/me').set(bearer(d)).expect(200);
    expect(summary.body.online).toBe(true);
  });

  it('takes a driver offline when they hit the limit while online and idle', async () => {
    const d = await createVerifiedOfflineDriver(t);
    const now = Date.now();
    await t.db.query('insert into availability_sessions (driver_id, online_at) values ($1, to_timestamp($2 / 1000.0))', [d.userId, now - 8 * H - 60_000]);
    await t.db.query('update drivers set online = true where user_id = $1', [d.userId]);
    const res = await t.http().post('/v1/driver/locations').set(bearer(d)).send({ points: [{ lat: -1.2921, lng: 36.8219, at: new Date().toISOString() }] }).expect(202);
    expect(res.body.forcedOffline).toBe(true);
    const row = await t.db.query<{ online: boolean; rest_locked_until: Date | null }>('select online, rest_locked_until from drivers where user_id = $1', [d.userId]);
    expect(row.rows[0].online).toBe(false);
    expect(row.rows[0].rest_locked_until).not.toBeNull();
    const again = await t.http().post('/v1/driver/availability').set(bearer(d)).send({ online: true }).expect(409);
    expect(again.body.error.code).toBe('REST_LOCKED');
  });

  it('refuses an unverified or document-expired driver', async () => {
    const { signup } = await import('./helpers.js');
    const pending = await signup(t, 'driver');
    const unverified = await t.http().post('/v1/driver/availability').set(bearer(pending)).send({ online: true }).expect(409);
    expect(unverified.body.error.code).toBe('DRIVER_NOT_VERIFIED');
    const d = await createDriver(t, { lat: -1.2921, lng: 36.8219, online: false });
    await t.db.query("update driver_documents set expires_at = now() - interval '1 day' where driver_id = $1 and type = 'insurance'", [d.userId]);
    const expired = await t.http().post('/v1/driver/availability').set(bearer(d)).send({ online: true }).expect(409);
    expect(expired.body.error.code).toBe('DOCUMENT_NOT_VALID');
    expect(expired.body.error.details.document).toBe('insurance');
  });

  it('cannot go offline mid-trip', async () => {
    const d = await createDriver(t);
    await t.db.query("update drivers set active_trip_id = 'trip_fake' where user_id = $1", [d.userId]);
    await t.http().post('/v1/driver/availability').set(bearer(d)).send({ online: false }).expect(409);
    await t.db.query('update drivers set active_trip_id = null where user_id = $1', [d.userId]);
    await t.http().post('/v1/driver/availability').set(bearer(d)).send({ online: false }).expect(200);
  });
});
