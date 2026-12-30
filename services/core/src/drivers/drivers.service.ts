import { Inject, Injectable } from '@nestjs/common';
import { DriverDocument, DriverSnapshot, REQUIRED_DOCUMENTS, restStatus } from '@njia/domain';
import { DB } from '../db/db.js';
import type { Db, QueryFn } from '../db/db.js';

import { AuthUser } from '../common/auth.decorators.js';
import { AuditService } from '../common/audit.js';
import { conflict, notFound } from '../common/errors.js';
import { distanceMeters } from '../common/geo.js';
import { newId } from '../common/ids.js';
import { OutboxService } from '../outbox/outbox.service.js';

export interface DriverRow {
  user_id: string;
  status: string;
  online: boolean;
  active_trip_id: string | null;
  vehicle_classes: string[];
  lat: number | null;
  lng: number | null;
  location_at: Date | null;
  rest_locked_until: Date | null;
  platform_fee_bps: number;
  fixed_fee_minor: number;
}

export interface LocationPoint {
  lat: number;
  lng: number;
  at: string;
  speedMps?: number;
  headingDeg?: number;
  /** Set by the OS when the position comes from a mock provider. */
  isMock?: boolean;
}

const MAX_IMPLIED_SPEED_MPS = 70; // ~250 km/h: beyond this a "jump" is a spoof or a glitch, not movement

/** Loads the driver as dispatch sees them, inside or outside a transaction. */
export async function loadSnapshot(q: QueryFn, driverId: string): Promise<DriverSnapshot | null> {
  const d = await q<{ id: string; accountStatus: string; online: boolean; activeTripId: string | null; vehicleClasses: string[]; restLockedUntil: Date | null; lastLocationAt: number | null }>(
    `select user_id as "id", status as "accountStatus", online, active_trip_id as "activeTripId", vehicle_classes as "vehicleClasses",
            rest_locked_until as "restLockedUntil", floor(extract(epoch from location_at) * 1000)::text as "lastLocationAt"
       from drivers where user_id = $1`,
    [driverId],
  );
  const row = d.rows[0];
  if (!row) return null;
  const docs = await q<{ type: string; status: string; expires_at: Date | null }>('select type, status, expires_at from driver_documents where driver_id = $1', [driverId]);
  return {
    id: row.id,
    accountStatus: row.accountStatus as DriverSnapshot['accountStatus'],
    online: row.online,
    activeTripId: row.activeTripId,
    vehicleClasses: row.vehicleClasses as DriverSnapshot['vehicleClasses'],
    documents: docs.rows.map((x) => ({ type: x.type as DriverDocument['type'], status: x.status as DriverDocument['status'], expiresAt: x.expires_at ? new Date(x.expires_at).toISOString() : null })),
    restLockedUntil: row.restLockedUntil ? new Date(row.restLockedUntil).toISOString() : null,
    lastLocationAt: row.lastLocationAt === null ? null : Number(row.lastLocationAt),
  };
}

