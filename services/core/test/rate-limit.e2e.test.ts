import { closeApp, createTestApp, freshSchema } from './app.js';
import { bearer, signup, type Session } from './helpers.js';

type App = Awaited<ReturnType<typeof createTestApp>>;

/**
 * Rate limiting is an in-process fixed window. Two apps share one database:
 * the first (generous limits) creates the sessions, the second (tiny limits)
 * proves the counter trips, resets after the window, and never throttles probes.
 */

describe('rate limiting — every route is counted, probes are not', () => {
  let wide: App;
  let tight: App;
  let pax: Session;

  beforeAll(async () => {
    await freshSchema();
    wide = await createTestApp();
    pax = await signup(wide, 'passenger');
    tight = await createTestApp({ RATE_LIMIT_WINDOW_SECONDS: '2', RATE_LIMIT_MAX: '4', RATE_LIMIT_AUTH_MAX: '3', RATE_LIMIT_WEBHOOK_MAX: '1000' });
  });
  afterAll(async () => {
    await closeApp(tight);
    await closeApp(wide);
  });

  it('counts a signed-in user: past the limit inside a window it is a 429 with Retry-After', async () => {
    // The window is two seconds wide; a boundary may fall between requests, so
    // keep asking until the counter trips — it must, well within this many tries.
    let refused: { body: Record<string, unknown>; headers: Record<string, string> } | null = null;
    for (let i = 0; i < 15 && !refused; i++) {
      const r = await tight.http().get('/v1/fare-rules/active').set(bearer(pax));
      if (r.status === 429) refused = r;
      else expect(r.status).toBe(200);
    }
    expect(refused).not.toBeNull();
    expect((refused!.body as { error: { code: string } }).error.code).toBe('RATE_LIMITED');
    const retryAfter = Number(refused!.headers['retry-after']);
    expect(retryAfter).toBeGreaterThan(0);
    expect(retryAfter).toBeLessThanOrEqual(2);
  });

  it('never throttles the probes a monitor would call', async () => {
    for (let i = 0; i < 10; i++) await tight.http().get('/healthz').expect(200);
    await tight.http().get('/readyz').expect(200);
  });

  it('has a separate, stricter bucket for sign-in attempts', async () => {
    // Two requests were spent signing up (on the wide app, which has its own
    // counters); on the tight app, three fresh OTP requests are allowed…
    for (let i = 0; i < 3; i++) await tight.http().post('/v1/auth/otp/request').send({ phone: `07${String(20000000 + i).slice(0, 8)}`, role: 'passenger' }).expect(202);
    // …the fourth from the same address is refused.
    const refused = await tight.http().post('/v1/auth/otp/request').send({ phone: '0730000000', role: 'passenger' }).expect(429);
    expect(refused.body.error.code).toBe('RATE_LIMITED');
    // A different user is unaffected: the counter is per identity.
    const other = await signup(wide, 'passenger');
    await tight.http().get('/v1/fare-rules/active').set(bearer(other)).expect(200);
  });

  it('resets when the window has passed', async () => {
    await new Promise((r) => setTimeout(r, 2100));
    await tight.http().get('/v1/fare-rules/active').set(bearer(pax)).expect(200);
  });
});
