import { readFileSync } from 'node:fs';
import { Pool } from 'pg';

export interface TestDbInfo {
  dir: string;
  port: number;
  user: string;
  password: string;
  database: string;
}

export const testDbInfo = (): TestDbInfo => JSON.parse(readFileSync('/tmp/njia-test-pg.json', 'utf8'));
export const testDbUrl = (info = testDbInfo()) => `postgres://${info.user}:${info.password}@127.0.0.1:${info.port}/${info.database}`;

/** A raw pool for arranging state directly. */
export const rawPool = () => new Pool({ connectionString: testDbUrl(), max: 4 });

export async function resetSchema(): Promise<void> {
  const pool = rawPool();
  try {
    await pool.query('drop schema if exists public cascade; create schema public;');
  } finally {
    await pool.end();
  }
}
