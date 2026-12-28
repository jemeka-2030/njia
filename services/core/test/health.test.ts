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
    expect(ready.body.uptimeSeconds).toBeGreaterThanOrEqual(0);
  });

  it('serves a status page at / that lists the routes this build really serves', async () => {
    const res = await t.http().get('/').expect(200).expect('Content-Type', /text\/html/);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.text).toContain('<title>Njia · platform core</title>');
    // Styled by the generated Wayline tokens, inlined — not by hand-kept colours.
    expect(res.text).toContain('--nj-ribbon-default');
    // Outside production the fixed development code is advertised.
    expect(res.text).toContain('4747');
    const row = (method: string, path: string, access: string) =>
      `<td class="method">${method}</td><td class="path"><code>${path}</code></td><td class="access">${access}</td></tr>`;
    expect(res.text).toContain(row('POST', '/v1/auth/otp/request', 'public'));
    expect(res.text).toContain(row('GET', '/readyz', 'public'));
    expect(res.text).toContain(row('GET', '/v1/driver/me', 'driver'));
    expect(res.text).toContain(row('POST', '/v1/admin/drivers/:driverId/verify', 'admin'));
    // The table is read from the controllers, so it cannot invent a route.
    expect(res.text).not.toContain('<code>/v1/nope</code>');
    const listed = res.text.match(/<td class="path">/g) ?? [];
    expect(listed.length).toBeGreaterThan(15);
  });

  it('in production the page says only how the service feels', async () => {
    const prod = await createTestApp({ NODE_ENV: 'production', OTP_DEV_CODE: '4747' });
    try {
      const res = await prod.http().get('/').expect(200);
      expect(res.text).toContain('not published');
      expect(res.text).not.toContain('/v1/auth/otp/request');
      expect(res.text).not.toContain('4747');
      expect(res.text).not.toContain('<td class="path">');
      expect(res.text).toContain('--nj-ribbon-default');
      expect((await prod.http().get('/readyz').expect(200)).body.status).toBe('ready');
    } finally {
      await closeApp(prod);
    }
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
