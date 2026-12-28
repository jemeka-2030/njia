import { closeApp, createTestApp, freshSchema } from './app.js';
import { bearer, createDriver } from './helpers.js';

describe('location ingest — freshness, ordering, impossible jumps', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  beforeAll(async () => {
    await freshSchema();
    t = await createTestApp();
  });
  afterAll(() => closeApp(t));

  it('accepts newer points and ignores stale ones', async () => {
    const d = await createDriver(t);
    const base = Date.now() + 1_000; // newer than the seed location sent by createDriver
    const first = await t.http().post('/v1/driver/locations').set(bearer(d)).send({
      points: [
        { lat: -1.293, lng: 36.822, at: new Date(base + 20_000).toISOString() },
        { lat: -1.2925, lng: 36.8215, at: new Date(base + 10_000).toISOString() },
      ],
    }).expect(202);
    expect(first.body.accepted).toBe(2);
    const stale = await t.http().post('/v1/driver/locations').set(bearer(d)).send({ points: [{ lat: -1.3, lng: 36.8, at: new Date(base).toISOString() }] }).expect(202);
    expect(stale.body.accepted).toBe(0);
    expect(stale.body.rejected).toEqual([{ at: new Date(base).toISOString(), reason: 'STALE_POINT' }]);
    const row = await t.db.query<{ lat: number; location_at: Date }>('select lat, location_at from drivers where user_id = $1', [d.userId]);
    expect(Number(row.rows[0].lat)).toBeCloseTo(-1.293, 5);
  });

  it('rejects impossible jumps and bad timestamps instead of trusting the device', async () => {
    const d = await createDriver(t);
    const now = Date.now();
    const res = await t.http().post('/v1/driver/locations').set(bearer(d)).send({
      points: [
        { lat: -1.3921, lng: 36.9219, at: new Date(now + 5_000).toISOString() }, // ~15 km in seconds
        { lat: -1.2921, lng: 36.8219, at: new Date(now + 6_000).toISOString() },
        { lat: -1.2921, lng: 36.8219, at: new Date(now + 10 * 60_000).toISOString() }, // in the future
      ],
    }).expect(202);
    expect(res.body.rejected.map((r: { reason: string }) => r.reason)).toEqual(['IMPOSSIBLE_JUMP', 'BAD_TIMESTAMP']);
    expect(res.body.accepted).toBe(1);
    await t.http().post('/v1/driver/locations').set(bearer(d)).send({ points: [{ lat: 999, lng: 0, at: new Date().toISOString() }] }).expect(400);
    await t.http().post('/v1/driver/locations').set(bearer(d)).send({ points: [] }).expect(400);
  });

  it('is driver-only', async () => {
    const { signup } = await import('./helpers.js');
    const pax = await signup(t, 'passenger');
    await t.http().post('/v1/driver/locations').set(bearer(pax)).send({ points: [{ lat: 0, lng: 0, at: new Date().toISOString() }] }).expect(403);
  });
});
