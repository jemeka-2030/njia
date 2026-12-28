import { Injectable } from '@nestjs/common';
import type { QueryFn } from '../db/db.js';
import { AuthUser } from './auth.decorators.js';

export interface AuditRecord {
  /** Who did it. Null means the system itself. */
  actor?: AuthUser | null;
  /** Stable, dotted, greppable: driver.verify, trip.refund, payout.initiate, payout.settled. */
  action: string;
  subjectType: string;
  subjectId: string;
  detail?: Record<string, unknown>;
}

/**
 * The who-did-what of privileged actions. Writes go through the caller's
 * transaction, so the record commits with the action it describes — an
 * action that rolled back leaves no trace, and a trace never outlives its
 * action. The table itself is append-only, enforced by a trigger.
 */
@Injectable()
export class AuditService {
  async write(q: QueryFn, record: AuditRecord): Promise<void> {
    await q(
      'insert into audit_log (actor_id, actor_role, action, subject_type, subject_id, detail) values ($1, $2, $3, $4, $5, $6::jsonb)',
      [record.actor?.userId ?? null, record.actor?.role ?? null, record.action, record.subjectType, record.subjectId, JSON.stringify(record.detail ?? {})],
    );
  }
}
