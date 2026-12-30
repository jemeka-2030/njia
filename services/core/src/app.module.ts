import { Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { JwtAuthGuard, RolesGuard } from './common/auth.guards.js';
import { RateLimitGuard } from './common/rate-limit.js';
import { CommonModule } from './common/common.module.js';
import { HttpExceptionFilter } from './common/http-exception.filter.js';
import { ConfigModule } from './config/config.module.js';
import { DatabaseModule } from './db/db.module.js';
import { OutboxModule } from './outbox/outbox.module.js';
import { LedgerModule } from './ledger/ledger.module.js';
import { HealthModule } from './health/health.module.js';
import { AuthModule } from './auth/auth.module.js';
import { DriversModule } from './drivers/drivers.module.js';
import { PricingModule } from './pricing/pricing.module.js';
import { TripsModule } from './trips/trips.module.js';
import { DispatchModule } from './dispatch/dispatch.module.js';
import { PaymentsModule } from './payments/payments.module.js';
import { RealtimeModule } from './realtime/realtime.module.js';
import { IncidentsModule } from './incidents/incidents.module.js';
import { RatingsModule } from './ratings/ratings.module.js';
import { PlacesModule } from './places/places.module.js';
import { AdminModule } from './admin/admin.module.js';

@Module({
  imports: [CommonModule, ConfigModule, DatabaseModule, OutboxModule, LedgerModule, HealthModule, AuthModule, DriversModule, PricingModule, TripsModule, DispatchModule, PaymentsModule, RealtimeModule, IncidentsModule, RatingsModule, PlacesModule, AdminModule],
  providers: [
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: RateLimitGuard },
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
  ],
})
export class AppModule {}
