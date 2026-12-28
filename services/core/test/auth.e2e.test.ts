import { closeApp, createTestApp, freshSchema } from './app.js';
import { nextPhone, signup } from './helpers.js';

describe('auth — phone OTP, roles, refresh rotation', () => {
  let t: Awaited<ReturnType<typeof createTestApp>>;
  beforeAll(async () => {
    await freshSchema();
    t = await createTestApp();
  });
  afterAll(() => closeApp(t));

  it('normalises Kenyan numbers and rejects junk', async () => {
    const ok = await t.http().post('/v1/auth/otp/request').send({ phone: '0712 345 678' }).expect(202);
    expect(ok.body.message).toMatch(/sent/);
    await t.http().post('/v1/auth/otp/request').send({ phone: '0712-345-678' }).expect(202);
    await t.http().post('/v1/auth/otp/request').send({ phone: '+254 712 345 678' }).expect(202);
    const bad = await t.http().post('/v1/auth/otp/request').send({ phone: '12345' }).expect(400);
    expect(bad.body.error.code).toBe('VALIDATION');
    await t.http().post('/v1/auth/otp/request').send({ phone: '0712345678', role: 'admin' }).expect(400);
  });

  it('verifies the code, creates the user with the requested role and issues tokens', async () => {
    const phone = nextPhone();
    await t.http().post('/v1/auth/otp/request').send({ phone, role: 'passenger' }).expect(202);
    const res = await t.http().post('/v1/auth/otp/verify').send({ phone, code: '4747', deviceId: 'device-abc', platform: 'android' }).expect(200);
    expect(res.body.user.role).toBe('passenger');
    expect(res.body.accessToken.split('.')).toHaveLength(3);
    expect(res.body.refreshToken.length).toBeGreaterThan(40);
    const again = await t.http().post('/v1/auth/otp/verify').send({ phone, code: '4747', deviceId: 'device-abc' }).expect(401);
    expect(again.body.error.code).toBe('CODE_EXPIRED');
  });

  it('rejects a wrong code, counts attempts and locks after too many', async () => {
    const phone = nextPhone();
    await t.http().post('/v1/auth/otp/request').send({ phone }).expect(202);
    for (let i = 0; i < 5; i++) await t.http().post('/v1/auth/otp/verify').send({ phone, code: '0000', deviceId: 'device-1' }).expect(401);
    const locked = await t.http().post('/v1/auth/otp/verify').send({ phone, code: '4747', deviceId: 'device-1' }).expect(401);
    expect(locked.body.error.code).toBe('TOO_MANY_ATTEMPTS');
    const notUser = await t.http().post('/v1/auth/otp/verify').send({ phone: nextPhone(), code: '4747', deviceId: 'device-1' }).expect(401);
    expect(notUser.body.error.code).toBe('BAD_CODE');
    await t.http().post('/v1/auth/otp/verify').send({ phone: '0712345678', code: '12', deviceId: 'device-1' }).expect(400);
  });

  it('rate-limits code requests per phone', async () => {
    const phone = nextPhone();
    for (let i = 0; i < 5; i++) await t.http().post('/v1/auth/otp/request').send({ phone }).expect(202);
    const limited = await t.http().post('/v1/auth/otp/request').send({ phone }).expect(400);
    expect(limited.body.error.code).toBe('OTP_RATE_LIMITED');
  });

  it('protects routes and enforces roles', async () => {
    const pax = await signup(t, 'passenger');
    expect((await t.http().get('/v1/driver/me')).status).toBe(401);
    expect((await t.http().get('/v1/driver/me').set('Authorization', 'Bearer not.a.token')).status).toBe(401);
    expect((await t.http().get('/v1/driver/me').set('Authorization', `Bearer ${pax.refreshToken}`)).status).toBe(401);
    const forbidden = await t.http().get('/v1/driver/me').set('Authorization', `Bearer ${pax.accessToken}`).expect(403);
    expect(forbidden.body.error.code).toBeTruthy();
    const fare = await t.http().get('/v1/fare-rules/active').set('Authorization', `Bearer ${pax.accessToken}`).expect(200);
    expect(fare.body.version).toBeGreaterThanOrEqual(0);
  });

  it('rotates refresh tokens and revokes the family on reuse', async () => {
    const pax = await signup(t, 'passenger');
    const first = await t.http().post('/v1/auth/refresh').send({ refreshToken: pax.refreshToken }).expect(200);
    const second = await t.http().post('/v1/auth/refresh').send({ refreshToken: first.body.refreshToken }).expect(200);
    expect(second.body.refreshToken).not.toBe(first.body.refreshToken);
    // Replaying the already-used token is treated as theft.
    const reuse = await t.http().post('/v1/auth/refresh').send({ refreshToken: first.body.refreshToken }).expect(401);
    expect(reuse.body.error.code).toBe('REFRESH_REUSE');
    // The whole family is dead, including the newest token.
    const dead = await t.http().post('/v1/auth/refresh').send({ refreshToken: second.body.refreshToken }).expect(401);
    expect(dead.body.error.code).toBe('REFRESH_REUSE');
    await t.http().post('/v1/auth/refresh').send({ refreshToken: 'x'.repeat(40) }).expect(401);
  });

  it('logout revokes the refresh token', async () => {
    const pax = await signup(t, 'passenger');
    await t.http().post('/v1/auth/logout').send({ refreshToken: pax.refreshToken }).expect(204);
    const res = await t.http().post('/v1/auth/refresh').send({ refreshToken: pax.refreshToken }).expect(401);
    expect(res.body.error.code).toBe('REFRESH_REUSE');
  });

  it('never accepts the dev code in production', async () => {
    const prod = await createTestApp({ NODE_ENV: 'production', OTP_DEV_CODE: '4747' });
    const phone = nextPhone();
    await prod.http().post('/v1/auth/otp/request').send({ phone }).expect(202);
    const stored = await prod.db.query<{ code_hash: string; user_id: string }>('select code_hash, user_id from otp_codes order by created_at desc limit 1');
    const { createHmac } = await import('node:crypto');
    const devHash = createHmac('sha256', 'njia-sha256-prefix').update(`${stored.rows[0].user_id}:4747`).digest('hex');
    expect(stored.rows[0].code_hash).not.toBe(devHash);
    await closeApp(prod);
  });
});
