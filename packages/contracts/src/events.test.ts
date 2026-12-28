import { z } from 'zod';
import { dispatchDecisionSchema, eventJsonSchemas, eventSchemas, tripEventSchema, tripLocationSchema, actorSchema } from './events.js';
import { openApiDocument } from './openapi.js';

/** Resolves #/components/schemas/… refs from the OpenAPI document. */
const componentsResolver = (name: string): Record<string, unknown> => {
  const node = (openApiDocument.components.schemas as Record<string, unknown>)[name];
  if (!node) throw new Error(`$ref points at nothing: ${name}`);
  return node as Record<string, unknown>;
};

/**
 * Walks a zod schema into a plain shape: keys of objects, required-ness,
 * enum values, nested arrays. Anything the walker does not understand throws,
 * so a schema can never quietly drift from the JSON Schema that mirrors it.
 */
type Shape =
  | { kind: 'object'; properties: Record<string, Shape>; required: string[] }
  | { kind: 'array'; items: Shape }
  | { kind: 'enum'; values: string[] }
  | { kind: 'scalar' };

function zodShape(schema: z.core.$ZodType): Shape {
  if (schema instanceof z.ZodObject) {
    const properties: Record<string, Shape> = {};
    const required: string[] = [];
    for (const [key, value] of Object.entries(schema.shape)) {
      const inner = unwrap(value);
      properties[key] = zodShape(inner);
      if (!isOptional(value)) required.push(key);
    }
    return { kind: 'object', properties, required };
  }
  if (schema instanceof z.ZodArray) return { kind: 'array', items: zodShape(schema.element) };
  if (schema instanceof z.ZodEnum) return { kind: 'enum', values: [...schema.options] as string[] };
  if (schema instanceof z.ZodString || schema instanceof z.ZodNumber || schema instanceof z.ZodRecord || schema instanceof z.ZodBoolean || schema instanceof z.ZodUnknown || schema instanceof z.ZodNullable) return { kind: 'scalar' };
  throw new Error(`the event-schema walker does not understand ${schema.constructor.name}; extend it or simplify the schema`);
}

function unwrap(schema: z.core.$ZodType): z.core.$ZodType {
  let s = schema;
  while (s instanceof z.ZodOptional || s instanceof z.ZodNullable || s instanceof z.ZodDefault) {
    s = s instanceof z.ZodDefault ? (s.def.innerType as z.core.$ZodType) : s.unwrap();
  }
  return s;
}

function isOptional(schema: z.core.$ZodType): boolean {
  return schema instanceof z.ZodOptional || schema instanceof z.ZodDefault;
}

/** The same walk over the JSON Schema side, resolving $refs against the OpenAPI components. */
type Resolver = (name: string) => Record<string, unknown>;
function jsonShape(node: Record<string, unknown>, resolve: Resolver): Shape {
  if (typeof node.$ref === 'string') {
    const m = /^#\/components\/schemas\/(.+)$/.exec(node.$ref);
    if (!m) throw new Error(`the walker only understands #/components/schemas refs, got ${node.$ref}`);
    return jsonShape(resolve(m[1]), resolve);
  }
  const t = node.type;
  if (t === 'array') return { kind: 'array', items: jsonShape(node.items as Record<string, unknown>, resolve) };
  if (t === 'string' && Array.isArray(node.enum)) return { kind: 'enum', values: node.enum.map(String) };
  if (t === 'object' || node.properties) {
    const properties: Record<string, Shape> = {};
    for (const [key, value] of Object.entries((node.properties ?? {}) as Record<string, Record<string, unknown>>)) properties[key] = jsonShape(value, resolve);
    return { kind: 'object', properties, required: [...((node.required as string[]) ?? [])] };
  }
  return { kind: 'scalar' };
}

function expectShapesMatch(z: Shape, j: Shape, where: string): void {
  if (z.kind !== 'scalar') expect(`${where}: ${j.kind}`).toBe(`${where}: ${z.kind}`);
  if (z.kind === 'object' && j.kind === 'object') {
    expect(`${where}: ${JSON.stringify(Object.keys(j.properties).sort())} (json) vs ${JSON.stringify(Object.keys(z.properties).sort())} (zod): keys`).toBe(
      `${where}: ${JSON.stringify(Object.keys(z.properties).sort())} (json) vs ${JSON.stringify(Object.keys(z.properties).sort())} (zod): keys`,
    );
    expect(Object.keys(z.properties).sort()).toEqual(Object.keys(j.properties).sort());
    expect(`${where}: ${JSON.stringify([...j.required].sort())} (json) vs ${JSON.stringify([...z.required].sort())} (zod): required`).toBe(
      `${where}: ${JSON.stringify([...z.required].sort())} (json) vs ${JSON.stringify([...z.required].sort())} (zod): required`,
    );
    expect([...z.required].sort()).toEqual([...j.required].sort());
    for (const key of Object.keys(z.properties)) expectShapesMatch(z.properties[key], j.properties[key], `${where}.${key}`);
  }
  if (z.kind === 'array' && j.kind === 'array') expectShapesMatch(z.items, j.items, `${where}[]`);
  if (z.kind === 'enum' && j.kind === 'enum') expect(z.values).toEqual(j.values);
}

describe('the event schemas', () => {
  it('keeps the zod schemas and the JSON Schemas in sync', () => {
    for (const topic of Object.keys(eventSchemas) as Array<keyof typeof eventSchemas>) {
      const zod = zodShape(eventSchemas[topic]);
      const json = jsonShape(eventJsonSchemas[topic], componentsResolver);
      expectShapesMatch(zod, json, topic);
    }
  });

  it('describes the Actor in the OpenAPI document identically to the zod schema', () => {
    const zod = zodShape(actorSchema);
    const json = jsonShape(openApiDocument.components.schemas.Actor as Record<string, unknown>, componentsResolver);
    expectShapesMatch(zod, json, 'Actor');
  });

  it('accepts a real trip event payload', () => {
    const payload = {
      type: 'trip.in_progress',
      tripId: 'trip_abc123',
      status: 'IN_PROGRESS',
      actor: { role: 'driver', userId: 'user_abc' },
      at: new Date().toISOString(),
      data: { pin: '1234' },
      seq: 5,
    };
    expect(() => tripEventSchema.parse(payload)).not.toThrow();
    expect(() =>
      tripEventSchema.parse({ ...payload, type: 'trip.nonsense' as never }),
    ).toThrow();
  });

  it('accepts a real location payload, with a null trip between rides', () => {
    expect(() => tripLocationSchema.parse({ driverId: 'user_abc', lat: -1.29, lng: 36.82, at: new Date().toISOString(), tripId: null })).not.toThrow();
    expect(() => tripLocationSchema.parse({ driverId: 'user_abc', lat: -91, lng: 36.82, at: new Date().toISOString(), tripId: null })).toThrow();
  });

  it('accepts a real dispatch decision payload', () => {
    const payload = {
      tripId: 'trip_abc123',
      considered: 12,
      eligible: 3,
      excluded: [{ driverId: 'user_x', reason: 'OFFLINE' }],
      offered: [{ driverId: 'user_y', reasons: ['closest', 'waited_longest'] }],
    };
    expect(() => dispatchDecisionSchema.parse(payload)).not.toThrow();
    expect(() =>
      dispatchDecisionSchema.parse({ ...payload, offered: [{ driverId: 'user_y', reasons: ['nope' as never] }] }),
    ).toThrow();
  });
});
