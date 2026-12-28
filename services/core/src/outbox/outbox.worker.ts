import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '../config/env.js';
import { DB } from '../db/db.js';
import type { Db } from '../db/db.js';

import { OutboxService } from './outbox.service.js';

interface OutboxRow {
  id: string;
  topic: string;
  payload: unknown;
}

/** Polls the outbox and hands unpublished messages to consumers. Crashes mid-delivery only ever re-deliver. */
@Injectable()
export class OutboxWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutboxWorker.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly outbox: OutboxService,
    private readonly config: ConfigService,
  ) {}

  onModuleInit() {
    this.timer = setInterval(() => void this.deliver(), this.config.get('DISPATCH_TICK_MS'));
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async deliver(limit = 200): Promise<number> {
    if (this.running) return 0;
    this.running = true;
    let delivered = 0;
    try {
      const res = await this.db.query<OutboxRow>('select id, topic, payload from outbox where published_at is null order by id limit $1 for update skip locked', [limit]);
      for (const row of res.rows) {
        this.outbox.messages.next({ id: row.id, topic: row.topic, payload: row.payload });
        await this.db.query('update outbox set published_at = now(), attempts = attempts + 1 where id = $1', [row.id]);
        delivered += 1;
      }
    } catch (e) {
      this.logger.warn(`outbox delivery failed: ${(e as Error).message}`);
    } finally {
      this.running = false;
    }
    return delivered;
  }
}
