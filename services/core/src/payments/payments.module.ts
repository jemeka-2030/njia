import { Module } from '@nestjs/common';
import { TripsModule } from '../trips/trips.module.js';
import { PaymentProvider, MockPaymentProvider } from './payment.provider.js';
import { PaymentsController } from './payments.controller.js';
import { PaymentsService } from './payments.service.js';
import { PayoutsService } from './payouts.service.js';

@Module({ imports: [TripsModule], controllers: [PaymentsController], providers: [PaymentsService, PayoutsService, { provide: PaymentProvider, useClass: MockPaymentProvider }] })
export class PaymentsModule {}
