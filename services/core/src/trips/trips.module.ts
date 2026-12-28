import { Module } from '@nestjs/common';
import { LedgerModule } from '../ledger/ledger.module.js';
import { PricingModule } from '../pricing/pricing.module.js';
import { TripsController } from './trips.controller.js';
import { TripsService } from './trips.service.js';

@Module({ imports: [PricingModule, LedgerModule], controllers: [TripsController], providers: [TripsService], exports: [TripsService] })
export class TripsModule {}
