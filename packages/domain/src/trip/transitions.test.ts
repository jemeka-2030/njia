import { Quote, createQuote } from '../pricing/quote.js';
import { computeFare } from '../pricing/calculator.js';
import { settleTrip } from '../pricing/driver-settlement.js';
import { driverTerms, sampleRule } from '../testing/fixtures.js';
import { generatePin, hashPin } from './pin.js';
import { Actor, createTrip, Trip, TripStatus as S } from './trip.js';
import { TRANSITIONS, TripCommand, TripTransitionError, applyCommand, canTransition } from './transitions.js';

const now = () => new Date('2026-12-28T10:00:00Z');
const passenger: Actor = { role: 'passenger', userId: 'pax_1' };
const driver: Actor = { role: 'driver', userId: 'drv_1' };
const otherDriver: Actor = { role: 'driver', userId: 'drv_2' };
const system: Actor = { role: 'system', userId: 'dispatch' };
const PIN = '4729';

const place = (name: string) => ({ lat: -1.2921, lng: 36.8219, name });
const quote: Quote = createQuote({
  id: 'q_1',
  rule: sampleRule,
  tripClass: 'tatu',
  origin: place('Quickmart East Gate'),
  destination: place('Karen'),
  estimate: { distanceMeters: 15200, durationSeconds: 2100, provider: 'mock' },
  startedAt: '2026-12-28T14:00:00+03:00',
  issuedAt: now(),
});

const step = (trip: Trip, cmd: TripCommand, actor: Actor): Trip => applyCommand(trip, cmd, actor, now()).trip;

const finalFare = { finalBreakdown: computeFare(sampleRule, 'tatu', { distanceMeters: 15200, durationSeconds: 2100, startedAt: '2026-12-28T14:00:00+03:00' }) };
const withSettlement = (ff: typeof finalFare) => ({ ...ff, settlement: settleTrip(ff.finalBreakdown.totalMinor, 'KES', driverTerms) });

type Step = [TripCommand, Actor];
const search: Step = [{ type: 'START_SEARCH' }, system];
const offer: Step = [{ type: 'OFFER', driverId: 'drv_1', offerId: 'off_1' }, system];
const accept: Step = [{ type: 'ACCEPT', driverId: 'drv_1', pin: PIN }, driver];
const pickup: Step = [{ type: 'START_PICKUP' }, driver];
const arrive: Step = [{ type: 'ARRIVE' }, driver];
const startTrip: Step = [{ type: 'START_TRIP', pin: PIN }, driver];

/** Legal command routes from a fresh trip to each status. */
const ROUTES: Record<S, Step[]> = {
  [S.REQUESTED]: [],
  [S.SEARCHING]: [search],
  [S.OFFERED]: [search, offer],
  [S.NO_DRIVER]: [search, [{ type: 'NO_DRIVER_FOUND', attempts: 0 }, system]],
  [S.DRIVER_ASSIGNED]: [search, offer, accept],
  [S.DRIVER_EN_ROUTE]: [search, offer, accept, pickup],
  [S.DRIVER_ARRIVED]: [search, offer, accept, pickup, arrive],
  [S.IN_PROGRESS]: [search, offer, accept, pickup, arrive, startTrip],
  [S.COMPLETED]: [search, offer, accept, pickup, arrive, startTrip, [{ type: 'COMPLETE', ...withSettlement(finalFare) }, driver]],
  [S.CANCELLED_BY_PASSENGER]: [[{ type: 'CANCEL', reason: 'test' }, passenger]],
  [S.CANCELLED_BY_DRIVER]: [search, offer, accept, pickup, arrive, [{ type: 'DRIVER_CANCEL', reason: 'PASSENGER_NO_SHOW' }, driver]],
};

/** Drives a fresh trip to `status` through legal commands only. */
function tripAt(status: S): Trip {
  let t = createTrip({ id: 'trip_1', passengerId: 'pax_1', quote, pickup: place('A'), destination: place('B'), paymentMethod: 'cash', now: now() });
  for (const [cmd, actor] of ROUTES[status]) t = step(t, cmd, actor);
  expect(t.status).toBe(status);
  return t;
}

