import EmbeddedPostgres from 'embedded-postgres';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** Boots a real PostgreSQL once per Jest run. Tests read the connection details from /tmp/njia-test-pg.json. */
export default async function (): Promise<void> {
  const dir = join('/tmp', `njia-test-pg-${process.pid}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const port = 54000 + Math.floor(Math.random() * 5000);
  const pg = new EmbeddedPostgres({
    databaseDir: dir,
    port,
    user: 'njia',
    password: 'njia',
    persistent: false,
    initdbFlags: [],
    postgresFlags: ['-c', 'fsync=off', '-c', 'synchronous_commit=off', '-c', 'full_page_writes=off', '-c', 'max_connections=100'],
  });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase('njia_test');
  writeFileSync('/tmp/njia-test-pg.json', JSON.stringify({ dir, port, user: 'njia', password: 'njia', database: 'njia_test' }));
  (global as Record<string, unknown>).__njiaPg = pg;
}
