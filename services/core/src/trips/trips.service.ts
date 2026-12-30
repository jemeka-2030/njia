import { createHmac } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import {
  Actor,
  FareBreakdown,
  Quote,
  Settlement,
  Trip,
  TripCommand,
  TERMINAL_STATUSES as TERMINAL,
  TripEvent,
  TripStatus,
  applyCommand,
  computeFare,
  createTrip,
  explainFareChange,
  settleTrip,
  tripCompletionEntry,
  validateQuote,
} from '@njia/domain';
import { z } from 'zod';
import { ConfigService } from '../config/env.js';
import { AuthUser, Role } from '../common/auth.decorators.js';
import { AppError, badRequest, conflict, forbidden, notFound } from '../common/errors.js';
import { newId } from '../common/ids.js';
import { DB } from '../db/db.js';
import type { Db, QueryFn, Tx } from '../db/db.js';

import { activeFareRule } from '../pricing/pricing.service.js';
import { postEntry } from '../ledger/sql-ledger.js';
import { OutboxService } from '../outbox/outbox.service.js';

export const SYSTEM: Actor = { role: 'system', userId: 'dispatch' };
export const STAFF_ROLES: ReadonlyArray<Role> = ['support', 'safety', 'admin', 'finance'];
export const isStaff = (user: AuthUser) => STAFF_ROLES.includes(user.role);

export const actorOf = (user: AuthUser): Actor => ({ role: user.role === 'driver' || user.role === 'admin' ? user.role : 'passenger', userId: user.userId });

export const BookTripSchema = z.object({ quoteId: z.string().regex(/^quote_[a-z0-9]{6,24}$/), paymentMethod: z.enum(['cash', 'mpesa']) });
export type BookTripBody = z.infer<typeof BookTripSchema>;
export const CompleteTripSchema = z.object({
  distanceMeters: z.number().int().min(0).max(600_000),
  durationSeconds: z.number().int().min(0).max(86_400),
  waitingMinutes: z.number().int().min(0).max(180).default(0),
});
export type CompleteTripBody = z.infer<typeof CompleteTripSchema>;

export interface TripRow {
  id: string;
  passenger_id: string;
  driver_id: string | null;
  offered_driver_id: string | null;
  offer_id: string | null;
  status: TripStatus;
  trip_class: Trip['tripClass'];
  pickup: Trip['pickup'];
  destination: Trip['destination'];
  stops: Trip['stops'];
  quote_id: string;
  quoted_minor: number;
  payment_method: Trip['paymentMethod'];
  payment_state: Trip['paymentState'];
  pin_hash: string | null;
  pin_attempts: number;
  cancel_reason: string | null;
  reassignments: number;
  final_breakdown: FareBreakdown | null;
  settlement: Settlement | null;
  fare_change: Trip['fareChange'];
  created_at: Date;
  updated_at: Date;
  started_at: Date | null;
  completed_at: Date | null;
}

export const toTrip = (r: TripRow): Trip => ({
  id: r.id,
  passengerId: r.passenger_id,
  driverId: r.driver_id,
  offeredDriverId: r.offered_driver_id,
  offerId: r.offer_id,
  status: r.status,
  tripClass: r.trip_class,
  pickup: r.pickup,
  destination: r.destination,
  stops: r.stops ?? [],
  quoteId: r.quote_id,
  quotedMinor: r.quoted_minor,
  paymentMethod: r.payment_method,
  paymentState: r.payment_state,
  pinHash: r.pin_hash,
  pinAttempts: r.pin_attempts,
  cancelReason: r.cancel_reason,
  reassignments: r.reassignments,
  finalBreakdown: r.final_breakdown,
  settlement: r.settlement,
  fareChange: r.fare_change ?? null,
  createdAt: new Date(r.created_at).toISOString(),
  updatedAt: new Date(r.updated_at).toISOString(),
  startedAt: r.started_at ? new Date(r.started_at).toISOString() : null,
  completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : null,
});

/** Domain rejection → API error; the code stays visible to the apps. */
const mapTransitionError = (e: Error & { code?: string }): AppError => {
  const code = e.code ?? 'ILLEGAL_TRANSITION';
  if (code === 'PIN_INVALID') return new AppError(422, code, e.message);
  if (code === 'PIN_LOCKED') return new AppError(423, code, e.message);
  if (code === 'FORBIDDEN_ACTOR' || code === 'NOT_OFFERED_DRIVER' || code === 'NOT_ASSIGNED_DRIVER') return forbidden(code, e.message);
  return conflict(code, e.message);
};