describe('trip lifecycle — happy path', () => {
  it('starts as REQUESTED with payment state separate and unpaid', () => {
    const t = createTrip({ id: 'trip_1', passengerId: 'pax_1', quote, pickup: place('A'), destination: place('B'), paymentMethod: 'mpesa', now: now() });
    expect(t.status).toBe(S.REQUESTED);
    expect(t.paymentState).toBe('unpaid');
    expect(t.quotedMinor).toBe(quote.totalMinor);
    expect(t.driverId).toBeNull();
  });

  it('walks REQUESTED → … → COMPLETED, emitting one event per transition', () => {
    const types: string[] = [];
    let t = createTrip({ id: 'trip_1', passengerId: 'pax_1', quote, pickup: place('A'), destination: place('B'), paymentMethod: 'cash', now: now() });
    const run = (cmd: TripCommand, actor: Actor) => {
      const r = applyCommand(t, cmd, actor, now());
      types.push(...r.events.map((e) => e.type));
      expect(r.trip.status).toBe(r.events[r.events.length - 1].status);
      t = r.trip;
    };
    run({ type: 'START_SEARCH' }, system);
    run({ type: 'OFFER', driverId: 'drv_1', offerId: 'off_1' }, system);
    run({ type: 'ACCEPT', driverId: 'drv_1', pin: PIN }, driver);
    run({ type: 'START_PICKUP' }, driver);
    run({ type: 'ARRIVE' }, driver);
    run({ type: 'START_TRIP', pin: PIN }, driver);
    run({ type: 'COMPLETE', ...withSettlement(finalFare) }, driver);
    expect(types).toEqual([
      'trip.searching',
      'trip.offered',
      'trip.driver_assigned',
      'trip.driver_en_route',
      'trip.driver_arrived',
      'trip.in_progress',
      'trip.completed',
    ]);
    expect(t.status).toBe(S.COMPLETED);
    expect(t.finalBreakdown?.totalMinor).toBe(quote.totalMinor);
    expect(t.settlement?.driverNetMinor).toBe(t.finalBreakdown!.totalMinor - t.settlement!.platformFeeMinor);
    expect(t.completedAt).toBe(now().toISOString());
    // A completed trip can still be unpaid: trip state and payment state are separate.
    expect(t.paymentState).toBe('unpaid');
  });

  it('no-driver → retry → searching', () => {
    const searching = step(tripAt(S.REQUESTED), { type: 'START_SEARCH' }, system);
    const none = step(searching, { type: 'NO_DRIVER_FOUND', attempts: 12 }, system);
    expect(none.status).toBe(S.NO_DRIVER);
    const retried = applyCommand(none, { type: 'RETRY' }, passenger, now());
    expect(retried.trip.status).toBe(S.SEARCHING);
    expect(retried.events[0].type).toBe('trip.retried');
  });
});

describe('trip lifecycle — illegal transitions', () => {
  const illegal: Array<[S, TripCommand, Actor]> = [
    [S.REQUESTED, { type: 'ACCEPT', driverId: 'drv_1', pin: PIN }, driver],
    [S.REQUESTED, { type: 'OFFER', driverId: 'drv_1', offerId: 'o' }, system],
    [S.SEARCHING, { type: 'ACCEPT', driverId: 'drv_1', pin: PIN }, driver],
    [S.SEARCHING, { type: 'START_PICKUP' }, driver],
    [S.OFFERED, { type: 'ARRIVE' }, driver],
    [S.DRIVER_ASSIGNED, { type: 'COMPLETE', ...withSettlement(finalFare) }, driver],
    [S.DRIVER_EN_ROUTE, { type: 'START_TRIP', pin: PIN }, driver],
    [S.DRIVER_ARRIVED, { type: 'COMPLETE', ...withSettlement(finalFare) }, driver],
    [S.IN_PROGRESS, { type: 'ARRIVE' }, driver],
    [S.IN_PROGRESS, { type: 'START_TRIP', pin: PIN }, driver],
    [S.COMPLETED, { type: 'START_SEARCH' }, system],
    [S.COMPLETED, { type: 'ABORT', reason: 'late' }, driver],
    [S.CANCELLED_BY_PASSENGER, { type: 'RETRY' }, passenger],
  ];
  it.each(illegal)('%s + %s is rejected', (status, cmd, actor) => {
    expect(() => applyCommand(tripAt(status), cmd, actor, now())).toThrow(TripTransitionError);
  });

  it('cannot complete without a final fare', () => {
    const t = tripAt(S.IN_PROGRESS);
    expect(() => applyCommand(t, { type: 'COMPLETE', finalBreakdown: null as never, settlement: null as never }, driver, now())).toThrow(/final fare/);
  });

  it('cannot skip straight to a terminal state', () => {
    expect(canTransition(S.SEARCHING, 'OFFER', S.DRIVER_ASSIGNED)).toBe(false);
    expect(canTransition(S.OFFERED, 'ACCEPT', S.DRIVER_ASSIGNED)).toBe(true);
    expect(canTransition(S.DRIVER_ARRIVED, 'DRIVER_CANCEL', S.SEARCHING)).toBe(true);
    expect(canTransition(S.DRIVER_ARRIVED, 'DRIVER_CANCEL', S.CANCELLED_BY_DRIVER)).toBe(true);
    expect(canTransition(S.IN_PROGRESS, 'DRIVER_CANCEL', S.SEARCHING)).toBe(false);
  });

  it('the transition table only references known commands and statuses', () => {
    expect(new Set(TRANSITIONS.map(([, c]) => c)).size).toBe(13);
    for (const [from, , to] of TRANSITIONS) {
      expect(Object.values(S)).toContain(from);
      expect(Object.values(S)).toContain(to);
    }
  });
});

