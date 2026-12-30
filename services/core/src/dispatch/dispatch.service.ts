import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { Actor, Candidate, OfferRound, RankReason, Trip, TripStatus, attemptsMade, checkEligibility, currentOffer, expireIfStale, openRound, qualityFromRatings, rankCandidates, settleTrip, settle as settleRoundFn } from '@njia/domain';
import { ConfigService } from '../config/env.js';
import { conflict, notFound } from '../common/errors.js';
import { boundingBox, distanceMeters } from '../common/geo.js';
import { DB } from '../db/db.js';
import type { Db, Tx } from '../db/db.js';

import { loadSnapshot } from '../drivers/drivers.service.js';
import { MapProvider } from '../pricing/map.provider.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { SYSTEM as TRIPS_SYSTEM, TripsService, toTrip } from '../trips/trips.service.js';

export interface OfferRow {
  id: string;
  trip_id: string;
  driver_id: string;
  round_index: number;
  outcome: string | null;
  offered_at: Date;
  expires_at: Date;
  settled_at: Date | null;
  meta: { reasons?: RankReason[] };
}

interface RoundRow {
  trip_id: string;
  tag: string;
  candidates: Array<{ driverId: string; reasons: RankReason[] }>;
  ttl_ms: number;
  status: 'open' | 'matched' | 'exhausted';
  attempts: OfferRound['attempts'];
}

/** How Line-up ranked this batch — recorded for the fairness audit. */
interface DecisionAudit {
  tripId: string;
  considered: number;
  eligible: number;
  excluded: Array<{ driverId: string; reason: string }>;
  offered: Array<{ driverId: string; reasons: RankReason[] }>;
}

/**
 * Dispatch: finds eligible drivers near the pickup, ranks them (the fair queue)
 * and offers the trip one driver at a time until someone accepts.
 * All state changes happen inside one transaction per trip with the row locked.
 */
