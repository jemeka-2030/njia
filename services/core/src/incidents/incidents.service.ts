import { Inject, Injectable } from '@nestjs/common';
import { TERMINAL_STATUSES } from '@njia/domain';
import { z } from 'zod';
import { AuthUser } from '../common/auth.decorators.js';
import { AuditService } from '../common/audit.js';
import { conflict, forbidden, notFound } from '../common/errors.js';
import { newId } from '../common/ids.js';
import { ConfigService } from '../config/env.js';
import { DB } from '../db/db.js';
import type { Db, Tx } from '../db/db.js';
import { OutboxService } from '../outbox/outbox.service.js';
import { TripsService } from '../trips/trips.service.js';

export const ResolveSchema = z.object({
  code: z.enum(['RESOLVED_SAFELY', 'FALSE_ALARM', 'ESCALATED_EMERGENCY', 'PASSENGER_UNREACHABLE', 'DRIVER_UNREACHABLE']),
  notes: z.string().max(2000).optional(),
});
export type ResolveBody = z.infer<typeof ResolveSchema>;

export interface IncidentRow {
  id: string;
  trip_id: string;
  passenger_id: string;
  driver_id: string | null;
  status: 'open' | 'acknowledged' | 'resolved';
  trigger: string;
  snapshot: Record<string, unknown>;
  opened_at: Date;
  first_response_at: Date | null;
  acknowledged_by: string | null;
  resolved_at: Date | null;
  resolution_code: string | null;
  notes: string | null;
  resolved_by: string | null;
}

export type IncidentEventType = 'incident.opened' | 'incident.acknowledged' | 'incident.resolved';

/**
 * Safety incidents. An SOS freezes a trip snapshot — who is in the car, the
 * vehicle, the last known location — at the moment of the alert, because
 * minutes later the trip may look completely different. The queue is worked
 * against the SLA clock (first response target: INCIDENT_SLA_SECONDS, 60 s).
 */
