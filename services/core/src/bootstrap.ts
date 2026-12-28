import { INestApplication } from '@nestjs/common';
import { NestExpressApplication } from '@nestjs/platform-express';
import { json, urlencoded } from 'express';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { ConfigService } from './config/env.js';

/** Captures the raw JSON body for webhook signature checks. */
function captureRawBody(req: IncomingMessage & { rawBody?: Buffer }, _res: ServerResponse, buf: Buffer, _encoding: string): void {
  req.rawBody = buf;
}

/** Identical wiring for production and tests. */
export function configureApp(app: INestApplication, config: ConfigService): void {
  const expressApp = app as NestExpressApplication;
  expressApp.use(json({ limit: '1mb', verify: captureRawBody }));
  expressApp.use(urlencoded({ limit: '100kb', extended: false }));
  app.enableCors({ origin: true, credentials: true });
  expressApp.set('trust proxy', 1);
  app.enableShutdownHooks();
  void config;
}
