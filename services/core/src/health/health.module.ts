import { Module } from '@nestjs/common';
import { DiscoveryModule } from '@nestjs/core';
import { HealthController } from './health.controller.js';

// DiscoveryModule lets the status page read the registered routes off the controllers.
@Module({
  imports: [DiscoveryModule],
  controllers: [HealthController],
})
export class HealthModule {}
