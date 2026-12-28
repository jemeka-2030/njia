import { Controller, Get, Header, Inject, Logger } from '@nestjs/common';
import { DiscoveryService, Reflector } from '@nestjs/core';
import { openApiDocument } from '@njia/contracts';
import { Public } from '../common/auth.decorators.js';
import { ConfigService } from '../config/env.js';
import { DB } from '../db/db.js';
import type { Db } from '../db/db.js';
import { listRoutes, renderStatusPage } from './status-page.js';

const STARTED_AT = Date.now();

@Controller()
export class HealthController {
  private readonly logger = new Logger(HealthController.name);

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly config: ConfigService,
    private readonly discovery: DiscoveryService,
    private readonly reflector: Reflector,
  ) {}

  @Public()
  @Get()
  @Header('Content-Type', 'text/html; charset=utf-8')
  @Header('Cache-Control', 'no-store')
  statusPage(): string {
    const production = this.config.isProduction;
    return renderStatusPage({
      environment: this.config.get('NODE_ENV'),
      // The route table and the development code are conveniences for the
      // people running this build themselves; production says only how it feels.
      routes: production ? null : this.routes(),
      devOtpCode: production ? null : (this.config.get('OTP_DEV_CODE') ?? null),
    });
  }

  @Public()
  @Get('healthz')
  live() {
    return { status: 'ok' };
  }

  /** The contract this build serves. `openapi.test.ts` proves it matches the controllers above. */
  @Public()
  @Get('v1/openapi.json')
  contract() {
    return openApiDocument;
  }

  @Public()
  @Get('readyz')
  async ready() {
    try {
      await this.db.query('select 1');
      const applied = await this.db.query<{ n: string }>('select count(*)::text as n from schema_migrations');
      return { status: 'ready', migrationsApplied: Number(applied.rows[0].n), uptimeSeconds: Math.floor((Date.now() - STARTED_AT) / 1000) };
    } catch (e) {
      return { status: 'not-ready', reason: (e as Error).message };
    }
  }

  /** The status page must never fail because a controller could not be inspected. */
  private routes() {
    try {
      return listRoutes(this.discovery, this.reflector);
    } catch (e) {
      this.logger.error(`could not list routes: ${(e as Error).message}`);
      return [];
    }
  }
}
