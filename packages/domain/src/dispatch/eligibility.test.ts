import { AccountStatus, DriverDocument, DriverSnapshot, IneligibilityReason, REQUIRED_DOCUMENTS, checkEligibility, partitionEligible } from './eligibility.js';

const NOW = Date.parse('2026-12-28T10:00:00Z');
const FUTURE = '2027-06-01T00:00:00.000Z';
const docs = (over: Partial<DriverDocument> = {}): DriverDocument[] => REQUIRED_DOCUMENTS.map((type) => ({ type, expiresAt: FUTURE, status: 'verified' }));

const driver = (over: Partial<DriverSnapshot> = {}): DriverSnapshot => ({
  id: 'drv_1',
  accountStatus: 'verified',
  online: true,
  activeTripId: null,
  vehicleClasses: ['tatu', 'jamaa'],
  documents: docs(),
  restLockedUntil: null,
  lastLocationAt: NOW - 5_000,
  ...over,
});

const ctx = { now: NOW, tripClass: 'tatu' as const, staleAfterMs: 60_000 };

describe('checkEligibility', () => {
  it('accepts a fully qualified driver', () => {
    expect(checkEligibility(driver(), ctx)).toEqual({ ok: true });
  });

  it.each([
    ['suspended', { accountStatus: 'suspended' as AccountStatus }, 'SUSPENDED'],
    ['offline', { online: false }, 'OFFLINE'],
    ['on a trip', { activeTripId: 'trip_9' }, 'ON_TRIP'],
    ['unverified', { accountStatus: 'pending' as AccountStatus }, 'UNVERIFIED'],
    ['missing a document', { documents: docs().filter((d) => d.type !== 'insurance') }, 'DOCUMENT_MISSING'],
    ['with an expired document', { documents: docs().map((d) => (d.type === 'psv_badge' ? { ...d, expiresAt: '2026-12-01T00:00:00.000Z' } : d)) }, 'DOCUMENT_EXPIRED'],
    ['with a pending document', { documents: docs().map((d) => (d.type === 'inspection' ? { ...d, status: 'pending' as const } : d)) }, 'DOCUMENT_MISSING'],
    ['rest-locked', { restLockedUntil: '2026-12-28T14:00:00.000Z' }, 'REST_LOCKED'],
    ['without a usable vehicle class', { vehicleClasses: [] }, 'CLASS_INELIGIBLE'],
    ['with a stale location', { lastLocationAt: NOW - 61_000 }, 'STALE_LOCATION'],
    ['never seen', { lastLocationAt: null }, 'STALE_LOCATION'],
  ])('rejects a driver who is %s', (_label, over, reason) => {
    const e = checkEligibility(driver(over as Partial<DriverSnapshot>), ctx);
    expect(e.ok).toBe(false);
    expect((e as { reason: IneligibilityReason }).reason).toBe(reason);
  });

  it('a larger or premium vehicle may serve a standard trip; never the reverse', () => {
    expect(checkEligibility(driver({ vehicleClasses: ['jamaa'] }), ctx)).toEqual({ ok: true });
    expect(checkEligibility(driver({ vehicleClasses: ['bora'] }), ctx)).toEqual({ ok: true });
    expect(checkEligibility(driver({ vehicleClasses: ['tatu'] }), { ...ctx, tripClass: 'jamaa' })).toEqual({ ok: false, reason: 'CLASS_INELIGIBLE' });
    expect(checkEligibility(driver({ vehicleClasses: ['jamaa'] }), { ...ctx, tripClass: 'bora' })).toEqual({ ok: false, reason: 'CLASS_INELIGIBLE' });
  });

  it('a document expiring exactly now is expired', () => {
    const d = driver({ documents: docs().map((x) => (x.type === 'insurance' ? { ...x, expiresAt: new Date(NOW).toISOString() } : x)) });
    expect(checkEligibility(d, ctx)).toEqual({ ok: false, reason: 'DOCUMENT_EXPIRED', detail: 'insurance' });
  });

  it('a document with no expiry never expires', () => {
    const d = driver({ documents: docs().map((x) => ({ ...x, expiresAt: null })) });
    expect(checkEligibility(d, ctx)).toEqual({ ok: true });
  });

  it('reports the most severe reason first', () => {
    expect(checkEligibility(driver({ accountStatus: 'suspended', online: false }), ctx)).toEqual({ ok: false, reason: 'SUSPENDED' });
    expect(checkEligibility(driver({ online: false, activeTripId: 't' }), ctx)).toEqual({ ok: false, reason: 'OFFLINE' });
    expect(checkEligibility(driver({ activeTripId: 't', accountStatus: 'pending' }), ctx)).toEqual({ ok: false, reason: 'ON_TRIP' });
  });

  it('partitionEligible explains every exclusion for the dispatch audit', () => {
    const { eligible, excluded } = partitionEligible([driver(), driver({ id: 'x', online: false }), driver({ id: 'y', restLockedUntil: FUTURE })], ctx);
    expect(eligible.map((d) => d.id)).toEqual(['drv_1']);
    expect(excluded).toEqual([
      { driverId: 'x', reason: 'OFFLINE' },
      { driverId: 'y', reason: 'REST_LOCKED', detail: FUTURE },
    ]);
  });

  it('requires the six Kenyan documents', () => {
    expect(REQUIRED_DOCUMENTS).toEqual(['national_id', 'driving_licence', 'psv_badge', 'vehicle_registration', 'insurance', 'inspection']);
  });
});
