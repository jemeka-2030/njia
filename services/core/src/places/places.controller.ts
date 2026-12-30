import { Body, Controller, Delete, Get, HttpCode, Param, Post, Req } from '@nestjs/common';
import { z } from 'zod';
import { Roles } from '../common/auth.decorators.js';
import type { RequestWithUser } from '../common/auth.guards.js';
import { ZodPipe } from '../common/zod.pipe.js';
import { PlacesService, SavePlaceSchema } from './places.service.js';

const PlaceId = z.string().regex(/^place_[a-z0-9]{6,24}$/);

@Controller('v1')
export class PlacesController {
  constructor(private readonly places: PlacesService) {}

  @Roles('passenger')
  @Get('places')
  list(@Req() req: RequestWithUser) {
    return this.places.list(req.user!);
  }

  @Roles('passenger')
  @HttpCode(201)
  @Post('places')
  save(@Req() req: RequestWithUser, @Body(new ZodPipe(SavePlaceSchema)) body: unknown) {
    return this.places.save(req.user!, body as never);
  }

  @Roles('passenger')
  @HttpCode(204)
  @Delete('places/:placeId')
  remove(@Req() req: RequestWithUser, @Param('placeId', new ZodPipe(PlaceId)) placeId: string) {
    return this.places.remove(req.user!, placeId);
  }
}
