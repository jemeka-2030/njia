import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import {
  DRIVER_RATING_TAGS,
  PASSENGER_RATING_TAGS,
  RatingError,
  validateComment,
  validateStars,
  validateTags,
} from '@njia/domain';
import { AuthUser } from '../common/auth.decorators.js';
import { badRequest, conflict, forbidden, notFound } from '../common/errors.js';
import { newId } from '../common/ids.js';
import { DB } from '../db/db.js';
import type { Db, Tx } from '../db/db.js';
import { TripsService } from '../trips/trips.service.js';
import { TERMINAL_STATUSES } from '@njia/domain';
import { TripStatus } from '@njia/domain';

export const RateTripSchema = z.object({
  stars: z.number().int(),
  tags: z.array(z.string().max(24)).max(8).optional(),
  comment: z.string().max(600).optional(),
});
export type RateTripBody = z.infer<typeof RateTripSchema>;

interface DriverRatingRow {
  id: string;
  stars: number;
  tags: string[];
  comment: string | null;
}

/**
 * Two-way, once-per-trip ratings on completed trips. The direction follows the
 * rater's role — a passenger rates the driver, a driver rates the passenger —
 * and the passenger's verdict feeds the driver's dispatch quality score.
 */
@Injectable()
export class RatingsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly trips: TripsService,
  ) {}

  async rate(user: AuthUser, tripId: string, body: RateTripBody): Promise<Record<string, unknown>> {
    if (user.role !== 'passenger' && user.role !== 'driver') {
      throw forbidden('CANNOT_RATE', 'Only the rider and the driver of a trip can rate it.');
    }
    let stars: number;
    let tags: string[];
    let comment: string | null;
    try {
      stars = validateStars(body.stars);
      tags = validateTags(body.tags, user.role === 'passenger' ? DRIVER_RATING_TAGS : PASSENGER_RATING_TAGS);
      comment = validateComment(body.comment);
    } catch (e) {
      if (e instanceof RatingError) throw badRequest('VALIDATION', e.message);
      throw e;
    }

    return this.db.tx(async (q) => {
      const trip = await this.trips.getRow(q, tripId, true);
      if (!trip) throw notFound('Trip');
      if (!TERMINAL_STATUSES.has(trip.status)) {
        throw conflict('TRIP_NOT_COMPLETED', 'Rate the ride once it is over — not before, not during.');
      }
      const table = user.role === 'passenger' ? 'driver_ratings' : 'passenger_ratings';
      // Only the person on the matching side of this very trip may rate it.
      if (user.role === 'passenger' && trip.passenger_id !== user.userId) {
        throw forbidden('NOT_PARTICIPANT', 'This trip is not yours.');
      }
      if (user.role === 'driver' && trip.driver_id !== user.userId) {
        throw forbidden('NOT_PARTICIPANT', 'This is not your trip.');
      }
      if (user.role === 'passenger' && !trip.driver_id) {
        throw conflict('NO_DRIVER_TO_RATE', 'This trip never had a driver to rate.');
      }
      const existing = (await q<{ id: string }>(`select id from ${table} where trip_id = $1`, [tripId])).rows[0];
      if (existing) throw conflict('ALREADY_RATED', 'This trip has already been rated.');

      const ratingId = newId('rating');
      const counterparty = user.role === 'passenger' ? trip.driver_id! : trip.passenger_id;
      await q(
        `insert into ${table} (id, trip_id, ${user.role === 'passenger' ? 'driver_id, passenger_id' : 'passenger_id, driver_id'}, stars, tags, comment) values ($1,$2,$3,$4,$5,$6::jsonb,$7)`,
        [ratingId, tripId, counterparty, user.userId, stars, JSON.stringify(tags), comment],
      );
      return { ratingId, tripId, stars, tags, comment, direction: user.role === 'passenger' ? 'passenger_to_driver' : 'driver_to_passenger' };
    });
  }

  /** Both sides' verdicts on one trip — what each participant may see. */
  async forTrip(user: AuthUser, tripId: string): Promise<Record<string, unknown>> {
    const trip = await this.trips.getFor(user, tripId);
    const driverRow = (await this.db.query<DriverRatingRow>('select id, stars, tags, comment from driver_ratings where trip_id = $1', [tripId])).rows[0];
    const passengerRow = (await this.db.query<DriverRatingRow>('select id, stars, tags, comment from passenger_ratings where trip_id = $1', [tripId])).rows[0];
    const present = (r: DriverRatingRow | undefined) => (r ? { stars: r.stars, tags: r.tags, comment: r.comment } : null);
    return {
      tripId,
      status: trip.status,
      rateable: trip.status === TripStatus.COMPLETED,
      passengerToDriver: present(driverRow),
      driverToPassenger: present(passengerRow),
    };
  }
}
