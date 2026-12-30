import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { z } from 'zod';
import { AuthUser, Roles } from '../common/auth.decorators.js';
import type { RequestWithUser } from '../common/auth.guards.js';
import { badRequest } from '../common/errors.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { DriversService, LocationPoint } from './drivers.service.js';

const AvailabilitySchema = z.object({ online: z.boolean() });
const LocationsSchema = z.object({
  points: z
    .array(
      z.object({
        lat: z.number().min(-90).max(90),
        lng: z.number().min(-180).max(180),
        at: z.string().datetime(),
        speedMps: z.number().min(0).max(120).optional(),
        headingDeg: z.number().min(0).lt(360).optional(),
        isMock: z.boolean().optional(),
      }),
    )
    .min(1)
    .max(120),
});
const DocumentSchema = z.object({ type: z.enum(['national_id', 'driving_licence', 'psv_badge', 'vehicle_registration', 'insurance', 'inspection']), expiresAt: z.string().datetime().nullable().default(null), storageKey: z.string().min(3).max(500) });
const Days = z.coerce.number().int().min(1).max(31).default(7);

@Controller('v1')
export class DriversController {
  constructor(private readonly drivers: DriversService) {}

  @Roles('driver')
  @Get('driver/me')
  summary(@Req() req: RequestWithUser) {
    return this.drivers.summary(user(req).userId);
  }

  @Roles('driver')
  @HttpCode(200)
  @Post('driver/availability')
  async availability(@Req() req: RequestWithUser, @Body(new ZodPipe(AvailabilitySchema)) body: { online: boolean }) {
    return this.drivers.setAvailability(user(req).userId, body.online);
  }

  @Roles('driver')
  @HttpCode(202)
  @Post('driver/locations')
  locations(@Req() req: RequestWithUser, @Body(new ZodPipe(LocationsSchema)) body: { points: LocationPoint[] }) {
    return this.drivers.ingestLocations(user(req).userId, body.points);
  }

  @Roles('driver')
  @Get('driver/earnings')
  earnings(@Req() req: RequestWithUser, @Query('days', new ZodPipe(Days)) days: number) {
    return this.drivers.earnings(user(req).userId, days);
  }

  @Roles('driver')
  @Get('driver/documents')
  documents(@Req() req: RequestWithUser) {
    return this.drivers.documents(user(req).userId);
  }

  @Roles('driver')
  @HttpCode(201)
  @Post('driver/documents')
  async addDocument(@Req() req: RequestWithUser, @Body(new ZodPipe(DocumentSchema)) body: { type: string; expiresAt: string | null; storageKey: string }) {
    await this.drivers.addDocument(user(req).userId, body);
    return { status: 'pending' };
  }

  @Roles('admin')
  @HttpCode(200)
  @Post('admin/drivers/:driverId/verify')
  verify(@Req() req: RequestWithUser, @Param('driverId') driverId: string) {
    if (!driverId.startsWith('user_')) throw badRequest('VALIDATION', 'Unknown driver id.');
    return this.drivers.verifyDriver(user(req), driverId);
  }
}

function user(req: RequestWithUser): AuthUser {
  if (!req.user) throw badRequest('UNAUTHENTICATED', 'Sign in.');
  return req.user;
}