describe('trip lifecycle — actor rules', () => {
  it('only the offered driver can accept', () => {
    const offered = step(tripAt(S.REQUESTED), { type: 'START_SEARCH' }, system);
    const t = step(offered, { type: 'OFFER', driverId: 'drv_1', offerId: 'off_1' }, system);
    expect(() => applyCommand(t, { type: 'ACCEPT', driverId: 'drv_2', pin: PIN }, otherDriver, now())).toThrow(/not offered to you/);
  });

  it('only the assigned driver can drive the trip', () => {
    expect(() => applyCommand(tripAt(S.DRIVER_ASSIGNED), { type: 'START_PICKUP' }, otherDriver, now())).toThrow(/assigned driver/);
    expect(() => applyCommand(tripAt(S.DRIVER_ARRIVED), { type: 'START_TRIP', pin: PIN }, otherDriver, now())).toThrow(/assigned driver/);
  });

  it('roles are enforced per command', () => {
    expect(() => applyCommand(tripAt(S.REQUESTED), { type: 'START_SEARCH' }, passenger, now())).toThrow(/not allowed for role passenger/);
    expect(() => applyCommand(tripAt(S.SEARCHING), { type: 'OFFER', driverId: 'd', offerId: 'o' }, driver, now())).toThrow(/not allowed for role driver/);
    expect(() => applyCommand(tripAt(S.NO_DRIVER), { type: 'RETRY' }, driver, now())).toThrow(/not allowed for role driver/);
    expect(() => applyCommand(tripAt(S.DRIVER_ASSIGNED), { type: 'CANCEL', reason: 'x' }, driver, now())).toThrow(/not allowed for role driver/);
  });

  it('only the trip passenger can cancel or retry', () => {
    const stranger: Actor = { role: 'passenger', userId: 'pax_2' };
    expect(() => applyCommand(tripAt(S.SEARCHING), { type: 'CANCEL', reason: 'x' }, stranger, now())).toThrow(/passenger/);
    expect(() => applyCommand(tripAt(S.NO_DRIVER), { type: 'RETRY' }, stranger, now())).toThrow(/passenger/);
  });
});

describe('pickup PIN', () => {
  it('is hashed against the trip and never stored in clear', () => {
    const t = tripAt(S.DRIVER_ASSIGNED);
    expect(t.pinHash).toBe(hashPin(PIN, 'trip_1'));
    expect(t.pinHash).not.toContain(PIN);
    expect(hashPin(PIN, 'trip_2')).not.toBe(t.pinHash);
  });

  it('a wrong PIN counts the attempt and persists it with the error', () => {
    const t = tripAt(S.DRIVER_ARRIVED);
    let err: TripTransitionError | undefined;
    try {
      applyCommand(t, { type: 'START_TRIP', pin: '0000' }, driver, now());
    } catch (e) {
      err = e as TripTransitionError;
    }
    expect(err?.code).toBe('PIN_INVALID');
    expect(err?.partial?.trip.pinAttempts).toBe(1);
    expect(err?.partial?.events[0].type).toBe('trip.pin_failed');
    expect(t.pinAttempts).toBe(0); // unchanged without the caller persisting the partial
  });

  it('locks after three wrong PINs and stays at DRIVER_ARRIVED', () => {
    let t = tripAt(S.DRIVER_ARRIVED);
    for (let i = 0; i < 3; i++) {
      try {
        const r = applyCommand(t, { type: 'START_TRIP', pin: '0000' }, driver, now());
        t = r.trip;
      } catch (e) {
        const err = e as TripTransitionError;
        t = err.partial!.trip;
        if (i < 2) expect(err.code).toBe('PIN_INVALID');
        else expect(err.code).toBe('PIN_LOCKED');
      }
    }
    expect(t.status).toBe(S.DRIVER_ARRIVED);
    expect(t.pinAttempts).toBe(3);
    // Even the right PIN is refused once locked.
    expect(() => applyCommand(t, { type: 'START_TRIP', pin: PIN }, driver, now())).toThrow(/support must verify/);
  });

  it('accepts the right PIN and resets the counter', () => {
    const t = tripAt(S.DRIVER_ARRIVED);
    const first = (() => {
      try {
        return applyCommand(t, { type: 'START_TRIP', pin: '1111' }, driver, now());
      } catch (e) {
        return (e as TripTransitionError).partial!;
      }
    })();
    const started = applyCommand(first.trip, { type: 'START_TRIP', pin: PIN }, driver, now()).trip;
    expect(started.status).toBe(S.IN_PROGRESS);
    expect(started.pinAttempts).toBe(0);
    expect(started.startedAt).toBe(now().toISOString());
  });

  it('rejects malformed PINs', () => {
    expect(() => applyCommand(tripAt(S.DRIVER_ARRIVED), { type: 'START_TRIP', pin: '47' }, driver, now())).toThrow(/4 digits/);
    expect(generatePin(() => 7)).toBe('7777');
  });
});

