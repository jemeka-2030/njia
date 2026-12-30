import { Body, Controller, Get, HttpCode, Param, Post, Query, Req } from '@nestjs/common';
import { z } from 'zod';
import { TripEvent, TripStatus } from '@njia/domain';
import { Roles } from '../common/auth.decorators.js';
import type { RequestWithUser } from '../common/auth.guards.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { BookTripSchema, CompleteTripSchema, TripsService } from './trips.service.js';

const Id = z.string().regex(/^trip_[a-z0-9]{6,24}$/);
const Pin = z.object({ pin: z.string().regex(/^\d{4}$/, 'Enter the 4-digit PIN') });
const Reason = z.object({ reason: z.string().max(60).optional() });
const Limit = z.coerce.number().int().min(1).max(50).default(20);
const Before = z.string().datetime().optional();

@Controller('v1')
export class TripsController {
  constructor(private readonly trips: TripsService) {}

  /**
   * The caller's live trip, if any — the app's resume point. Declared before
   * trips/:tripId so "active" is never mistaken for an id.
   */
  @Get('trips/active')
  async active(@Req() req: RequestWithUser) {
    return this.trips.activeFor(req.user!);
  }

  /** The passenger's past trips, newest first — the receipt drawer. */
  @Roles('passenger')
  @Get('trips')
  history(
    @Req() req: RequestWithUser,
    @Query('limit', new ZodPipe(Limit)) limit: number,
    @Query('before', new ZodPipe(Before)) before?: string,
  ) {
    return this.trips.history(req.user!, limit, before);
  }

  /** Book from a quote. Returns the trip plus the pickup PIN for the passenger to show the driver. */
  @Roles('passenger')
  @HttpCode(201)
  @Post('trips')
  async book(@Req() req: RequestWithUser, @Body(new ZodPipe(BookTripSchema)) body: unknown) {
    const trip = await this.trips.book(req.user!, body as never);
    return { trip, pin: this.trips.pinFor(trip.id) };
  }

  @Get('trips/:tripId')
  async get(@Req() req: RequestWithUser, @Param('tripId', new ZodPipe(Id)) tripId: string) {
    const trip = await this.trips.getFor(req.user!, tripId);
    const isPassenger = req.user!.userId === trip.passengerId;
    return { trip, ...(isPassenger && trip.status !== TripStatus.CANCELLED_BY_PASSENGER ? { pin: this.trips.pinFor(trip.id) } : {}) };
  }

  @Get('trips/:tripId/events')
  async events(@Req() req: RequestWithUser, @Param('tripId', new ZodPipe(Id)) tripId: string, @Query('after', new ZodPipe(z.coerce.number().int().min(0).default(0))) after: number) {
    await this.trips.getFor(req.user!, tripId);
    const events: Array<TripEvent & { seq: number }> = await this.trips.events(tripId, after);
    return { events, lastSeq: events.length ? events[events.length - 1].seq : after };
  }

  @Roles('passenger')
  @HttpCode(200)
  @Post('trips/:tripId/cancel')
  cancel(@Req() req: RequestWithUser, @Param('tripId', new ZodPipe(Id)) tripId: string, @Body(new ZodPipe(Reason)) body: { reason?: string }) {
    return this.trips.cancel(req.user!, tripId, body.reason ?? '').then((trip) => ({ trip }));
  }

  @Roles('passenger')
  @HttpCode(200)
  @Post('trips/:tripId/retry')
  retry(@Req() req: RequestWithUser, @Param('tripId', new ZodPipe(Id)) tripId: string) {
    return this.trips.retry(req.user!, tripId).then((trip) => ({ trip }));
  }

  @Roles('driver')
  @HttpCode(200)
  @Post('trips/:tripId/pickup')
  pickup(@Req() req: RequestWithUser, @Param('tripId', new ZodPipe(Id)) tripId: string) {
    return this.trips.startPickup(req.user!, tripId).then((trip) => ({ trip: this.trips.presentForDriver(trip) }));
  }

  @Roles('driver')
  @HttpCode(200)
  @Post('trips/:tripId/arrive')
  arrive(@Req() req: RequestWithUser, @Param('tripId', new ZodPipe(Id)) tripId: string) {
    return this.trips.arrive(req.user!, tripId).then((trip) => ({ trip: this.trips.presentForDriver(trip) }));
  }

  @Roles('driver')
  @HttpCode(200)
  @Post('trips/:tripId/start')
  start(@Req() req: RequestWithUser, @Param('tripId', new ZodPipe(Id)) tripId: string, @Body(new ZodPipe(Pin)) body: { pin: string }) {
    return this.trips.startTrip(req.user!, tripId, body.pin).then((trip) => ({ trip: this.trips.presentForDriver(trip) }));
  }

  @Roles('driver')
  @HttpCode(200)
  @Post('trips/:tripId/complete')
  complete(@Req() req: RequestWithUser, @Param('tripId', new ZodPipe(Id)) tripId: string, @Body(new ZodPipe(CompleteTripSchema)) body: unknown) {
    return this.trips.completeTrip(req.user!, tripId, body as never).then((r) => ({ ...r, trip: this.trips.presentForDriver(r.trip) }));
  }

  /** Drivers cancel through their own path so the two roles never collide. */
  @Roles('driver')
  @HttpCode(200)
  @Post('trips/:tripId/driver-cancel')
  driverCancel(@Req() req: RequestWithUser, @Param('tripId', new ZodPipe(Id)) tripId: string, @Body(new ZodPipe(Reason)) body: { reason?: string }) {
    return this.trips.driverCancel(req.user!, tripId, body.reason ?? 'DRIVER_CANCELLED').then((trip) => ({ trip: this.trips.presentForDriver(trip) }));
  }
}

