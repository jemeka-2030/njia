import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import { configureApp } from '../src/bootstrap.js';
import { ConfigService } from '../src/config/env.js';
import { DB, Db } from '../src/db/db.js';
import { migrate } from '../src/db/migrate.js';
import { DispatchService } from '../src/dispatch/dispatch.service.js';
import { DriversService } from '../src/drivers/drivers.service.js';
import { OutboxWorker } from '../src/outbox/outbox.worker.js';
import { TripsService } from '../src/trips/trips.service.js';
import { rawPool, testDbUrl } from './db.js';
import { applyTestEnv } from './env.js';

export interface TestApp {
  app: INestApplication;
  url: string;
  db: Db;
  dispatch: DispatchService;
  trips: TripsService;
  drivers: DriversService;
  outbox: OutboxWorker;
  http: () => ReturnType<typeof request>;
}

/** Empties the schema and applies every migration. */
export async function freshSchema(): Promise<void> {
  const pool = rawPool();
  try {
    await pool.query('drop schema if exists public cascade; create schema public;');
  } finally {
    await pool.end();
  }
  const { createDb } = await import('../src/db/db.js');
  const db = createDb(testDbUrl(), 2);
  try {
    await migrate(db);
    const { seedReferenceData } = await import('../src/seed/reference-data.js');
    await seedReferenceData(db);
  } finally {
    await db.close();
  }
}

/** Boots the whole Nest app (HTTP + Socket.IO) on a random port. */
export async function createTestApp(env: Partial<Record<string, string>> = {}): Promise<TestApp> {
  applyTestEnv(env);
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ logger: process.env.NJIA_TEST_LOG ? ['error', 'warn', 'log'] : false, rawBody: true });
  configureApp(app, app.get(ConfigService));
  await app.init();
  await app.listen(0);
  const url = await app.getUrl();
  return {
    app,
    url,
    db: app.get<Db>(DB),
    dispatch: app.get(DispatchService),
    trips: app.get(TripsService),
    drivers: app.get(DriversService),
    outbox: app.get(OutboxWorker),
    http: () => request(url),
  };
}

export async function closeApp(t: TestApp): Promise<void> {
  await t.app.close();
  await t.db.close();
}
