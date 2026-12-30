import { Module } from '@nestjs/common';
import { TripsModule } from '../trips/trips.module.js';
import { RatingsController } from './ratings.controller.js';
import { RatingsService } from './ratings.service.js';

@Module({
  imports: [TripsModule],
  controllers: [RatingsController],
  providers: [RatingsService],
})
export class RatingsModule {}
