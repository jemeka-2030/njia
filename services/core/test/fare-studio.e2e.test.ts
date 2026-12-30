import { closeApp, createTestApp, freshSchema } from './app.js';
import { bearer, ensureAdmin, getQuote, signup, type Session } from './helpers.js';
import { sampleRule } from '@njia/domain';
import { PricingService } from '../src/pricing/pricing.service.js';

type App = Awaited<ReturnType<typeof createTestApp>>;

/** The schedule body for a rule like the sample, with one field changed. */
const likeTheSample = (effectiveFrom: string, tweak: Partial<Record<string, unknown>>) => ({
  effectiveFrom,
  currency: 'KES',
  baseFareMinor: sampleRule.baseFareMinor,
  perKmMinor: sampleRule.perKmMinor,
  perMinuteMinor: sampleRule.perMinuteMinor,
  minimumFareMinor: sampleRule.minimumFareMinor,
  bookingLevyMinor: sampleRule.bookingLevyMinor,
  classes: sampleRule.classes,
  night: sampleRule.night,
  waiting: sampleRule.waiting,
  quoteTtlSeconds: sampleRule.quoteTtlSeconds,
  maxStops: sampleRule.maxStops,
  ...tweak,
});

describe('the Fare Studio — scheduled versions, quotes that follow them, rollback', () => {
  let t: App;
  let pax: Session;
  let admin: string;

  beforeAll(async () => {
    await freshSchema();
    t = await createTestApp();
    pax = await signup(t, 'passenger');
    admin = await ensureAdmin(t);
  });
  afterAll(() => closeApp(t));

  it('schedules a version, quotes follow within the cache bound, rollback restores', async () => {
    const before = await getQuote(t, pax);

    // Doubling the per-km price, effective now.
    const schedule = await t.http()
      .post('/v1/admin/fare-rules')
      .set('Authorization', `Bearer ${admin}`)
      .send(likeTheSample(new Date().toISOString(), { perKmMinor: sampleRule.perKmMinor * 2 }))
      .expect(201);
    expect(schedule.body).toMatchObject({ id: 'nairobi-standard', version: 2, status: 'active' });

    // Scheduling drops the quote cache: the next quote already carries the
    // new prices — no deploy, no restart, well inside the 60 s bound.
    // (The cache's TTL is what bounds a *second* instance's catch-up.)
    const after = await getQuote(t, pax);
    expect(after.totalMinor).toBeGreaterThan(before.totalMinor);
    // And the cache serves a consistent answer to the rider who asks twice.
    const again = await getQuote(t, pax);
    expect(again.totalMinor).toBe(after.totalMinor);
    expect(t.app.get(PricingService).dropRuleCache()).toBeUndefined();

    // The timeline: the new version active, the old one ended — never edited.
    const versions = (await t.http().get('/v1/admin/fare-rules').set('Authorization', `Bearer ${admin}`).expect(200)).body;
    expect(versions[0]).toMatchObject({ version: 2, status: 'active' });
    expect(versions[1]).toMatchObject({ version: 1, status: 'ended' });
    expect(versions[1].effectiveTo).toBe(versions[0].effectiveFrom);

    // Rollback brings the old prices back — as a new version.
    const rollback = await t.http().post('/v1/admin/fare-rules/rollback').set('Authorization', `Bearer ${admin}`).send({}).expect(200);
    expect(rollback.body).toMatchObject({ version: 3, restoredFromVersion: 1, status: 'active' });
    const back = await getQuote(t, pax);
    expect(back.totalMinor).toBe(before.totalMinor);
    const timeline = (await t.http().get('/v1/admin/fare-rules').set('Authorization', `Bearer ${admin}`).expect(200)).body;
    expect(timeline.map((v: { version: number }) => v.version)).toEqual([3, 2, 1]);

    // The audit log carries both actions.
    const actions = (await t.db.query<{ action: string }>('select action from audit_log where action like \'fare_rules.%\' order by id')).rows;
    expect(actions.map((r) => r.action)).toEqual(['fare_rules.schedule', 'fare_rules.rollback']);
  });

  it('refuses what the timeline cannot absorb, and keeps the studio admin-only', async () => {
    const adminAuth = { Authorization: `Bearer ${admin}` };

    // effectiveFrom in the past is a 400 — history is never rewritten.
    await t.http().post('/v1/admin/fare-rules').set(adminAuth).send(likeTheSample('2020-01-01T00:00:00.000Z', {})).expect(400);
    // Scheduling before the current version started is a conflict, not an edit.
    const conflict = await t.http()
      .post('/v1/admin/fare-rules')
      .set(adminAuth)
      .send(likeTheSample(new Date().toISOString(), { baseFareMinor: 12345 }))
      .expect(201);
    expect(conflict.body.version).toBe(4);
    await t.http()
      .post('/v1/admin/fare-rules')
      .set(adminAuth)
      .send(likeTheSample(new Date(Date.now() + 60_000).toISOString(), {}))
      .expect(201); // v5, scheduled a minute out — allowed: it lands after v4
    const early = await t.http()
      .post('/v1/admin/fare-rules')
      .set(adminAuth)
      .send(likeTheSample(new Date().toISOString(), {}))
      .expect(409);
    expect(early.body.error.code).toBe('SCHEDULE_CONFLICT');

    // Roles: only the admin runs the studio.
    await t.http().get('/v1/admin/fare-rules').set(bearer(pax)).expect(403);
    await t.http().post('/v1/admin/fare-rules').set(bearer(pax)).send(likeTheSample(new Date().toISOString(), {})).expect(403);
    await t.http().post('/v1/admin/fare-rules/rollback').set(bearer(pax)).send({}).expect(403);
    // An invalid rule body is rejected by the domain's own validation.
    await t.http()
      .post('/v1/admin/fare-rules')
      .set(adminAuth)
      .send(likeTheSample(new Date().toISOString(), { perKmMinor: -5 }))
      .expect(400);
  });
});
