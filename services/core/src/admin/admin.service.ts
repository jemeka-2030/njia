import { Inject, Injectable } from '@nestjs/common';
import { z } from 'zod';
import { DB } from '../db/db.js';
import type { Db } from '../db/db.js';

export const LimitQuery = z.coerce.number().int().min(1).max(200).default(50);
export const BeforeQuery = z.coerce.number().int().positive().optional();

/**
 * The console's read side: what the desks see. Read-only queries, no state
 * changes — every mutation goes through its own audited endpoint.
 */
@Injectable()
export class AdminService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** The Live wall: every trip still in flight. */
  async liveTrips(): Promise<Record<string, unknown>> {
    const rows = (
      await this.db.query(
        `select t.id, t.status, t.trip_class, t.payment_state, t.pickup, t.destination, t.created_at, t.updated_at,
                u.phone as passenger_phone, t.driver_id,
                d.plate, d.lat as driver_lat, d.lng as driver_lng, d.location_at as driver_location_at
           from trips t
           join users u on u.id = t.passenger_id
           left join drivers d on d.user_id = t.driver_id
          where t.status not in ('COMPLETED', 'CANCELLED_BY_PASSENGER', 'CANCELLED_BY_DRIVER')
          order by t.updated_at desc
          limit 100`,
      )
    ).rows;
    return { count: rows.length, trips: rows };
  }

  /** The driver desk: newest changes first, pending verification on top. */
  async drivers(): Promise<Record<string, unknown>> {
    const rows = (
      await this.db.query(
        `select d.user_id, u.phone, d.status, d.online, d.active_trip_id, d.plate, d.vehicle_model, d.vehicle_classes,
                d.lat, d.lng, d.location_at, d.rest_locked_until, d.mock_locations_at, d.updated_at,
                (select count(*) from driver_documents dd where dd.driver_id = d.user_id and dd.status = 'pending')::int as pending_documents
           from drivers d join users u on u.id = d.user_id
          order by d.status = 'pending' desc, d.updated_at desc
          limit 100`,
      )
    ).rows;
    return { count: rows.length, drivers: rows };
  }

  /** The audit viewer: newest first, backwards by id. */
  async auditLog(limit: number, before?: number): Promise<Record<string, unknown>> {
    const rows = before
      ? (await this.db.query('select * from audit_log where id < $1 order by id desc limit $2', [before, limit])).rows
      : (await this.db.query('select * from audit_log order by id desc limit $1', [limit])).rows;
    return { entries: rows, nextBefore: rows.length === limit ? Number(rows[rows.length - 1].id) : null };
  }

  /** The payout queue: pending first, newest first. */
  async payouts(): Promise<Record<string, unknown>> {
    const rows = (
      await this.db.query(
        `select p.id, p.driver_id, u.phone as driver_phone, p.amount_minor, p.currency, p.status, p.provider,
                p.provider_transaction_id, p.failure_reason, p.created_at, p.updated_at, i.phone as initiated_by_phone
           from payouts p
           join users u on u.id = p.driver_id
           join users i on i.id = p.initiated_by
          order by p.status = 'requested' desc, p.status = 'pending' desc, p.created_at desc
          limit 100`,
      )
    ).rows;
    return { count: rows.length, payouts: rows };
  }

  /** The money desk's ledger view: every account with its position. */
  async ledger(): Promise<Record<string, unknown>> {
    const rows = (
      await this.db.query<{ account: string; d: string; c: string; lines: string }>(
        `select account, coalesce(sum(debit_minor), 0)::text as d, coalesce(sum(credit_minor), 0)::text as c, count(*)::text as lines
           from journal_lines group by account order by account`,
      )
    ).rows;
    const accounts = rows.map((r) => ({ account: r.account, debitMinor: Number(r.d), creditMinor: Number(r.c), netMinor: Number(r.d) - Number(r.c), lines: Number(r.lines) }));
    const trialBalance = accounts.reduce((sum, a) => sum + a.netMinor, 0);
    return { currency: 'KES', accounts, trialBalanceMinor: trialBalance, balanced: trialBalance === 0 };
  }
}
