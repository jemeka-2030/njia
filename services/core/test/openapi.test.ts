import { closeApp, createTestApp, freshSchema } from './app.js';
import { bearer, createDriver, getQuote, signup } from './helpers.js';
import { eventSchemas, openApiDocument, routeTable } from '@njia/contracts';
import { listRoutes } from '../src/health/status-page.js';
import { DiscoveryService } from '@nestjs/core';
import { Reflector } from '@nestjs/core';

type App = Awaited<ReturnType<typeof createTestApp>>;

/** The controllers spell parameters `:tripId`; OpenAPI spells them `{tripId}`. */
const toOpenApiPath = (path: string) => path.replace(/:(\w+)/g, '{$1}');

describe('the contract the code serves is the contract in packages/contracts', () => {
  let t: App;

  beforeAll(async () => {
    await freshSchema();
    t = await createTestApp();
  });
  afterAll(() => closeApp(t));

  it('lists exactly the routes the controllers register, with the access they enforce', () => {
    const served = listRoutes(t.app.get(DiscoveryService), t.app.get(Reflector)).map((r) => ({ method: r.method, path: toOpenApiPath(r.path), access: r.access }));
    expect(served).toEqual(routeTable(openApiDocument));
  });

  it('serves that document at /v1/openapi.json', async () => {
    const res = await t.http().get('/v1/openapi.json').expect(200);
    expect(res.body.openapi).toBe('3.1.0');
    expect(res.body).toEqual(JSON.parse(JSON.stringify(openApiDocument)));
    const served = listRoutes(t.app.get(DiscoveryService), t.app.get(Reflector)).map((r) => ({ method: r.method, path: toOpenApiPath(r.path), access: r.access }));
    const documented = routeTable(res.body as typeof openApiDocument);
    expect(served).toEqual(documented);
  });

  it('publishes only what the events actually look like', async () => {
    // Drive the real flows, then validate every published outbox payload
    // against the schemas from packages/contracts.
    const driver = await createDriver(t);
    await t.drivers.ingestLocations(driver.userId, [{ lat: -1.2921, lng: 36.8219, at: new Date().toISOString() }]);
    const pax = await signup(t, 'passenger');
    const quote = await getQuote(t, pax);
    const tripId = (await t.http().post('/v1/trips').set(bearer(pax)).send({ quoteId: quote.id, paymentMethod: 'cash' }).expect(201)).body.trip.id as string;
    await t.dispatch.tick();

    const outbox = await t.db.query<{ topic: string; payload: unknown }>('select topic, payload from outbox where topic in ($1, $2, $3)', ['trip.event', 'trip.location', 'dispatch.decision']);
    expect(new Set(outbox.rows.map((r) => r.topic))).toEqual(new Set(['trip.event', 'trip.location', 'dispatch.decision']));
    for (const row of outbox.rows) {
      const parsed = eventSchemas[row.topic as keyof typeof eventSchemas].safeParse(row.payload);
      if (!parsed.success) throw new Error(`${row.topic} payload does not match the contract: ${JSON.stringify(parsed.error.issues)}`);
    }
    void tripId;
  });
});
