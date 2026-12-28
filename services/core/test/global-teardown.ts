import { readFileSync, rmSync } from 'node:fs';
import type EmbeddedPostgres from 'embedded-postgres';

export default async function (): Promise<void> {
  const pg = (global as Record<string, unknown>).__njiaPg as EmbeddedPostgres | undefined;
  await pg?.stop();
  try {
    const { dir } = JSON.parse(readFileSync('/tmp/njia-test-pg.json', 'utf8'));
    await new Promise((r) => setTimeout(r, 300));
    rmSync(dir, { recursive: true, force: true });
  } catch {
    /* already gone */
  }
}
