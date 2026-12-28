import { Module } from '@nestjs/common';
import { DriversModule } from '../drivers/drivers.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { TripsModule } from '../trips/trips.module.js';
import { DispatchController } from './dispatch.controller.js';
import { DispatchService } from './dispatch.service.js';

@Module({ imports: [TripsModule, PricingModule, DriversModule], controllers: [DispatchController], providers: [DispatchService], exports: [DispatchService] })
export class DispatchModule {}