@Injectable()
export class DispatchService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DispatchService.name);
  private timer: NodeJS.Timeout | null = null;
  private ticking = false;

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly trips: TripsService,
    private readonly map: MapProvider,
    private readonly outbox: OutboxService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => void this.tick().catch((e) => this.logger.warn(`dispatch tick failed: ${(e as Error).message}`)), this.config.get('DISPATCH_TICK_MS'));
    this.timer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  /** One scheduler pass. Safe to call from tests and from the interval. */
  async tick(): Promise<number> {
    if (this.ticking) return 0;
    this.ticking = true;
    let processed = 0;
    try {
      const ids = await this.db.query<{ id: string }>("select id from trips where status in ('SEARCHING', 'OFFERED') order by created_at limit 200");
      for (const { id } of ids.rows) {
        try {
          if (await this.db.tx((q) => this.processTrip(q, id))) processed += 1;
        } catch (e) {
          this.logger.warn(`dispatch for ${id} skipped: ${(e as Error).message}`);
        }
      }
    } finally {
      this.ticking = false;
    }
    return processed;
  }

  async processTrip(q: Tx, tripId: string): Promise<boolean> {
    const lock = await q('select id from trips where id = $1 and status in ($2, $3) for update skip locked', [tripId, TripStatus.SEARCHING, TripStatus.OFFERED]);
    if (!lock.rowCount) return false;
    const now = Date.now();
    const ttl = this.config.get('DISPATCH_TTL_MS');
    const row = (await q<RoundRow>('select * from dispatch_rounds where trip_id = $1 for update', [tripId])).rows[0];
    let round: OfferRound | null = row ? this.toRound(row) : null;
    if (!round) {
      const trip = await this.lockedTrip(q, tripId);
      if (!trip || trip.status !== TripStatus.SEARCHING) return false;
      const ranked = await this.findCandidates(q, trip, now);
      // A fresh random tag makes this round's offer ids unique across reassignments and retries.
      round = openRound(tripId, ranked.map((c) => c.driverId), ttl, now, randomBytes(3).toString('hex'));
      await this.saveRound(q, round, now, ranked);
    } else {
      const next = expireIfStale(round, now);
      if (next !== round) {
        round = next;
        await this.saveRound(q, round, now);
      }
    }
    await this.syncOffers(q, round, now);
    await this.syncTrip(q, tripId, round);
    return true;
  }

  // ---------- state helpers ----------

  private async lockedTrip(q: Tx, tripId: string): Promise<Trip | null> {
    const row = await this.trips.getRow(q, tripId, true);
    return row ? toTrip(row) : null;
  }

  private toRound(row: RoundRow): OfferRound {
    return { tripId: row.trip_id, tag: row.tag, candidateIds: row.candidates.map((c) => c.driverId), ttlMs: row.ttl_ms, status: row.status, attempts: row.attempts };
  }

  private async saveRound(q: Tx, round: OfferRound, now: number, ranked?: RoundRow['candidates']): Promise<void> {
    const row = (await q<{ candidates: RoundRow['candidates'] }>('select candidates from dispatch_rounds where trip_id = $1 for update', [round.tripId])).rows[0];
    const candidates = row?.candidates ?? ranked ?? [];
    const merged = round.candidateIds.map((driverId) => candidates.find((c) => c.driverId === driverId) ?? { driverId, reasons: [] });
    await q(
      'insert into dispatch_rounds (trip_id, tag, candidates, ttl_ms, status, attempts, updated_at) values ($1, $2, $3::jsonb, $4, $5, $6::jsonb, $7) on conflict (trip_id) do update set tag = excluded.tag, candidates = excluded.candidates, ttl_ms = excluded.ttl_ms, status = excluded.status, attempts = excluded.attempts, updated_at = excluded.updated_at',
      [round.tripId, round.tag, JSON.stringify(merged), round.ttlMs, round.status, JSON.stringify(round.attempts), new Date(now)],
    );
  }

  /** Keeps the offers table (what drivers see) in step with the round. */
  private async syncOffers(q: Tx, round: OfferRound, now: number): Promise<void> {
    const cur = currentOffer(round);
    await q("update offers set outcome = 'EXPIRED', settled_at = coalesce(settled_at, $3) where trip_id = $1 and outcome is null and id <> $2", [round.tripId, cur?.offerId ?? '', new Date(now)]);
    if (!cur) return;
    const candidates = (await q<{ candidates: RoundRow['candidates'] }>('select candidates from dispatch_rounds where trip_id = $1', [round.tripId])).rows[0]?.candidates ?? [];
    await q(
      'insert into offers (id, trip_id, driver_id, round_index, offered_at, expires_at, meta) values ($1, $2, $3, $4, $5, $6, $7::jsonb) on conflict (id) do nothing',
      [cur.offerId, round.tripId, cur.driverId, round.attempts.length - 1, new Date(cur.offeredAtMs), new Date(cur.expiresAtMs), JSON.stringify({ reasons: candidates.find((c) => c.driverId === cur.driverId)?.reasons ?? [] })],
    );
  }

  /** Moves the trip to reflect the round: offered to the current driver, or no-driver-found. */
  private async syncTrip(q: Tx, tripId: string, round: OfferRound): Promise<void> {
    let trip = await this.lockedTrip(q, tripId);
    if (!trip) return;
    if (round.status === 'exhausted') {
      if (trip.status === TripStatus.OFFERED) {
        trip = (await this.trips.apply(q, tripId, (t) => ({ command: { type: 'OFFER_CLOSED', driverId: t.offeredDriverId!, outcome: 'EXPIRED' }, actor: TRIPS_SYSTEM }))).trip;
      }
      if (trip.status === TripStatus.SEARCHING) {
        await this.trips.apply(q, tripId, () => ({ command: { type: 'NO_DRIVER_FOUND', attempts: attemptsMade(round) }, actor: TRIPS_SYSTEM }));
      }
      return;
    }
    const cur = currentOffer(round)!;
    if (trip.status === TripStatus.SEARCHING || trip.offerId !== cur.offerId) {
      if (trip.status === TripStatus.OFFERED) {
        trip = (await this.trips.apply(q, tripId, (t) => ({ command: { type: 'OFFER_CLOSED', driverId: t.offeredDriverId!, outcome: 'EXPIRED' }, actor: TRIPS_SYSTEM }))).trip;
      }
      if (trip.status === TripStatus.SEARCHING) {
        await this.trips.apply(q, tripId, () => ({ command: { type: 'OFFER', driverId: cur.driverId, offerId: cur.offerId }, actor: TRIPS_SYSTEM }));
      }
    }
  }

  // ---------- candidate search ----------

  /** Pre-filters by box and freshness in SQL, then applies eligibility and ranking. */
  private async findCandidates(q: Tx, trip: Trip, now: number): Promise<RoundRow['candidates']> {
    const radius = this.config.get('DISPATCH_RADIUS_METERS');
    const bb = boundingBox(trip.pickup.lat, trip.pickup.lng, radius);
    const rows = await q<{ id: string; lat: number; lng: number; idle: number; accepted: number; declined: number; avg_stars: number | null; rating_count: number }>(
      `select d.user_id as id, d.lat, d.lng,
              coalesce(extract(epoch from now() - d.last_trip_completed_at), extract(epoch from now() - s.online_at), 0)::int as idle,
              (select count(*) from offers o where o.driver_id = d.user_id and o.outcome = 'ACCEPTED' and o.offered_at > now() - interval '7 days')::int as accepted,
              (select count(*) from offers o where o.driver_id = d.user_id and o.outcome = 'DECLINED' and o.offered_at > now() - interval '7 days')::int as declined,
              (select avg(r.stars)::float8 from driver_ratings r where r.driver_id = d.user_id and r.created_at > now() - interval '30 days') as avg_stars,
              (select count(*)::int from driver_ratings r where r.driver_id = d.user_id and r.created_at > now() - interval '30 days') as rating_count
         from drivers d left join lateral (
           select online_at from availability_sessions a where a.driver_id = d.user_id order by online_at desc limit 1
         ) s on true
        where d.online and d.status = 'verified' and d.active_trip_id is null
          and not exists (select 1 from offers o where o.driver_id = d.user_id and o.outcome is null and o.expires_at > now())
          and d.lat is not null and d.lat between $1 and $2 and d.lng between $3 and $4
          and d.location_at > to_timestamp($5 / 1000.0)
          and (d.rest_locked_until is null or d.rest_locked_until <= now())
        limit $6`,
      [bb.minLat, bb.maxLat, bb.minLng, bb.maxLng, now - this.config.get('LOCATION_STALE_MS'), this.config.get('DISPATCH_MAX_CANDIDATES') * 3],
    );
    const candidates: Candidate[] = [];
    const excluded: DecisionAudit['excluded'] = [];
    for (const r of rows.rows) {
      const snap = await loadSnapshot(q, r.id);
      const eligibility = snap ? checkEligibility(snap, { now, tripClass: trip.tripClass, staleAfterMs: this.config.get('LOCATION_STALE_MS') }) : null;
      if (!snap || !eligibility?.ok) {
        excluded.push({ driverId: r.id, reason: eligibility && !eligibility.ok ? `${eligibility.reason}${eligibility.detail ? `:${eligibility.detail}` : ''}` : 'UNKNOWN' });
        continue;
      }
      const eta = await this.map.etaSeconds({ lat: r.lat, lng: r.lng }, { lat: trip.pickup.lat, lng: trip.pickup.lng });
      candidates.push({
        driverId: r.id,
        pickupEtaSeconds: eta,
        idleSeconds: r.idle,
        acceptanceRate01: r.accepted + r.declined > 0 ? r.accepted / (r.accepted + r.declined) : 0.9,
        // Real passenger ratings, shrunk toward the neutral prior when few — see packages/domain/src/rating.
        quality01: qualityFromRatings(r.avg_stars, r.rating_count),
        distanceMeters: distanceMeters(r.lat, r.lng, trip.pickup.lat, trip.pickup.lng),
      });
    }
    const ranked = rankCandidates(candidates).slice(0, this.config.get('DISPATCH_MAX_CANDIDATES'));
    const audit: DecisionAudit = {
      tripId: trip.id,
      considered: rows.rowCount ?? 0,
      eligible: ranked.length,
      excluded,
      offered: ranked.map((c) => ({ driverId: c.driverId, reasons: c.reasons })),
    };
    await this.outbox.enqueue(q, 'dispatch.decision', audit);
    return ranked.map((c) => ({ driverId: c.driverId, reasons: c.reasons }));
  }

  // ---------- driver-facing ----------

  /** The driver's open offer, with the destination staged to its zone and the take-home amount. */
  /** An explicit `{ offer: null }` means nothing is open right now — never an empty body. */
  async currentOfferFor(driverUserId: string): Promise<{ offer: Record<string, unknown> | null }> {
    const offer = (await this.db.query<OfferRow>("select * from offers where driver_id = $1 and outcome is null and expires_at > now() order by offered_at desc limit 1", [driverUserId])).rows[0];
    if (!offer) return { offer: null };
    const trip = await this.trips.get(offer.trip_id);
    const driver = (await this.db.query<{ lat: number | null; lng: number | null; platform_fee_bps: number; fixed_fee_minor: number }>('select lat, lng, platform_fee_bps, fixed_fee_minor from drivers where user_id = $1', [driverUserId])).rows[0];
    if (!trip || !driver) return { offer: null };
    const terms = { platformFeeBps: driver.platform_fee_bps, fixedFeeMinor: driver.fixed_fee_minor, effectiveFrom: '', termsVersion: 1 };
    const pickupDistance = driver.lat === null ? null : Math.round(distanceMeters(driver.lat, driver.lng!, trip.pickup.lat, trip.pickup.lng));
    return {
      offer: {
      offerId: offer.id,
      tripId: trip.id,
      tripClass: trip.tripClass,
      expiresAt: new Date(offer.expires_at).toISOString(),
      secondsLeft: Math.max(0, Math.floor((new Date(offer.expires_at).getTime() - Date.now()) / 1000)),
      pickup: { lat: trip.pickup.lat, lng: trip.pickup.lng, name: trip.pickup.name ?? null, stageId: trip.pickup.stageId ?? null },
      pickupDistanceMeters: pickupDistance,
      pickupEtaSeconds: pickupDistance === null ? null : await this.map.etaSeconds({ lat: driver.lat!, lng: driver.lng! }, { lat: trip.pickup.lat, lng: trip.pickup.lng }),
      destinationZone: (await this.map.nearestZoneName({ lat: trip.destination.lat, lng: trip.destination.lng })) ?? 'Nairobi',
      paymentMethod: trip.paymentMethod,
      grossMinor: trip.quotedMinor,
      driverNetMinor: settleTrip(trip.quotedMinor, 'KES', terms).driverNetMinor,
      platformFeeMinor: settleTrip(trip.quotedMinor, 'KES', terms).platformFeeMinor,
      reasons: offer.meta?.reasons ?? [],
      },
    };
  }

  /** The atomic claim: one driver, one trip — enforced by a conditional UPDATE and a unique index. */
  async acceptOffer(driverUserId: string, offerId: string): Promise<Trip> {
    return this.db.tx(async (q) => {
      const offer = (await q<OfferRow>('select * from offers where id = $1 for update', [offerId])).rows[0];
      if (!offer || offer.driver_id !== driverUserId) throw notFound('Offer');
      if (offer.outcome !== null || new Date(offer.expires_at).getTime() <= Date.now()) throw conflict('OFFER_CLOSED', 'This offer is no longer open.');
      const trip = await this.lockedTrip(q, offer.trip_id);
      if (!trip || trip.status !== TripStatus.OFFERED || trip.offerId !== offerId) throw conflict('OFFER_CLOSED', 'This offer is no longer open.');
      const now = Date.now();
      const snap = await loadSnapshot(q, driverUserId);
      const eligibility = snap ? checkEligibility(snap, { now, tripClass: trip.tripClass, staleAfterMs: this.config.get('LOCATION_STALE_MS') }) : null;
      if (!snap || !eligibility?.ok) throw conflict('DRIVER_INELIGIBLE', 'You cannot take this trip right now.', { reason: eligibility && !eligibility.ok ? eligibility.reason : 'UNKNOWN' });
      const claimed = await q("update drivers set active_trip_id = $2, updated_at = now() where user_id = $1 and active_trip_id is null and online = true and status = 'verified'", [driverUserId, trip.id]);
      if (!claimed.rowCount) throw conflict('DRIVER_BUSY', 'You already have an active trip.');
      const roundRow = (await q<RoundRow>('select * from dispatch_rounds where trip_id = $1 for update', [trip.id])).rows[0];
      const round = roundRow ? this.toRound(roundRow) : null;
      if (!round || currentOffer(round)?.offerId !== offerId) throw conflict('OFFER_CLOSED', 'This offer is no longer open.');
      const settled = settleRoundFn(round, driverUserId, 'ACCEPTED', now);
      await this.saveRound(q, settled, now);
      await q("update offers set outcome = 'ACCEPTED', settled_at = $2 where id = $1", [offerId, new Date(now)]);
      const r = await this.trips.apply(q, trip.id, () => ({ command: { type: 'ACCEPT', driverId: driverUserId, pin: this.trips.pinFor(trip.id) }, actor: { role: 'driver', userId: driverUserId } satisfies Actor }));
      return r.trip;
    });
  }

  async declineOffer(driverUserId: string, offerId: string): Promise<{ next: boolean }> {
    return this.db.tx(async (q) => {
      const offer = (await q<OfferRow>('select * from offers where id = $1 for update', [offerId])).rows[0];
      if (!offer || offer.driver_id !== driverUserId) throw notFound('Offer');
      if (offer.outcome !== null) throw conflict('OFFER_CLOSED', 'This offer is no longer open.');
      const trip = await this.lockedTrip(q, offer.trip_id);
      if (!trip) throw notFound('Trip');
      const now = Date.now();
      const roundRow = (await q<RoundRow>('select * from dispatch_rounds where trip_id = $1 for update', [trip.id])).rows[0];
      if (!roundRow) throw conflict('ROUND_CLOSED', 'This trip is no longer being offered.');
      const settled = settleRoundFn(this.toRound(roundRow), driverUserId, 'DECLINED', now);
      await this.saveRound(q, settled, now);
      await q("update offers set outcome = 'DECLINED', settled_at = $2 where id = $1", [offerId, new Date(now)]);
      if (trip.status === TripStatus.OFFERED) {
        await this.trips.apply(q, trip.id, () => ({ command: { type: 'OFFER_CLOSED', driverId: driverUserId, outcome: 'DECLINED' }, actor: TRIPS_SYSTEM }));
      }
      await this.syncOffers(q, settled, now);
      await this.syncTrip(q, trip.id, settled);
      return { next: currentOffer(settled) !== null };
    });
  }
}
