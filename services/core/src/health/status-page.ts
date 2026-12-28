/**
 * The page served at `/`: what this service is, whether it is healthy, and —
 * outside production — every route this build serves. The route table is read
 * from the controllers themselves, so it cannot go stale.
 *
 * Self-contained: tokens, styles and script are inlined, and the page only
 * ever calls this origin.
 */
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import { DiscoveryService, Reflector } from '@nestjs/core';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { IS_PUBLIC, ROLES_KEY } from '../common/auth.decorators.js';
import type { Role } from '../common/auth.decorators.js';
import type { Env } from '../config/env.js';

export interface RouteInfo {
  method: string;
  path: string;
  /** `public`, the roles allowed, or `token` for any signed-in user. */
  access: string;
}

const METHOD_NAMES = Object.values(RequestMethod).filter((v): v is string => typeof v === 'string');

/** Every HTTP route the controllers registered, with how it is guarded. */
export function listRoutes(discovery: DiscoveryService, reflector: Reflector): RouteInfo[] {
  const routes: RouteInfo[] = [];
  for (const wrapper of discovery.getControllers()) {
    const instance = wrapper.instance;
    if (!instance) continue;
    const prefix: string = Reflect.getMetadata(PATH_METADATA, wrapper.metatype ?? Object.getPrototypeOf(instance).constructor) ?? '';
    for (const name of Object.getOwnPropertyNames(Object.getPrototypeOf(instance))) {
      if (name === 'constructor') continue;
      const handler = (instance as Record<string, unknown>)[name];
      if (typeof handler !== 'function') continue;
      const path: string | undefined = Reflect.getMetadata(PATH_METADATA, handler);
      const method: RequestMethod | undefined = Reflect.getMetadata(METHOD_METADATA, handler);
      if (path === undefined || method === undefined) continue;
      const roles = reflector.get<Role[] | undefined>(ROLES_KEY, handler);
      routes.push({
        method: METHOD_NAMES[method],
        path: `/${prefix}/${path}`.replace(/\/{2,}/g, '/').replace(/\/$/, '') || '/',
        access: reflector.get<boolean | undefined>(IS_PUBLIC, handler) ? 'public' : roles?.length ? roles.join(' · ') : 'token',
      });
    }
  }
  return routes.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
}

let cachedCss: string | null = null;

/** The generated Wayline CSS (`@njia/design-tokens`), so the page is styled by the tokens themselves. */
function waylineCss(): string {
  if (cachedCss !== null) return cachedCss;
  try {
    cachedCss = readFileSync(createRequire(import.meta.url).resolve('@njia/design-tokens/css/wayline.css'), 'utf8');
  } catch {
    cachedCss = '';
  }
  return cachedCss;
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);
}

export interface StatusPageModel {
  environment: Env['NODE_ENV'];
  devOtpCode: string | null;
  /** `null` in production: the API surface is not published there. */
  routes: RouteInfo[] | null;
}

const PAGE_CSS = `
  :root { color-scheme: light; }
  html[data-nj-theme="jioni"], html[data-nj-theme="usiku"] { color-scheme: dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--nj-surface-primary, #F5F0E6);
    color: var(--nj-text-primary, #122029);
    font: 16px/1.45 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  main { max-width: 46rem; margin: 0 auto; padding: 2rem 1.25rem 3rem; }
  h1 { margin: 0; font-size: 1.75rem; line-height: 1.15; letter-spacing: -0.01em; }
  h1 small { display: block; margin-top: .25rem; font-size: 1rem; font-weight: 400; color: var(--nj-text-secondary, #5B6873); }
  .tagline { margin: .75rem 0 0; color: var(--nj-text-secondary, #5B6873); }
  .ribbon { height: 4px; margin: 1.25rem 0 1.5rem; border-radius: 999px; background: var(--nj-border-default, #E4E0D6); overflow: hidden; }
  .ribbon i { display: block; height: 100%; width: 100%; border-radius: 999px; background: var(--nj-ribbon-default, #0C7060); }
  .tiles { display: grid; grid-template-columns: repeat(auto-fit, minmax(9.5rem, 1fr)); gap: .75rem; }
  .tile { padding: .85rem 1rem; border-radius: 20px; background: var(--nj-surface-elevated, #FFFFFF); border: 1px solid var(--nj-border-default, #E4E0D6); }
  .tile span { display: block; font-size: .8rem; color: var(--nj-text-secondary, #5B6873); }
  .tile strong { display: block; margin-top: .15rem; font-size: 1.05rem; font-weight: 600; }
  .tile .ok { color: var(--nj-ribbon-default, #0C7060); }
  .tile .down { color: var(--nj-feedback-emergency, #E5484D); }
  section { margin-top: 2rem; }
  h2 { margin: 0 0 .75rem; font-size: 1.1rem; }
  p, pre { margin: 0 0 .75rem; }
  pre { padding: .75rem 1rem; overflow-x: auto; border-radius: 12px; background: var(--nj-surface-elevated, #FFFFFF); border: 1px solid var(--nj-border-default, #E4E0D6); font-size: .85rem; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
  input[type="search"] { width: 100%; margin-bottom: .75rem; padding: .6rem .85rem; border-radius: 12px; font: inherit; color: inherit; background: var(--nj-surface-elevated, #FFFFFF); border: 1px solid var(--nj-border-strong, #6B7A8A); }
  .table { overflow-x: auto; border-radius: 20px; border: 1px solid var(--nj-border-default, #E4E0D6); background: var(--nj-surface-elevated, #FFFFFF); }
  table { width: 100%; border-collapse: collapse; font-size: .9rem; }
  th, td { padding: .5rem .85rem; text-align: left; white-space: nowrap; border-bottom: 1px solid var(--nj-border-default, #E4E0D6); }
  tr:last-child td { border-bottom: 0; }
  th { font-size: .75rem; text-transform: uppercase; letter-spacing: .04em; color: var(--nj-text-secondary, #5B6873); }
  td.method { font-weight: 600; color: var(--nj-ribbon-default, #0C7060); width: 5.5rem; }
  td.path code { font-size: .85rem; }
  td.access { color: var(--nj-text-secondary, #5B6873); }
  footer { margin-top: 2.5rem; font-size: .8rem; color: var(--nj-text-secondary, #5B6873); }
`;

