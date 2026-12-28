import { closeApp, createTestApp, freshSchema } from './app.js';
import { applyTestEnv } from './env.js';

describe('API health and error shape', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  beforeAll(async () => {
    await freshSchema();
    t = await createTestApp();
  });
  afterAll(() => closeApp(t));

  it('is live and ready after migrations', async () => {
    const live = await t.http().get('/healthz').expect(200);
    expect(live.body).toEqual({ status: 'ok' });
    const ready = await t.http().get('/readyz').expect(200);
    expect(ready.body.status).toBe('ready');
    expect(ready.body.migrationsApplied).toBeGreaterThanOrEqual(1);
  });

  it('requires a token on protected routes and reports errors in one shape', async () => {
    const res = await t.http().get('/v1/driver/me').expect(401);
    expect(res.body.error.code).toBeTruthy();
    expect(res.body.status).toBe(401);
    const bad = await t.http().get('/v1/fare-rules/active');
    expect(bad.status).toBe(401);
  });

  it('unknown routes return the error shape', async () => {
    const res = await t.http().get('/v1/nope').expect(404);
    expect(res.body.error).toBeDefined();
  });

  it('fails fast on an invalid environment', async () => {
    const { loadEnv } = await import('../src/config/env.js');
    expect(() => loadEnv({ JWT_SECRET: 'short' })).toThrow(/JWT_SECRET/);
    expect(() => loadEnv({})).toThrow(/DATABASE_URL/);
    applyTestEnv();
  });
});
