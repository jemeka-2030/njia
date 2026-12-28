import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { ConfigService } from './config/env.js';
import { configureApp } from './bootstrap.js';
import { DB } from './db/db.module.js';
import type { Db } from './db/db.js';
import { migrate } from './db/migrate.js';
import { loadDotEnvFile } from './config/dotenv.js';

async function bootstrap(): Promise<void> {
  const level = (process.env.LOG_LEVEL ?? 'log') as 'log' | 'error' | 'warn' | 'debug' | 'verbose' | 'fatal';
  const app = await NestFactory.create<NestExpressApplication>(AppModule, { logger: [level], rawBody: true });
  const config = app.get(ConfigService);
  if (config.get('MIGRATE_ON_START') === 'true') {
    const applied = await migrate(app.get<Db>(DB));
    new Logger('bootstrap').log(`migrations applied: ${applied.length ? applied.map((m) => m.name).join(', ') : 'none (already up to date)'}`);
  }
  configureApp(app, config);
  await app.listen(config.get('PORT'), '0.0.0.0');
  new Logger('bootstrap').log(`Njia core listening on :${config.get('PORT')} (${config.get('NODE_ENV')})`);
}

// Local runs read services/core/.env when it exists; the real environment always wins.
loadDotEnvFile();

void bootstrap();
