import { Controller, Get, Inject } from '@nestjs/common';
import { Public } from '../common/auth.decorators.js';
import { DB } from '../db/db.js';
import type { Db } from '../db/db.js';


@Controller()
export class HealthController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Public()
  @Get('healthz')
  live() {
    return { status: 'ok' };
  }

  @Public()
  @Get('readyz')
  async ready() {
    try {
      await this.db.query('select 1');
      const applied = await this.db.query<{ n: string }>('select count(*)::text as n from schema_migrations');
      return { status: 'ready', migrationsApplied: Number(applied.rows[0].n) };
    } catch (e) {
      return { status: 'not-ready', reason: (e as Error).message };
    }
  }
}
