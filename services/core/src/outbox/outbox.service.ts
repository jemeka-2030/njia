import { Injectable } from '@nestjs/common';
import { Subject } from 'rxjs';
import type { QueryFn } from '../db/db.js';


export interface OutboxMessage {
  id: string;
  topic: string;
  payload: unknown;
}

/**
 * Writes events in the same transaction as the state change, then delivers them
 * after commit. Nothing is published unless its transaction committed.
 */
@Injectable()
export class OutboxService {
  /** Delivers committed messages to in-process consumers (realtime, notifications). */
  readonly messages = new Subject<OutboxMessage>();

  /** Must be called with the transaction's query function. */
  async enqueue(q: QueryFn, topic: string, payload: unknown): Promise<void> {
    await q('insert into outbox (topic, payload) values ($1, $2::jsonb)', [topic, JSON.stringify(payload)]);
  }

  async enqueueMany(q: QueryFn, items: Array<{ topic: string; payload: unknown }>): Promise<void> {
    for (const item of items) await this.enqueue(q, item.topic, item.payload);
  }
}
