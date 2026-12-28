import { openApiDocument, routeTable, type OperationSpec } from './openapi.js';
import { eventJsonSchemas } from './events.js';

const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

describe('the OpenAPI document', () => {
  it('is OpenAPI 3.1 and describes itself', () => {
    expect(openApiDocument.openapi).toBe('3.1.0');
    expect(openApiDocument.info.title).toBe('Njia platform core');
    expect(openApiDocument.servers).toEqual([{ url: '/', description: 'This service' }]);
  });

  it('gives every operation a summary, an access level and responses', () => {
    for (const [path, item] of Object.entries(openApiDocument.paths)) {
      const ops = METHODS.map((m) => [m, (item as Record<string, OperationSpec | undefined>)[m]] as const).filter(([, op]) => op !== undefined);
      expect(ops.length).toBeGreaterThan(0);
      for (const [method, op] of ops) {
        if (typeof op!.summary !== 'string' || op!.summary.length === 0) throw new Error(`${method} ${path} has no summary`);
        expect(op!['x-njia-access']).toMatch(/^(public|token|passenger|driver|admin( · finance)?|admin · finance)$/);
        expect(Object.keys(op!.responses).length).toBeGreaterThan(0);
        for (const code of Object.keys(op!.responses)) expect(Number(code)).toBeGreaterThanOrEqual(200);
      }
    }
  });

  it('marks protected routes with bearer security and public routes without it', () => {
    for (const r of routeTable()) {
      const item = openApiDocument.paths[r.path as keyof typeof openApiDocument.paths] as Record<string, OperationSpec | undefined>;
      const op = item[r.method.toLowerCase()];
      if (r.access === 'public') expect(op!.security).toBeUndefined();
      else expect(op!.security).toEqual([{ bearerAuth: [] }]);
    }
  });

  it('never lets a path dangle: every $ref resolves', () => {
    const schemas = openApiDocument.components.schemas as Record<string, unknown>;
    const seen = new Set<string>();
    let queue: unknown[] = [];
    const walk = (node: unknown): void => {
      if (Array.isArray(node)) {
        node.forEach(walk);
        return;
      }
      if (node && typeof node === 'object') {
        for (const [key, value] of Object.entries(node as Record<string, unknown>)) {
          if (key === '$ref') {
            const m = /^#\/components\/schemas\/(.+)$/.exec(String(value));
            expect(m).not.toBeNull();
            expect(schemas[m![1]]).toBeDefined();
            if (!seen.has(m![1])) {
              seen.add(m![1]);
              queue.push(schemas[m![1]]);
            }
          } else {
            walk(value);
          }
        }
      }
    };
    walk(openApiDocument.paths);
    walk(eventJsonSchemas);
    // Components reference each other; follow those transitively.
    while (queue.length > 0) {
      const batch = queue;
      queue = [];
      for (const node of batch) walk(node);
    }
    // Every component schema is reachable — no dead weight.
    for (const name of Object.keys(schemas)) {
      if (!seen.has(name)) throw new Error(`component schema '${name}' is never referenced`);
    }
  });

  it('orders the route table like the status page does (path, then method)', () => {
    const table = routeTable();
    const sorted = [...table].sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
    expect(table).toEqual(sorted);
    expect(new Set(table.map((r) => `${r.method} ${r.path}`)).size).toBe(table.length);
  });

  it('documents the bearer scheme and the error envelope', () => {
    expect((openApiDocument.components.securitySchemes as Record<string, unknown>).bearerAuth).toBeDefined();
    const error = (openApiDocument.components.schemas as unknown as Record<string, { required?: string[] }>).Error;
    expect(error.required).toContain('error');
  });
});