@Injectable()
export class IncidentsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly trips: TripsService,
    private readonly outbox: OutboxService,
    private readonly audit: AuditService,
    private readonly config: ConfigService,
  ) {}

  /** The passenger raises an SOS on their live trip. Repeated taps join the open alert. */
  async raise(passenger: AuthUser, tripId: string): Promise<Record<string, unknown>> {
    return this.db.tx(async (q) => {
      const trip = await this.trips.getRow(q, tripId, true);
      if (!trip) throw notFound('Trip');
      if (trip.passenger_id !== passenger.userId) throw forbidden('NOT_PARTICIPANT', 'This trip is not yours.');
      if (TERMINAL_STATUSES.has(trip.status)) throw conflict('TRIP_NOT_LIVE', 'This trip is over, so there is nobody to reach.');

      const existing = (await q<IncidentRow>("select * from incidents where trip_id = $1 and status in ('open', 'acknowledged') for update", [tripId])).rows[0];
      if (existing) return this.present(existing);

      const [passengerRow] = (await q<{ phone: string }>('select phone from users where id = $1', [trip.passenger_id])).rows;
      const driver = trip.driver_id
        ? (await q<{ phone: string; plate: string | null; vehicle_model: string | null; lat: number | null; lng: number | null; location_at: Date | null }>('select u.phone, d.plate, d.vehicle_model, d.lat, d.lng, d.location_at from drivers d join users u on u.id = d.user_id where d.user_id = $1', [trip.driver_id])).rows[0] ?? null
        : null;
      const incidentId = newId('inc');
      const snapshot = {
        trip: {
          id: trip.id,
          status: trip.status,
          tripClass: trip.trip_class,
          pickup: trip.pickup,
          destination: trip.destination,
          paymentMethod: trip.payment_method,
          quotedMinor: trip.quoted_minor,
        },
        passenger: { id: trip.passenger_id, phone: passengerRow?.phone ?? null },
        driver: driver ? { id: trip.driver_id, phone: driver.phone, plate: driver.plate, vehicleModel: driver.vehicle_model, lastLocation: driver.lat !== null ? { lat: driver.lat, lng: driver.lng, at: driver.location_at } : null } : null,
      };
      await q('insert into incidents (id, trip_id, passenger_id, driver_id, status, "trigger", snapshot, opened_at) values ($1,$2,$3,$4,$5,$6,$7::jsonb,$8)', [
        incidentId, tripId, trip.passenger_id, trip.driver_id, 'open', 'passenger_sos', JSON.stringify(snapshot), new Date(),
      ]);
      const incident: IncidentRow = {
        id: incidentId,
        trip_id: tripId,
        passenger_id: trip.passenger_id,
        driver_id: trip.driver_id,
        status: 'open',
        trigger: 'passenger_sos',
        snapshot,
        opened_at: new Date(),
        first_response_at: null,
        acknowledged_by: null,
        resolved_at: null,
        resolution_code: null,
        notes: null,
        resolved_by: null,
      };
      await this.emit(q, 'incident.opened', incident, { role: 'passenger', userId: passenger.userId });
      return this.present(incident);
    });
  }

  /** The queue: live incidents first — the oldest, most-breached alert on top. */
  async list(status?: 'open' | 'acknowledged' | 'resolved'): Promise<Record<string, unknown>> {
    const rows = status
      ? (await this.db.query<IncidentRow>('select * from incidents where status = $1 order by opened_at desc limit 200', [status])).rows
      : (await this.db.query<IncidentRow>("select * from incidents where status <> 'resolved' order by opened_at asc limit 200")).rows
        .concat((await this.db.query<IncidentRow>("select * from incidents where status = 'resolved' order by resolved_at desc limit 50")).rows);
    return {
      slaSeconds: this.config.get('INCIDENT_SLA_SECONDS'),
      liveCount: rows.filter((r) => r.status !== 'resolved').length,
      incidents: rows.map((r) => this.present(r)),
    };
  }

  /** A human looked. The first-response clock stops here. */
  async acknowledge(staff: AuthUser, incidentId: string): Promise<Record<string, unknown>> {
    return this.db.tx(async (q) => {
      const incident = await this.lock(q, incidentId);
      if (incident.status !== 'open') throw conflict('ALREADY_ACKNOWLEDGED', 'This alert has already been picked up.');
      await q("update incidents set status = 'acknowledged', first_response_at = now(), acknowledged_by = $2, updated_at = now() where id = $1", [incidentId, staff.userId]);
      const updated = (await q<IncidentRow>('select * from incidents where id = $1', [incidentId])).rows[0];
      await this.audit.write(q, { actor: staff, action: 'incident.acknowledge', subjectType: 'incident', subjectId: incidentId, detail: { tripId: incident.trip_id, secondsOpen: this.secondsSince(incident.opened_at) } });
      await this.emit(q, 'incident.acknowledged', updated, { role: staff.role, userId: staff.userId });
      return this.present(updated);
    });
  }

  /** The incident is closed with an honest code. Resolving counts as the first response if nobody looked first. */
  async resolve(staff: AuthUser, incidentId: string, body: ResolveBody): Promise<Record<string, unknown>> {
    return this.db.tx(async (q) => {
      const incident = await this.lock(q, incidentId);
      if (incident.status === 'resolved') throw conflict('ALREADY_RESOLVED', 'This alert is already resolved.');
      await q(
        "update incidents set status = 'resolved', resolved_at = now(), resolution_code = $2, notes = $3, resolved_by = $4, first_response_at = coalesce(first_response_at, now()), acknowledged_by = coalesce(acknowledged_by, $4), updated_at = now() where id = $1",
        [incidentId, body.code, body.notes ?? null, staff.userId],
      );
      const updated = (await q<IncidentRow>('select * from incidents where id = $1', [incidentId])).rows[0];
      await this.audit.write(q, { actor: staff, action: 'incident.resolve', subjectType: 'incident', subjectId: incidentId, detail: { tripId: incident.trip_id, code: body.code, notes: body.notes ?? null } });
      await this.emit(q, 'incident.resolved', updated, { role: staff.role, userId: staff.userId });
      return this.present(updated);
    });
  }

  private async lock(q: Tx, incidentId: string): Promise<IncidentRow> {
    const row = (await q<IncidentRow>('select * from incidents where id = $1 for update', [incidentId])).rows[0];
    if (!row) throw notFound('Incident');
    return row;
  }

  private secondsSince(at: Date): number {
    return Math.max(0, Math.floor((Date.now() - new Date(at).getTime()) / 1000));
  }

  private present(r: IncidentRow): Record<string, unknown> {
    const sla = this.config.get('INCIDENT_SLA_SECONDS');
    const secondsOpen = this.secondsSince(r.opened_at);
    return {
      incidentId: r.id,
      tripId: r.trip_id,
      passengerId: r.passenger_id,
      driverId: r.driver_id,
      status: r.status,
      trigger: r.trigger,
      snapshot: r.snapshot,
      openedAt: new Date(r.opened_at).toISOString(),
      firstResponseAt: r.first_response_at ? new Date(r.first_response_at).toISOString() : null,
      acknowledgedBy: r.acknowledged_by,
      resolvedAt: r.resolved_at ? new Date(r.resolved_at).toISOString() : null,
      resolutionCode: r.resolution_code,
      notes: r.notes,
      resolvedBy: r.resolved_by,
      secondsOpen,
      slaSeconds: sla,
      slaBreached: r.status === 'open' && secondsOpen > sla,
    };
  }

  private async emit(q: Tx, type: IncidentEventType, incident: IncidentRow, actor: { role: string; userId: string }): Promise<void> {
    await this.outbox.enqueue(q, 'incident.event', {
      type,
      incidentId: incident.id,
      tripId: incident.trip_id,
      status: incident.status,
      actor,
      at: new Date().toISOString(),
      data: { resolutionCode: incident.resolution_code },
    });
  }
}
