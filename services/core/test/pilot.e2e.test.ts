import { closeApp, createTestApp, freshSchema } from './app.js';
import { bearer, getQuote, signup } from './helpers.js';

/** The CBD zone's centre and a spot well outside every seeded zone. */
const inTown = { lat: -1.286, lng: 36.82, name: 'Moi Avenue' };
const inKilimani = { lat: -1.292, lng: 36.788, name: 'Kilimani' };
const outsideEverything = { lat: -1.286, lng: 37.1, name: 'Out of town' };

describe('the controlled pilot — a geofenced area and invite-only passengers', () => {
  it('geofences quotes to the pilot zones when configured', async () => {
    await freshSchema();
    const t = await createTestApp({ SERVICE_AREA_MODE: 'zones' });
    try {
      const pax = await signup(t, 'passenger');

      // Both ends inside the pilot area: quotes flow.
      const inside = await getQuote(t, pax, inTown, inKilimani);
      expect(inside.id).toMatch(/^quote_/);

      // Either end outside: honest refusal with the waitlist behind it.
      const refused = await t.http()
        .post('/v1/quotes')
        .set(bearer(pax))
        .send({ origin: inTown, destination: outsideEverything, tripClass: 'tatu' })
        .expect(409);
      expect(refused.body.error.code).toBe('SERVICE_AREA');
      expect(refused.body.error.details).toMatchObject({ waitlist: true });
      expect(refused.body.error.message).toContain('waitlist');
      await t.http()
        .post('/v1/quotes')
        .set(bearer(pax))
        .send({ origin: outsideEverything, destination: inTown, tripClass: 'tatu' })
        .expect(409);
    } finally {
      await closeApp(t);
    }
  });

  it('makes passenger registration invite-only when configured', async () => {
    await freshSchema();
    const t = await createTestApp({ PILOT_INVITE_MODE: 'code', PILOT_INVITE_CODES: 'WESTLANDS-2027, KILIMANI-2027' });
    try {
      // A new phone without a code is asked for one.
      const missing = await t.http()
        .post('/v1/auth/otp/request')
        .send({ phone: '+254700111111', role: 'passenger' })
        .expect(403);
      expect(missing.body.error.code).toBe('INVITE_REQUIRED');

      // A wrong code is refused, and nothing is created for it.
      const wrong = await t.http()
        .post('/v1/auth/otp/request')
        .send({ phone: '+254700111111', role: 'passenger', inviteCode: 'NOT-A-CODE' })
        .expect(403);
      expect(wrong.body.error.code).toBe('INVALID_INVITE');

      // The right code (whitespace-tolerant) registers.
      await t.http()
        .post('/v1/auth/otp/request')
        .send({ phone: '+254700111111', role: 'passenger', inviteCode: ' KILIMANI-2027 ' })
        .expect(202);

      // An existing phone never needs the code again.
      await t.http().post('/v1/auth/otp/request').send({ phone: '+254700111111', role: 'passenger' }).expect(202);

      // Drivers are recruited and vetted offline: no code gates them.
      await t.http().post('/v1/auth/otp/request').send({ phone: '+254700222222', role: 'driver' }).expect(202);
    } finally {
      await closeApp(t);
    }
  });

  it('stays open by default', async () => {
    await freshSchema();
    const t = await createTestApp();
    try {
      await t.http().post('/v1/auth/otp/request').send({ phone: '+254700333333', role: 'passenger' }).expect(202);
      const pax = await signup(t, 'passenger');
      const q = await getQuote(t, pax); // the default Stage B sits outside every zone — fine when the fence is off
      expect(q.totalMinor).toBeGreaterThan(0);
    } finally {
      await closeApp(t);
    }
  });
});
