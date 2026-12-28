import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import type { Db } from './db.js';

export interface AppliedMigration {
  version: number;
  name: string;
}

/** Applies every not-yet-applied `migrations/NNN_name.sql` in order, each in its own transaction. */
export async function migrate(db: Db, dir = fileURLToPath(new URL('./migrations', import.meta.url))): Promise<AppliedMigration[]> {
  const client = await db.pool.connect();
  const applied: AppliedMigration[] = [];
  try {
    await client.query('select pg_advisory_lock($1)', [7_262_026]);
    await client.query('create table if not exists schema_migrations (version int primary key, name text not null, applied_at timestamptz not null default now())');
    const files = readdirSync(dir)
      .filter((f) => /^\d{3}_.+\.sql$/.test(f))
      .sort();
    for (const file of files) {
      const version = Number(file.slice(0, 3));
      const name = file.slice(4, -4);
      const done = await client.query('select 1 from schema_migrations where version = $1', [version]);
      if (done.rowCount) continue;
      await client.query('BEGIN');
      try {
        await client.query(readFileSync(join(dir, file), 'utf8'));
        await client.query('insert into schema_migrations (version, name) values ($1, $2)', [version, name]);
        await client.query('COMMIT');
        applied.push({ version, name });
      } catch (e) {
        await client.query('ROLLBACK');
        throw new Error(`migration ${file} failed: ${(e as Error).message}`);
      }
    }
    await client.query('select pg_advisory_unlock($1)', [7_262_026]);
  } finally {
    client.release();
  }
  return applied;
}
