import { Global, Module } from '@nestjs/common';
import { ConfigService } from './env.js';

@Global()
@Module({
  providers: [ConfigService],
  exports: [ConfigService],
})
export class ConfigModule {}
