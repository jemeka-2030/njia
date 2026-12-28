import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

// Jest sandboxes process.env inside a test, so the loader is exercised in a
// real Node process, the way scripts and the server actually run it.
const loader = pathToFileURL(join(fileURLToPath(import.meta.url), '..', '..', 'src', 'config', 'dotenv.ts')).href;

function loadInChildProcess(dir: string, env: Record<string, string>): { loaded: boolean; probe: string | null; fileOnly: string | null; junkKeys: string[] } {
  const script = `
    import { loadDotEnvFile } from ${JSON.stringify(loader)};
    const loaded = loadDotEnvFile(${JSON.stringify(dir)});
    console.log(JSON.stringify({
      loaded,
      probe: process.env.NJIA_DOTENV_PROBE ?? null,
      fileOnly: process.env.NJIA_DOTENV_FILE_ONLY ?? null,
      junkKeys: Object.keys(process.env).filter((k) => /assignment|junk/i.test(k)),
    }));
  `;
  const out = execFileSync(process.execPath, ['--input-type=module', '-e', script], { env: { PATH: process.env.PATH ?? '', ...env }, encoding: 'utf8' });
  return JSON.parse(out.trim().split('\n').pop() ?? '{}');
}

describe('.env loading for local runs', () => {
  let dir = '';

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'njia-dotenv-'));
  });
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('is a no-op when there is no file', () => {
    expect(loadInChildProcess(dir, {}).loaded).toBe(false);
  });

  it('loads the file and never overrides the real environment', () => {
    writeFileSync(join(dir, '.env'), 'NJIA_DOTENV_PROBE=from-file\nNJIA_DOTENV_FILE_ONLY=1\n');
    const r = loadInChildProcess(dir, { NJIA_DOTENV_PROBE: 'from-environment' });
    expect(r.loaded).toBe(true);
    expect(r.probe).toBe('from-environment');
    expect(r.fileOnly).toBe('1');
  });

  it('fills in values the environment does not set', () => {
    writeFileSync(join(dir, '.env'), 'NJIA_DOTENV_FILE_ONLY=1\n');
    expect(loadInChildProcess(dir, {}).fileOnly).toBe('1');
  });

  it('tolerates lines that are not assignments without creating keys from them', () => {
    writeFileSync(join(dir, '.env'), '# a comment\nNJIA_DOTENV_FILE_ONLY=1\nthis line is junk\n');
    const r = loadInChildProcess(dir, {});
    expect(r.loaded).toBe(true);
    expect(r.fileOnly).toBe('1');
    expect(r.junkKeys).toEqual([]);
  });
});
