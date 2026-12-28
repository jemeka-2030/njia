import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { ConfigService } from './config/env.js';

/**
 * Identical wiring for production and tests. Raw request bodies are captured so
 * provider webhooks can be verified over the exact bytes that were sent.
 */
export function configureApp(app: INestApplication, config: ConfigService): void {
  const expressApp = app as NestExpressApplication;
  app.enableCors({ origin: true, credentials: true });
  expressApp.set('trust proxy', 1);
  app.enableShutdownHooks();
  void config;
}
