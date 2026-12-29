import EmbeddedPostgres from 'embedded-postgres';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createConnection } from 'node:net';
import { join } from 'node:path';
import { loadDotEnvFile } from '../config/dotenv.js';

/**
 * Local PostgreSQL without Docker, for developing against the real thing.
 *
 *   npm run db:start --workspace @njia/core    starts a detached server
 *   npm run db:status --workspace @njia/core   says whether it is up
 *   npm run db:stop --workspace @njia/core     stops it, keeping the data
 *
 * It uses the same embedded PostgreSQL 18 binaries the tests and CI use, and
 * keeps its data in services/core/.pgdata/dev. Development only: fsync is off,
 * so never point anything at it that you cannot afford to lose.
 */
const serviceRoot = process.cwd();
loadDotEnvFile(serviceRoot);

const PORT = Number(process.env.PGPORT ?? 5432);
const USER = 'njia';
const PASSWORD = 'njia';
const DATABASE = 'njia';
const dataDir = join(serviceRoot, '.pgdata', 'dev');
const pidFile = join(serviceRoot, '.pgdata', 'dev.pid');
const logFile = join(serviceRoot, '.pgdata', 'dev.log');
const url = `postgres://${USER}:${PASSWORD}@127.0.0.1:${PORT}/${DATABASE}`;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** True when something already accepts connections on the port. */
function accepting(): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = createConnection({ host: '127.0.0.1', port: PORT });
    socket.setTimeout(500);
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
  });
}

function readPid(): number | null {
  try {
    const pid = Number(readFileSync(pidFile, 'utf8'));
    return Number.isInteger(pid) && pid > 0 ? pid : null;
  } catch {
    return null;
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
}

function createPg() {
  return new EmbeddedPostgres({
    databaseDir: dataDir,
    port: PORT,
    user: USER,
    password: PASSWORD,
    persistent: true,
    // Postgres refuses to run as root, and containers often are root:
    // hand it a real `postgres` user when we are, and let the library
    // create it (and own the data directory) as needed.
    createPostgresUser: process.getuid?.() === 0,
    initdbFlags: [],
    postgresFlags: ['-c', 'fsync=off', '-c', 'full_page_writes=off', '-c', 'max_connections=20'],
    // npm 11 blocks install scripts by default, so the platform package's
    // postinstall (which recreates its symlinks) may never have run.
    autoRehydrateSymlinks: true,
    onLog: (message) => console.log(new Date().toISOString(), message),
    onError: (e) => console.error(new Date().toISOString(), e),
  });
}

/** The long-lived process that owns the server. Started detached by `start`. */
async function daemon(): Promise<void> {
  if (!existsSync(join(dataDir, 'PG_VERSION'))) {
    mkdirSync(dataDir, { recursive: true });
    await createPg().initialise();
  }
  const pg = createPg();
  await pg.start();
  await pg.createDatabase(DATABASE).catch((e: unknown) => {
    if (!/already exists/.test(String((e as Error).message))) throw e;
  });
  writeFileSync(pidFile, String(process.pid));
  console.log(`${new Date().toISOString()} postgresql ready at ${url} (data: ${dataDir})`);

  let stopping = false;
  const shutdown = (signal: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`${new Date().toISOString()} received ${signal}; stopping postgresql`);
    void pg.stop().finally(() => process.exit(0));
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
}

async function start(): Promise<void> {
  if (await accepting()) {
    console.log(`PostgreSQL is already accepting connections at ${url}`);
    return;
  }
  mkdirSync(join(serviceRoot, '.pgdata'), { recursive: true });
  const out = openSync(logFile, 'a');
  // Detached, with its own session: it outlives this command and the shell.
  const child = spawn(process.execPath, [...process.execArgv, process.argv[1], '--daemon'], { detached: true, stdio: ['ignore', out, out] });
  child.unref();
  for (let i = 0; i < 150; i += 1) {
    if (await accepting()) {
      console.log(`PostgreSQL ready at ${url} (data kept in ${dataDir})`);
      return;
    }
    await sleep(200);
  }
  throw new Error(`PostgreSQL did not come up within 30 s — see ${logFile}`);
}

async function stop(): Promise<void> {
  const pid = readPid();
  if (pid !== null && alive(pid)) process.kill(pid, 'SIGTERM');
  for (let i = 0; i < 100 && (await accepting()); i += 1) await sleep(100);
  if (await accepting()) {
    // The daemon died and left a server behind: ask that server itself.
    const postmasterPid = join(dataDir, 'postmaster.pid');
    if (existsSync(postmasterPid)) process.kill(Number(readFileSync(postmasterPid, 'utf8').split('\n')[0]), 'SIGINT');
    for (let i = 0; i < 100 && (await accepting()); i += 1) await sleep(100);
  }
  rmSync(pidFile, { force: true });
  console.log((await accepting()) ? 'PostgreSQL is still running — stop it by hand' : `PostgreSQL stopped (data kept in ${dataDir})`);
}

async function status(): Promise<void> {
  console.log((await accepting()) ? `PostgreSQL running at ${url}` : 'PostgreSQL is not running');
}

const command = process.argv[2] ?? 'status';
try {
  if (process.argv.includes('--daemon')) await daemon();
  else if (command === 'start') await start();
  else if (command === 'stop') await stop();
  else if (command === 'status') await status();
  else {
    console.error('usage: dev-db.ts [start|stop|status]');
    process.exit(2);
  }
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
}
