import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { Roles } from '../common/auth.decorators.js';
import type { RequestWithUser } from '../common/auth.guards.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { badRequest } from '../common/errors.js';
import { z } from 'zod';
import { IncidentsService, ResolveSchema } from './incidents.service.js';

const TripId = z.string().regex(/^trip_[a-z0-9]{6,24}$/);
const IncidentId = z.string().regex(/^inc_[a-z0-9]{6,24}$/);
const StatusQuery = z.enum(['open', 'acknowledged', 'resolved']);

@Controller('v1')
export class IncidentsController {
  constructor(private readonly incidents: IncidentsService) {}

  /** The passenger's SOS: freezes a snapshot of the live trip. */
  @Roles('passenger')
  @HttpCode(201)
  @Post('trips/:tripId/sos')
  sos(@Req() req: RequestWithUser, @Param('tripId', new ZodPipe(TripId)) tripId: string) {
    return this.incidents.raise(req.user!, tripId);
  }

  /**
   * The driver's discreet "I feel unsafe": the same frozen snapshot and the
   * same queue, with no visible change on the driver's own screen.
   */
  @Roles('driver')
  @HttpCode(201)
  @Post('trips/:tripId/driver-safety')
  driverSafety(@Req() req: RequestWithUser, @Param('tripId', new ZodPipe(TripId)) tripId: string) {
    return this.incidents.raiseDriverSafety(req.user!, tripId);
  }

  /** The Incident room queue. */
  @Roles('support', 'safety', 'admin')
  @Get('incidents')
  list(@Query('status', new ZodPipe(z.optional(StatusQuery))) status?: 'open' | 'acknowledged' | 'resolved') {
    return this.incidents.list(status);
  }

  /** The NTSA 24-hour accident report, exportable and audited. */
  @Roles('support', 'safety', 'admin')
  @Get('incidents/:incidentId/ntsa-report')
  ntsaReport(@Req() req: RequestWithUser, @Param('incidentId', new ZodPipe(IncidentId)) incidentId: string) {
    return this.incidents.ntsaReport(req.user!, incidentId);
  }

  /** An operator picks the alert up. */
  @Roles('support', 'safety', 'admin')
  @HttpCode(200)
  @Post('incidents/:incidentId/acknowledge')
  acknowledge(@Req() req: RequestWithUser, @Param('incidentId', new ZodPipe(IncidentId)) incidentId: string) {
    return this.incidents.acknowledge(req.user!, incidentId);
  }

  /** An operator closes the alert with an honest code. */
  @Roles('support', 'safety', 'admin')
  @HttpCode(200)
  @Post('incidents/:incidentId/resolve')
  resolve(
    @Req() req: RequestWithUser,
    @Param('incidentId', new ZodPipe(IncidentId)) incidentId: string,
    @Body(new ZodPipe(ResolveSchema)) body: { code: string; notes?: string },
  ) {
    if (typeof body.code !== 'string') throw badRequest('VALIDATION', 'A resolution code is required.');
    return this.incidents.resolve(req.user!, incidentId, body as never);
  }
}
