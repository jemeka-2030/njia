import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { Roles } from '../common/auth.decorators.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { AdminService, BeforeQuery, LimitQuery } from './admin.service.js';

/** Read endpoints for the console desks. Roles are the permissions matrix. */
@Controller('v1/admin')
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  /** The Live wall. */
  @Roles('support', 'safety', 'admin', 'finance')
  @Get('trips')
  trips() {
    return this.admin.liveTrips();
  }

  /** The driver desk. */
  @Roles('support', 'admin')
  @Get('drivers')
  drivers() {
    return this.admin.drivers();
  }

  /** The audit log viewer. */
  @Roles('admin')
  @Get('audit')
  audit(@Query('limit', new ZodPipe(LimitQuery)) limit: number, @Query('before', new ZodPipe(z.optional(BeforeQuery))) before?: number) {
    return this.admin.auditLog(limit, before);
  }

  /** The payout queue. */
  @Roles('admin', 'finance')
  @Get('payouts')
  payouts() {
    return this.admin.payouts();
  }

  /** The ledger, as the money desk sees it. */
  @Roles('admin', 'finance')
  @Get('ledger')
  ledger() {
    return this.admin.ledger();
  }
}
