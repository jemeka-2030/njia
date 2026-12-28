// Development runner: compile with tsc in watch mode and restart the server
// on every recompile.
//
// Not tsx: esbuild does not emit the decorator metadata ("design:paramtypes")
// that Nest's dependency injection is built on, so the service cannot boot
// through it — constructors would receive undefined for everything injected
// by type. The compiled output is what runs, in development as in production.
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync } from 'node:fs';

const tsc = (args) => spawn('tsc', ['-p', 'tsconfig.build.json', ...args], { stdio: 'inherit' });

function copyMigrations() {
  mkdirSync('dist/db', { recursive: true });
  cpSync('src/db/migrations', 'dist/db/migrations', { recursive: true });
}

/** Waits for a child to exit; resolves false when it failed. */
const ok = (child) => new Promise((resolve) => child.once('close', (code) => resolve(code === 0)));

if (!(await ok(tsc([])))) {
  console.error('\nFirst compile failed — fix the type errors above; nothing was started.');
  process.exit(1);
}
copyMigrations();

const compiler = tsc(['--watch', '--preserveWatchOutput', '--pretty', 'false']);
const server = spawn(process.execPath, ['--watch', 'dist/main.js'], { stdio: 'inherit' });
const stop = () => {
  compiler.kill();
  server.kill();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
console.log('dev: watching src/ — the server restarts on every successful compile (Ctrl+C stops both)');