describe('cancellation and reassignment', () => {
  it.each([S.REQUESTED, S.SEARCHING, S.OFFERED, S.NO_DRIVER, S.DRIVER_ASSIGNED, S.DRIVER_EN_ROUTE, S.DRIVER_ARRIVED])(
    'the passenger can cancel from %s',
    (status) => {
      const r = applyCommand(tripAt(status), { type: 'CANCEL', reason: 'changed plans' }, passenger, now());
      expect(r.trip.status).toBe(S.CANCELLED_BY_PASSENGER);
      expect(r.trip.cancelReason).toBe('changed plans');
      expect(r.events[0].data).toEqual({ by: 'passenger', reason: 'changed plans' });
    },
  );

  it('the passenger cannot cancel once the trip is in progress', () => {
    expect(() => applyCommand(tripAt(S.IN_PROGRESS), { type: 'CANCEL', reason: 'late' }, passenger, now())).toThrow(/cannot cancel from IN_PROGRESS/);
  });

  it('a driver cancelling returns the trip to the queue and clears the driver', () => {
    const r = applyCommand(tripAt(S.DRIVER_EN_ROUTE), { type: 'DRIVER_CANCEL', reason: 'FLAT_TYRE' }, driver, now());
    expect(r.trip.status).toBe(S.SEARCHING);
    expect(r.trip.driverId).toBeNull();
    expect(r.trip.offeredDriverId).toBeNull();
    expect(r.trip.pinHash).toBeNull();
    expect(r.trip.reassignments).toBe(1);
    expect(r.events[0].type).toBe('trip.reassigned');
    expect(r.events[0].data).toEqual({ previousDriverId: 'drv_1', reason: 'FLAT_TYRE', reassignments: 1 });
  });

  it('ends the trip after the reassignment budget is exhausted', () => {
    let t = tripAt(S.DRIVER_ASSIGNED);
    for (let i = 0; i < 3; i++) {
      const back = applyCommand(t, { type: 'DRIVER_CANCEL', reason: 'R1' }, driver, now());
      expect(back.trip.status).toBe(S.SEARCHING);
      const offered = step(back.trip, { type: 'OFFER', driverId: 'drv_1', offerId: `o${i}` }, system);
      t = step(offered, { type: 'ACCEPT', driverId: 'drv_1', pin: PIN }, driver);
    }
    const r = applyCommand(t, { type: 'DRIVER_CANCEL', reason: 'R4' }, driver, now());
    expect(r.trip.status).toBe(S.CANCELLED_BY_DRIVER);
    expect(r.trip.reassignments).toBe(3);
  });

  it('a passenger no-show at pickup ends the trip as cancelled by the driver', () => {
    const r = applyCommand(tripAt(S.DRIVER_ARRIVED), { type: 'DRIVER_CANCEL', reason: 'PASSENGER_NO_SHOW' }, driver, now());
    expect(r.trip.status).toBe(S.CANCELLED_BY_DRIVER);
    expect(r.trip.reassignments).toBe(0);
  });

  it('a driver may abort a trip in progress for an emergency — and a passenger may not', () => {
    const r = applyCommand(tripAt(S.IN_PROGRESS), { type: 'ABORT', reason: 'SAFETY' }, driver, now());
    expect(r.trip.status).toBe(S.CANCELLED_BY_DRIVER);
    expect(() => applyCommand(tripAt(S.IN_PROGRESS), { type: 'ABORT', reason: 'x' }, passenger, now())).toThrow(/not allowed for role passenger/);
  });
});
