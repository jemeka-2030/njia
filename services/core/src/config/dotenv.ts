import { join } from 'node:path';

/**
 * Loads `.env` from a directory when that file exists, for local runs.
 *
 * The real environment always wins: a value already set in the process is
 * never overridden, so `PORT=5000 node dist/main.js` and container
 * configuration keep working whether or not a `.env` is lying around.
 *
 * Returns whether a file was loaded. Tests never call this — they set their
 * environment explicitly.
 */
export function loadDotEnvFile(dir: string = process.cwd()): boolean {
  const file = join(dir, '.env');
  try {
    process.loadEnvFile(file);
    return true;
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw new Error(`Could not load ${file}: ${(e as Error).message}`);
  }
}
