import { Global, Module } from '@nestjs/common';
import { AuditService } from './audit.js';
import { RateLimiter } from './rate-limit.js';

/** Cross-cutting, dependency-free services every module may use. */
@Global()
@Module({
  providers: [RateLimiter, AuditService],
  exports: [RateLimiter, AuditService],
})
export class CommonModule {}