/** Postgres unique violations become honest 409s instead of 500s. */
export function mapPgError(e: unknown): unknown {
  const err = e as { code?: string; constraint?: string };
  if (err?.code === '23505') {
    if (err.constraint === 'trips_one_active_per_passenger') return conflict('ACTIVE_TRIP_EXISTS', 'You already have an active trip. Finish or cancel it first.');
    if (err.constraint === 'trips_one_active_per_driver') return conflict('DRIVER_BUSY', 'You already have an active trip.');
    return conflict('DUPLICATE', 'This already exists.');
  }
  return e;
}

export type TripResultWithEvents = { trip: Trip; events: TripEvent[] };

@Injectable()
export class TripsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly outbox: OutboxService,
    private readonly config: ConfigService,
  ) {}

  /** The pickup PIN is derived from the server secret and the trip id — never stored in clear. */
  pinFor(tripId: string): string {
    const digest = createHmac('sha256', `${this.config.get('JWT_SECRET')}:njia-pin`).update(tripId).digest();
    return String(digest.readUInt32BE(0) % 10_000).padStart(4, '0');
  }

  async book(passenger: AuthUser, body: BookTripBody): Promise<Trip> {
    try {
      return await this.db.tx(async (q) => {
        const quote = await this.quoteIn(q, body.quoteId);
        if (quote.passengerId !== passenger.userId) throw notFound('Quote');
        const rule = await activeFareRule(q);
        const check = validateQuote(quote, rule, { tripClass: quote.tripClass, origin: quote.origin, destination: quote.destination, stops: quote.stops }, new Date());
        if (!check.ok) {
          const messages: Record<string, string> = {
            QUOTE_EXPIRED: 'Your quote expired. Get a new one.',
            QUOTE_OUTDATED: 'Fares changed since your quote. Get a new one.',
            QUOTE_TAMPERED: 'This quote is not valid. Get a new one.',
            QUOTE_MISMATCH: 'This quote does not match your trip.',
          };
          throw conflict(check.reason, messages[check.reason], { newQuoteNeeded: true });
        }
        const trip = createTrip({
          id: newId('trip'),
          passengerId: passenger.userId,
          quote,
          pickup: quote.origin,
          destination: quote.destination,
          stops: quote.stops,
          paymentMethod: body.paymentMethod,
          now: new Date(),
        });
        await q(
          `insert into trips (id, passenger_id, status, trip_class, pickup, destination, stops, quote_id, quoted_minor, payment_method, created_at, updated_at)
           values ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,$8,$9,$10,$11,$11)`,
          [trip.id, trip.passengerId, trip.status, trip.tripClass, JSON.stringify(trip.pickup), JSON.stringify(trip.destination), JSON.stringify(trip.stops), trip.quoteId, trip.quotedMinor, trip.paymentMethod, trip.createdAt],
        );
        const r = await this.apply(q, trip.id, () => ({ command: { type: 'START_SEARCH' }, actor: SYSTEM }));
        return r.trip;
      });
    } catch (e) {
      throw mapPgError(e);
    }
  }

  async getRow(q: QueryFn, tripId: string, lock = false): Promise<TripRow | null> {
    const res = await q<TripRow>(`select * from trips where id = $1${lock ? ' for update' : ''}`, [tripId]);
    return res.rows[0] ?? null;
  }

  async get(tripId: string): Promise<Trip | null> {
    const row = await this.getRow(this.db.query, tripId);
    return row ? toTrip(row) : null;
  }

  /** A participant of the trip, or staff, may view it. */
  async getFor(user: AuthUser, tripId: string): Promise<Trip> {
    const trip = await this.get(tripId);
    if (!trip) throw notFound('Trip');
    if (!isStaff(user) && user.userId !== trip.passengerId && user.userId !== trip.driverId && user.userId !== trip.offeredDriverId) {
      throw forbidden('NOT_PARTICIPANT', 'This trip is not yours.');
    }
    return user.role === 'driver' ? this.presentForDriver(trip) : trip;
  }

  /**
   * The staged-destination promise, enforced by the server rather than
   * trusted to a UI: until the meter starts, the driver's view of the
   * destination is a zone, never an address or a coordinate. The full
   * reveal arrives with the pickup PIN (IN_PROGRESS), not before.
   */
  presentForDriver(t: Trip): Trip {
    const started = t.status === TripStatus.IN_PROGRESS || t.status === TripStatus.COMPLETED;
    if (started) return { ...t, destinationMasked: false };
    return {
      ...t,
      destination: { lat: 0, lng: 0 },
      stops: [],
      destinationMasked: true,
    };
  }

  /**
   * The caller's one live trip, if any — the app's resume point after a
   * restart. NO_DRIVER counts as live: the passenger still has a decision
   * to make there. The partial unique indexes guarantee at most one.
   */
  async activeFor(user: AuthUser): Promise<{ trip: Trip | null; pin?: string }> {
    const column = user.role === 'driver' ? 'driver_id' : 'passenger_id';
    const row = (
      await this.db.query<TripRow>(`select * from trips where ${column} = $1 and status <> all ($2::text[]) order by updated_at desc limit 1`, [
        user.userId,
        [...TERMINAL],
      ])
    ).rows[0];
    if (!row) return { trip: null };
    const trip = user.role === 'driver' ? this.presentForDriver(toTrip(row)) : toTrip(row);
    // The passenger sees their PIN again so a restart never loses it.
    return user.userId === trip.passengerId && trip.status !== TripStatus.CANCELLED_BY_PASSENGER
      ? { trip, pin: this.pinFor(trip.id) }
      : { trip };
  }

  /**
   * The passenger's past trips — the receipt drawer. One page at a time,
   * newest first, keyed by `before` (an ISO timestamp) so no page ever
   * skips or repeats a trip that lands mid-scroll.
   */
  async history(
    passenger: AuthUser,
    limit: number,
    before?: string,
  ): Promise<{ trips: Array<Record<string, unknown>>; nextBefore: string | null }> {
    const at = before ? new Date(before) : null;
    if (at && Number.isNaN(at.getTime())) throw badRequest('VALIDATION', 'before must be an ISO timestamp.');
    const rows = (
      await this.db.query<{
        id: string;
        status: string;
        trip_class: string;
        pickup_name: string | null;
        destination_name: string | null;
        quoted_minor: number;
        total_minor: number | null;
        payment_method: string;
        payment_state: string;
        created_at: Date;
        completed_at: Date | null;
        my_stars: number | null;
      }>(
        `select t.id, t.status, t.trip_class,
                t.pickup->>'name' as pickup_name, t.destination->>'name' as destination_name,
                t.quoted_minor, (t.final_breakdown->>'totalMinor')::int as total_minor,
                t.payment_method, t.payment_state, t.created_at, t.completed_at,
                r.stars as my_stars
           from trips t left join driver_ratings r on r.trip_id = t.id
          where t.passenger_id = $1 and t.status = any ($2::text[]) and ($3::timestamptz is null or t.created_at < $3)
          order by t.created_at desc
          limit $4`,
        [passenger.userId, [...TERMINAL], at?.toISOString() ?? null, limit],
      )
    ).rows;
    const nextBefore = rows.length === limit ? new Date(rows[rows.length - 1].created_at).toISOString() : null;
    return {
      trips: rows.map((r) => ({
        tripId: r.id,
        status: r.status,
        tripClass: r.trip_class,
        pickupName: r.pickup_name,
        destinationName: r.destination_name,
        quotedMinor: r.quoted_minor,
        totalMinor: r.total_minor ?? r.quoted_minor,
        paymentMethod: r.payment_method,
        paymentState: r.payment_state,
        createdAt: new Date(r.created_at).toISOString(),
        completedAt: r.completed_at ? new Date(r.completed_at).toISOString() : null,
        myRatingStars: r.my_stars,
      })),
      nextBefore,
    };
  }

  /** Loads, applies, persists and emits — inside the caller's transaction, with the row locked. */
  async apply(q: Tx, tripId: string, make: (trip: Trip) => { command: TripCommand; actor: Actor }): Promise<TripResultWithEvents> {
    const row = await this.getRow(q, tripId, true);
    if (!row) throw notFound('Trip');
    const trip = toTrip(row);
    let applied: { trip: Trip; events: TripEvent[] };
    let commandType: TripCommand['type'] | null = null;
    try {
      const { command, actor } = make(trip);
      commandType = command.type;
      const result = applyCommand(trip, command, actor, new Date());
      applied = { trip: result.trip, events: result.events };
    } catch (e) {
      const err = e as Error & { partial?: { trip: Trip; events: TripEvent[] } };
      if (err.partial) {
        await this.persist(q, err.partial.trip);
        await this.persistEvents(q, err.partial.trip.id, err.partial.events);
      }
      if (err.partial || (e as { name?: string }).name === 'TripTransitionError') throw mapTransitionError(e as Error & { code?: string });
      throw e;
    }
    await this.persist(q, applied.trip);
    await this.persistEvents(q, applied.trip.id, applied.events);
    await this.syncDriver(q, applied.trip, trip);
    // A cancelled trip closes any offer still open, so no driver is shown a dead offer.
    if (TERMINAL.has(applied.trip.status)) {
      await q("update offers set outcome = 'LOST', settled_at = now() where trip_id = $1 and outcome is null", [tripId]);
    }
    // A trip returning to the queue because its driver cancelled, or re-queued by
    // a retry, starts a fresh search — the old offer round is discarded.
    if (applied.trip.status === TripStatus.SEARCHING && trip.status !== TripStatus.SEARCHING && (commandType === 'RETRY' || commandType === 'DRIVER_CANCEL')) {
      await q('delete from dispatch_rounds where trip_id = $1', [tripId]);
    }
    return applied;
  }

  async persist(q: QueryFn, t: Trip): Promise<void> {
    await q(
      `update trips set driver_id=$2, offered_driver_id=$3, offer_id=$4, status=$5, payment_state=$6, pin_hash=$7, pin_attempts=$8, cancel_reason=$9, reassignments=$10,
         final_breakdown=$11::jsonb, settlement=$12::jsonb, started_at=$13, completed_at=$14, updated_at=$15 where id=$1`,
      [t.id, t.driverId, t.offeredDriverId, t.offerId, t.status, t.paymentState, t.pinHash, t.pinAttempts, t.cancelReason, t.reassignments, t.finalBreakdown ? JSON.stringify(t.finalBreakdown) : null, t.settlement ? JSON.stringify(t.settlement) : null, t.startedAt, t.completedAt, t.updatedAt],
    );
  }

  async persistEvents(q: QueryFn, tripId: string, events: TripEvent[]): Promise<void> {
    if (!events.length) return;
    const seqRes = await q<{ next: string }>('select (coalesce(max(seq), 0) + 1)::text as next from trip_events where trip_id = $1', [tripId]);
    let seq = Number(seqRes.rows[0].next);
    for (const e of events) {
      await q('insert into trip_events (trip_id, seq, type, status, actor, at, data) values ($1,$2,$3,$4,$5::jsonb,$6,$7::jsonb)', [tripId, seq, e.type, e.status, JSON.stringify(e.actor), e.at, JSON.stringify(e.data)]);
      await this.outbox.enqueue(q, 'trip.event', { ...e, seq });
      seq += 1;
    }
  }

  /** Keeps the driver's active_trip_id in step with the trip's lifecycle. */
  async syncDriver(q: QueryFn, after: Trip, before: Trip): Promise<void> {
    const released = [TripStatus.SEARCHING, TripStatus.COMPLETED, TripStatus.CANCELLED_BY_PASSENGER, TripStatus.CANCELLED_BY_DRIVER].includes(after.status);
    if (before.driverId && released) {
      await q('update drivers set active_trip_id = null, last_trip_completed_at = case when $3 then now() else last_trip_completed_at end, updated_at = now() where user_id = $1 and active_trip_id = $2', [before.driverId, after.id, after.status === TripStatus.COMPLETED]);
    }
    if (after.status === TripStatus.DRIVER_ASSIGNED && after.driverId) {
      await q('update drivers set active_trip_id = $2, updated_at = now() where user_id = $1', [after.driverId, after.id]);
    }
  }

  async events(tripId: string, after = 0): Promise<Array<TripEvent & { seq: number }>> {
    const res = await this.db.query<{ seq: string; type: string; status: TripStatus; actor: Actor; at: Date; data: Record<string, unknown> }>('select seq, type, status, actor, at, data from trip_events where trip_id = $1 and seq > $2 order by seq', [tripId, after]);
    return res.rows.map((r) => ({ type: r.type as TripEvent['type'], tripId, status: r.status, actor: r.actor, at: new Date(r.at).toISOString(), data: r.data, seq: Number(r.seq) }));
  }

  private async assertPassenger(tripId: string, user: AuthUser): Promise<void> {
    const row = await this.getRow(this.db.query, tripId);
    if (!row) throw notFound('Trip');
    if (row.passenger_id !== user.userId) throw forbidden('NOT_PARTICIPANT', 'This trip is not yours.');
  }

  private async assertDriver(tripId: string, user: AuthUser): Promise<void> {
    const row = await this.getRow(this.db.query, tripId);
    if (!row) throw notFound('Trip');
    if (row.driver_id !== user.userId) throw forbidden('NOT_ASSIGNED_DRIVER', 'Only the assigned driver may do that.');
  }

  private async requireDriver(q: Tx, tripId: string, user: AuthUser): Promise<Trip> {
    const t = await this.getRow(q, tripId, true);
    if (!t) throw notFound('Trip');
    const trip = toTrip(t);
    if (trip.driverId !== user.userId) throw forbidden('NOT_ASSIGNED_DRIVER', 'Only the assigned driver may do that.');
    return trip;
  }

  /**
   * Runs a user command in one transaction. A domain rejection (wrong PIN,
   * illegal transition) has usually persisted a side effect such as a failed
   * attempt counter, so the transaction commits and the error is raised after.
   */
  private async runCommand(tripId: string, make: (trip: Trip) => { command: TripCommand; actor: Actor }): Promise<Trip> {
    let failure: AppError | null = null;
    const trip = await this.db.tx(async (q) => {
      try {
        return (await this.apply(q, tripId, make)).trip;
      } catch (e) {
        if (e instanceof AppError) {
          failure = e;
          return null;
        }
        throw e;
      }
    });
    if (failure) throw failure;
    return trip!;
  }

  async cancel(user: AuthUser, tripId: string, reason: string): Promise<Trip> {
    await this.assertPassenger(tripId, user);
    return this.runCommand(tripId, () => ({ command: { type: 'CANCEL', reason: `PASSENGER: ${reason}`.slice(0, 120) }, actor: actorOf(user) }));
  }

  async retry(user: AuthUser, tripId: string): Promise<Trip> {
    await this.assertPassenger(tripId, user);
    return this.runCommand(tripId, () => ({ command: { type: 'RETRY' }, actor: actorOf(user) }));
  }

  async startPickup(user: AuthUser, tripId: string): Promise<Trip> {
    await this.assertDriver(tripId, user);
    return this.runCommand(tripId, () => ({ command: { type: 'START_PICKUP' }, actor: actorOf(user) }));
  }

  async arrive(user: AuthUser, tripId: string): Promise<Trip> {
    await this.assertDriver(tripId, user);
    return this.runCommand(tripId, () => ({ command: { type: 'ARRIVE' }, actor: actorOf(user) }));
  }

  async driverCancel(user: AuthUser, tripId: string, reason: string): Promise<Trip> {
    await this.assertDriver(tripId, user);
    return this.runCommand(tripId, () => ({ command: { type: 'DRIVER_CANCEL', reason: reason.slice(0, 60) }, actor: actorOf(user) }));
  }

  /** Driver types the passenger's PIN to start the meter. */
  async startTrip(user: AuthUser, tripId: string, pin: string): Promise<Trip> {
    await this.assertDriver(tripId, user);
    return this.runCommand(tripId, () => ({ command: { type: 'START_TRIP', pin }, actor: actorOf(user) }));
  }

  /** Ends the trip: recomputes the fare from the real route, explains any change, settles the driver, posts the ledger. */
  async completeTrip(user: AuthUser, tripId: string, body: CompleteTripBody): Promise<{ trip: Trip; fareChange: ReturnType<typeof explainFareChange> | null }> {
    return this.db.tx(async (q) => {
      const trip = await this.requireDriver(q, tripId, user);
      const rule = await activeFareRule(q);
      const actual = { distanceMeters: body.distanceMeters, durationSeconds: body.durationSeconds, waitingMinutes: body.waitingMinutes, startedAt: trip.startedAt ?? trip.createdAt };
      const finalBreakdown = computeFare(rule, trip.tripClass, actual);
      const quote = await this.quoteIn(q, trip.quoteId);
      const fareChange = explainFareChange(quote, actual, rule, 500);
      const terms = await q<{ platform_fee_bps: number; fixed_fee_minor: number }>('select platform_fee_bps, fixed_fee_minor from drivers where user_id = $1', [user.userId]);
      const settlement = settleTrip(finalBreakdown.totalMinor, finalBreakdown.currency, {
        platformFeeBps: terms.rows[0].platform_fee_bps,
        fixedFeeMinor: terms.rows[0].fixed_fee_minor,
        effectiveFrom: '',
        termsVersion: 1,
      });
      const { trip: completed } = await this.apply(q, tripId, () => ({ command: { type: 'COMPLETE', finalBreakdown, settlement }, actor: actorOf(user) }));
      // Keep the delta report with the receipt: "why your fare changed", line by line.
      await q('update trips set fare_change = $2::jsonb where id = $1', [tripId, JSON.stringify(fareChange)]);
      // Cash is collected in the driver's hand: the trip is paid, and the ledger knows who holds the money.
      if (trip.paymentMethod === 'cash') {
        const cashCompleted = { ...completed, paymentState: 'paid' as const };
        await this.persist(q, cashCompleted);
        await postEntry(
          q,
          tripCompletionEntry({
            tripId: trip.id,
            paymentMethod: 'cash',
            totalMinor: finalBreakdown.totalMinor,
            platformFeeMinor: settlement.platformFeeMinor,
            driverId: user.userId,
            at: cashCompleted.completedAt!,
          }),
        );
        return { trip: cashCompleted, fareChange };
      }
      return { trip: completed, fareChange };
    });
  }

  /** Ledger posting for an M-Pesa trip once the payment is verified. Idempotent on the trip. */
  async postMpesaCompletion(q: Tx, tripId: string): Promise<void> {
    const row = await this.getRow(q, tripId, true);
    if (!row || !row.final_breakdown || !row.settlement || !row.driver_id) throw conflict('TRIP_NOT_COMPLETED', 'The trip has no final fare yet.');
    await postEntry(
      q,
      tripCompletionEntry({
        tripId,
        paymentMethod: 'mpesa',
        totalMinor: row.final_breakdown.totalMinor,
        platformFeeMinor: row.settlement.platformFeeMinor,
        driverId: row.driver_id,
        at: new Date(row.completed_at!).toISOString(),
      }),
    );
  }

  /** Marks a trip's payment state and emits `trip.payment_updated`. */
  async setPaymentState(q: Tx, tripId: string, state: Trip['paymentState'], detail: Record<string, unknown> = {}): Promise<void> {
    const row = await this.getRow(q, tripId, true);
    if (!row) throw notFound('Trip');
    await q('update trips set payment_state = $2, updated_at = now() where id = $1', [tripId, state]);
    const seq = Number((await q<{ next: string }>('select (coalesce(max(seq), 0) + 1)::text as next from trip_events where trip_id = $1', [tripId])).rows[0].next);
    await q('insert into trip_events (trip_id, seq, type, status, actor, at, data) values ($1,$2,$3,$4,$5::jsonb,now(),$6::jsonb)', [tripId, seq, 'trip.payment_updated', row.status, JSON.stringify(SYSTEM), JSON.stringify({ state, ...detail })]);
    await this.outbox.enqueue(q, 'trip.event', { type: 'trip.payment_updated', tripId, status: row.status, actor: SYSTEM, at: new Date().toISOString(), data: { state, ...detail }, seq });
  }

  private async quoteIn(q: QueryFn, id: string): Promise<Quote & { passengerId: string }> {
    const res = await q<{ passenger_id: string; rule_id: string; rule_version: number; currency: string; trip_class: Quote['tripClass']; origin: Quote['origin']; destination: Quote['destination']; stops: Quote['stops']; estimate: Quote['estimate']; breakdown: Quote['breakdown']; total_minor: number; issued_at: Date; expires_at: Date; fingerprint: string }>(
      'select * from quotes where id = $1',
      [id],
    );
    const r = res.rows[0];
    if (!r) throw notFound('Quote');
    return {
      id,
      passengerId: r.passenger_id,
      ruleId: r.rule_id,
      ruleVersion: r.rule_version,
      currency: r.currency as Quote['currency'],
      tripClass: r.trip_class,
      origin: r.origin,
      destination: r.destination,
      stops: r.stops ?? [],
      estimate: r.estimate,
      breakdown: r.breakdown,
      totalMinor: r.total_minor,
      issuedAt: new Date(r.issued_at).toISOString(),
      expiresAt: new Date(r.expires_at).toISOString(),
      fingerprint: r.fingerprint,
    };
  }
}