@Injectable()
export class DriversService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
  ) {}

  async getDriver(userId: string): Promise<DriverRow | null> {
    const res = await this.db.query<DriverRow>('select * from drivers where user_id = $1', [userId]);
    return res.rows[0] ?? null;
  }

  async snapshot(driverId: string): Promise<DriverSnapshot | null> {
    return loadSnapshot(this.db.query, driverId);
  }

  async restOf(q: QueryFn, driverId: string, nowMs = Date.now()) {
    const sessions = await q<{ online_at: Date; offline_at: Date | null }>('select online_at, offline_at from availability_sessions where driver_id = $1 and online_at > to_timestamp($2 / 1000.0) order by online_at', [driverId, nowMs - 36 * 3_600_000]);
    return restStatus(
      sessions.rows.map((s) => ({ onlineAtMs: new Date(s.online_at).getTime(), offlineAtMs: s.offline_at ? new Date(s.offline_at).getTime() : null })),
      nowMs,
    );
  }

  /** Going online requires a verified account, valid documents and no rest lock. */
  async setAvailability(userId: string, online: boolean): Promise<{ online: boolean; restLockedUntil: string | null }> {
    return this.db.tx(async (q) => {
      const d = (await q<DriverRow>('select * from drivers where user_id = $1 for update', [userId])).rows[0];
      if (!d) throw notFound('Driver');
      if (!online) {
        if (d.active_trip_id) throw conflict('ON_TRIP', 'Finish or hand over your current trip before going offline.');
        await q("update availability_sessions set offline_at = now() where driver_id = $1 and offline_at is null", [userId]);
        await q('update drivers set online = false, rest_locked_until = null, updated_at = now() where user_id = $1', [userId]);
        return { online: false, restLockedUntil: null };
      }
      if (d.status !== 'verified') throw conflict('DRIVER_NOT_VERIFIED', 'Your account is not verified yet.');
      if (d.active_trip_id) throw conflict('ON_TRIP', 'You still have an active trip.');
      const rest = await this.restOf(q, userId);
      if (!rest.canGoOnline) throw conflict('REST_LOCKED', 'You have reached your driving limit. Rest is required.', { lockedUntil: new Date(rest.lockedUntilMs!).toISOString() });
      const snap = await loadSnapshot(q, userId);
      const missing = REQUIRED_DOCUMENTS.find((type) => {
        const doc = snap?.documents.find((x) => x.type === type);
        return !doc || doc.status !== 'verified' || (doc.expiresAt !== null && Date.parse(doc.expiresAt) <= Date.now());
      });
      if (missing) throw conflict('DOCUMENT_NOT_VALID', `Your ${missing.replace('_', ' ')} is missing or expired.`, { document: missing });
      if (d.online) return { online: true, restLockedUntil: null };
      await q("update drivers set online = true, rest_locked_until = null, updated_at = now() where user_id = $1", [userId]);
      await q('insert into availability_sessions (driver_id, online_at) values ($1, now())', [userId]);
      return { online: true, restLockedUntil: null };
    });
  }

  /** Accepts a batch of GPS points, newest-wins, rejecting time travel and impossible jumps. */
  async ingestLocations(userId: string, points: LocationPoint[]): Promise<{ accepted: number; rejected: Array<{ at: string; reason: string }>; forcedOffline: boolean }> {
    if (!points.length) return { accepted: 0, rejected: [], forcedOffline: false };
    const nowMs = Date.now();
    const sorted = [...points].sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
    return this.db.tx(async (q) => {
      const d = (await q<DriverRow>('select * from drivers where user_id = $1 for update', [userId])).rows[0];
      if (!d) throw notFound('Driver');
      let lat = d.lat;
      let lng = d.lng;
      let at = d.location_at ? new Date(d.location_at).getTime() : null;
      const rejected: Array<{ at: string; reason: string }> = [];
      const accepted: Array<{ lat: number; lng: number; at: string; isMock: boolean }> = [];
      for (const p of sorted) {
        const t = Date.parse(p.at);
        if (Number.isNaN(t) || t > nowMs + 5 * 60_000 || t < nowMs - 24 * 3_600_000) {
          rejected.push({ at: p.at, reason: 'BAD_TIMESTAMP' });
          continue;
        }
        if (at !== null && t <= at) {
          rejected.push({ at: p.at, reason: 'STALE_POINT' });
          continue;
        }
        if (lat !== null && at !== null) {
          const speed = distanceMeters(lat!, lng!, p.lat, p.lng) / Math.max(1, (t - at!) / 1000);
          if (speed > MAX_IMPLIED_SPEED_MPS) {
            rejected.push({ at: p.at, reason: 'IMPOSSIBLE_JUMP' });
            continue;
          }
        }
        lat = p.lat;
        lng = p.lng;
        at = t;
        accepted.push({ lat: p.lat, lng: p.lng, at: p.at, isMock: p.isMock === true });
      }
      if (accepted.some((p) => p.isMock)) {
        await q('update drivers set mock_locations_at = now() where user_id = $1', [userId]);
      }
      if (accepted.length) {
        await q('update drivers set lat = $2, lng = $3, location_at = $4, updated_at = now() where user_id = $1', [userId, lat, lng, new Date(at!)]);
        await q(
          `insert into locations (driver_id, at, lat, lng, trip_id)
           select $1, x.at::timestamptz, x.lat, x.lng, $3 from jsonb_to_recordset($2::jsonb) as x(at text, lat float8, lng float8)`,
          [userId, JSON.stringify(accepted), d.active_trip_id],
        );
        const last = accepted[accepted.length - 1];
        await this.outbox.enqueue(q, 'trip.location', { driverId: userId, lat: last.lat, lng: last.lng, at: last.at, tripId: d.active_trip_id });
      }
      // Rest guard: a driver who hits the limit while online is taken offline unless a trip is running.
      const rest = await this.restOf(q, userId);
      let forcedOffline = false;
      if (rest.lockedUntilMs !== null && !d.active_trip_id) {
        await q("update availability_sessions set offline_at = now() where driver_id = $1 and offline_at is null", [userId]);
        await q('update drivers set online = false, rest_locked_until = $2, updated_at = now() where user_id = $1', [userId, new Date(rest.lockedUntilMs)]);
        forcedOffline = true;
      }
      return { accepted: accepted.length, rejected, forcedOffline };
    });
  }

  async summary(userId: string): Promise<Record<string, unknown>> {
    const d = await this.getDriver(userId);
    if (!d) throw notFound('Driver');
    const rest = await this.restOf(this.db.query, userId);
    const net = await this.db.query<{ net: string }>(
      `select coalesce(sum((settlement->>'driverNetMinor')::int), 0)::text as net from trips
        where driver_id = $1 and status = 'COMPLETED' and completed_at >= date_trunc('day', now() at time zone 'Africa/Nairobi') at time zone 'Africa/Nairobi'`,
      [userId],
    );
    const position = await this.db.query<{ payable: string; cash: string }>(
      `select coalesce(sum(case when account like 'driver_payable%' then credit_minor - debit_minor else 0 end), 0)::text as payable,
              coalesce(sum(case when account like 'driver_cash_receivable%' then debit_minor - credit_minor else 0 end), 0)::text as cash
         from journal_lines where account like $1 or account like $2`,
      [`driver_payable:${userId}`, `driver_cash_receivable:${userId}`],
    );
    const payable = Number(position.rows[0]?.payable ?? 0);
    const cash = Number(position.rows[0]?.cash ?? 0);
    return {
      status: d.status,
      online: d.online,
      activeTripId: d.active_trip_id,
      vehicleClasses: d.vehicle_classes,
      todayNetMinor: Number(net.rows[0]?.net ?? 0),
      wallet: { payableMinor: payable, cashHeldMinor: cash, payoutDueMinor: payable - cash },
      terms: { platformFeeBps: d.platform_fee_bps, fixedFeeMinor: d.fixed_fee_minor },
      rest: rest,
      canGoOnline: rest.canGoOnline,
    };
  }

  /**
   * The week's take-home: one row per Nairobi day, plus the trips behind it.
   * Net comes from `trips.settlement`, written by the transaction that
   * completed the trip — never recomputed here.
   */
  async earnings(userId: string, days = 7): Promise<Record<string, unknown>> {
    const cap = Math.min(Math.max(1, days), 31);
    const dayRows = (
      await this.db.query<{ day: string; net: string; trips: string }>(
        `select to_char(completed_at at time zone 'Africa/Nairobi', 'YYYY-MM-DD') as day,
                coalesce(sum((settlement->>'driverNetMinor')::int), 0)::text as net,
                count(*)::text as trips
           from trips
          where driver_id = $1 and status = 'COMPLETED'
            and completed_at >= ((now() at time zone 'Africa/Nairobi')::date - make_interval(days => $2)) at time zone 'Africa/Nairobi'
          group by 1
          order by 1 desc`,
        [userId, cap],
      )
    ).rows;
    const tripRows = (
      await this.db.query<{ id: string; trip_class: string; pickup_name: string | null; destination_name: string | null; gross_minor: number | null; quoted_minor: number; net_minor: number | null; completed_at: Date }>(
        `select id, trip_class, pickup->>'name' as pickup_name, destination->>'name' as destination_name,
                (final_breakdown->>'totalMinor')::int as gross_minor, quoted_minor, (settlement->>'driverNetMinor')::int as net_minor, completed_at
           from trips
          where driver_id = $1 and status = 'COMPLETED'
            and completed_at >= ((now() at time zone 'Africa/Nairobi')::date - make_interval(days => $2)) at time zone 'Africa/Nairobi'
          order by completed_at desc
          limit 50`,
        [userId, cap],
      )
    ).rows;
    const daysOut = dayRows.map((r) => ({ day: r.day, netMinor: Number(r.net), trips: Number(r.trips) }));
    return {
      weekNetMinor: daysOut.reduce((sum, d) => sum + d.netMinor, 0),
      days: daysOut,
      trips: tripRows.map((r) => ({
        tripId: r.id,
        tripClass: r.trip_class,
        pickupName: r.pickup_name,
        destinationName: r.destination_name,
        grossMinor: r.gross_minor ?? r.quoted_minor,
        netMinor: r.net_minor ?? r.quoted_minor,
        completedAt: new Date(r.completed_at).toISOString(),
      })),
    };
  }

  /** The documents shelf: every required type, its state and its expiry badge. */
  async documents(userId: string): Promise<Record<string, unknown>> {
    const rows = (
      await this.db.query<{ type: string; status: string; expires_at: Date | null; verified_at: Date | null }>(
        'select type, status, expires_at, verified_at from driver_documents where driver_id = $1 order by type',
        [userId],
      )
    ).rows;
    const present = new Set(rows.map((r) => r.type));
    const shelf = rows.map((r) => {
      const until = r.expires_at ? new Date(r.expires_at).getTime() : null;
      return {
        type: r.type,
        status: r.status,
        expiresAt: r.expires_at ? new Date(r.expires_at).toISOString() : null,
        verifiedAt: r.verified_at ? new Date(r.verified_at).toISOString() : null,
        state:
          until === null
            ? 'ok'
            : until <= Date.now()
              ? 'expired'
              : until <= Date.now() + 30 * 24 * 3_600_000
                ? 'expiring_soon'
                : 'ok',
      };
    });
    return {
      documents: shelf,
      missing: REQUIRED_DOCUMENTS.filter((t) => !present.has(t)),
    };
  }

  async addDocument(userId: string, doc: { type: string; expiresAt: string | null; storageKey: string }): Promise<void> {
    await this.db.query(
      `insert into driver_documents (id, driver_id, type, expires_at, storage_key) values ($1, $2, $3, $4, $5)
       on conflict (driver_id, type) do update set expires_at = excluded.expires_at, storage_key = excluded.storage_key, status = 'pending', verified_by = null, verified_at = null, updated_at = now()`,
      [newId('doc'), userId, doc.type, doc.expiresAt, doc.storageKey],
    );
  }

  /** Admin action: verifies every pending document and activates the driver. Audited by who/when on each row — and in the audit log. */
  async verifyDriver(admin: AuthUser, driverId: string): Promise<{ status: string; verified: number }> {
    return this.db.tx(async (q) => {
      const pending = await q<{ type: string; expires_at: Date | null }>('select type, expires_at from driver_documents where driver_id = $1 for update', [driverId]);
      const invalid = REQUIRED_DOCUMENTS.find((t) => {
        const doc = pending.rows.find((r) => r.type === t);
        return !doc || (doc.expires_at !== null && new Date(doc.expires_at).getTime() <= Date.now());
      });
      if (invalid) throw conflict('DOCUMENT_NOT_VALID', `Cannot verify: ${invalid.replace('_', ' ')} is missing or expired.`);
      const res = await q('update driver_documents set status = \'verified\', verified_by = $2, verified_at = now() where driver_id = $1 and status <> \'verified\'', [driverId, admin.userId]);
      await q("update drivers set status = 'verified', updated_at = now() where user_id = $1 and status <> 'deactivated'", [driverId]);
      await this.audit.write(q, { actor: admin, action: 'driver.verify', subjectType: 'driver', subjectId: driverId, detail: { documentsVerified: res.rowCount ?? 0 } });
      return { status: 'verified', verified: res.rowCount ?? 0 };
    });
  }
}
