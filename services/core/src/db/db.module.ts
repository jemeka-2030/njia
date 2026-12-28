import { Global, Module } from '@nestjs/common';
import { ConfigService } from '../config/env.js';
import { createDb, DB, Db } from './db.js';

export { DB };
export type { Db };

@Global()
@Module({
  providers: [{ provide: DB, inject: [ConfigService], useFactory: (config: ConfigService) => createDb(config.get('DATABASE_URL')) }],
  exports: [DB],
})
export class DatabaseModule {}