const PAGE_SCRIPT = `(function () {
  // The moods tile the day, and night wraps past midnight: usiku is 20–05.
  var moods = [[5, 'sahabu'], [8, 'mochana'], [17, 'jioni'], [20, 'usiku']];
  var hour = new Date().getHours();
  var mood = 'usiku';
  for (var i = 0; i < moods.length; i += 1) {
    if (hour >= moods[i][0]) mood = moods[i][1];
  }
  document.documentElement.setAttribute('data-nj-theme', mood);
  function show(id, ok, text) {
    var el = document.getElementById(id);
    el.textContent = text;
    el.className = ok ? 'ok' : 'down';
  }
  function probe(url, label) {
    fetch(url, { cache: 'no-store' })
      .then(function (r) { return r.json(); })
      .then(function (body) {
        if (label === 'live') show('live', body.status === 'ok', body.status === 'ok' ? 'running' : 'not answering');
        else show('ready', body.status === 'ready', body.status === 'ready' ? 'ready · ' + body.migrationsApplied + ' migrations' : 'not ready');
      })
      .catch(function () { show(label, false, 'not answering'); });
  }
  function tick() { probe('/healthz', 'live'); probe('/readyz', 'ready'); }
  tick();
  setInterval(tick, 5000);
  var filter = document.getElementById('filter');
  if (!filter) return;
  filter.addEventListener('input', function () {
    var q = this.value.toLowerCase();
    var rows = document.querySelectorAll('tbody tr');
    for (var i = 0; i < rows.length; i += 1) rows[i].hidden = rows[i].textContent.toLowerCase().indexOf(q) === -1;
  });
})();`;

export function renderStatusPage(model: StatusPageModel): string {
  const rows = model.routes
    ? model.routes
        .map((r) => `          <tr><td class="method">${escapeHtml(r.method)}</td><td class="path"><code>${escapeHtml(r.path)}</code></td><td class="access">${escapeHtml(r.access)}</td></tr>`)
        .join('\n')
    : '';
  const api =
    model.routes !== null
      ? `    <section>
      <h2>API as this build serves it</h2>
      <input id="filter" type="search" placeholder="Filter routes — try: trips, otp, driver" aria-label="Filter routes">
      <div class="table">
        <table>
          <thead><tr><th>Method</th><th>Path</th><th>Access</th></tr></thead>
          <tbody>
${rows}
          </tbody>
        </table>
      </div>
    </section>`
      : `    <section>
      <h2>API surface</h2>
      <p>This build runs in production, so the route table is not published. Its health is all it says about itself.</p>
    </section>`;
  const signIn =
    model.devOtpCode !== null
      ? `    <section>
      <h2>Sign in without SMS</h2>
      <p>Outside production, any phone number accepts the fixed development code <code>${escapeHtml(model.devOtpCode)}</code>. Nothing is sent.</p>
      <pre>curl -X POST /v1/auth/otp/request -H 'content-type: application/json' -d '{ "phone": "+254700000000" }'

curl -X POST /v1/auth/otp/verify -H 'content-type: application/json' \\
  -d '{ "phone": "+254700000000", "code": "${escapeHtml(model.devOtpCode)}", "deviceId": "dev-1", "platform": "web" }'</pre>
    </section>`
      : '';
  return `<!doctype html>
<html lang="en" data-nj-theme="mochana">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Njia · platform core</title>
  <style>${waylineCss()}
${PAGE_CSS}  </style>
</head>
<body>
  <main>
    <header>
      <h1>Njia<small>platform core</small></h1>
      <p class="tagline">Know the way. Know the price. Know who's driving.</p>
      <div class="ribbon" aria-hidden="true"><i></i></div>
    </header>
    <div class="tiles">
      <div class="tile"><span>Process</span><strong id="live">checking…</strong></div>
      <div class="tile"><span>Database</span><strong id="ready">checking…</strong></div>
      <div class="tile"><span>Environment</span><strong>${escapeHtml(model.environment)}</strong></div>
      <div class="tile"><span>Routes in this build</span><strong>${model.routes ? model.routes.length : 'not published'}</strong></div>
    </div>
${api}
${signIn}    <footer>Styled by the generated Wayline tokens · health is probed every 5 seconds</footer>
  </main>
  <script>${PAGE_SCRIPT}</script>
</body>
</html>
`;
}
