import { Inject, Injectable } from '@nestjs/common';
import { FareRule, Place, Quote, createQuote, validateFareRule } from '@njia/domain';
import { z } from 'zod';
import { AuthUser } from '../common/auth.decorators.js';
import { badRequest } from '../common/errors.js';
import { DB } from '../db/db.js';
import type { Db } from '../db/db.js';

import { isId, newId } from '../common/ids.js';
import { MapProvider } from './map.provider.js';

export const QuoteRequestSchema = z.object({
  origin: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), name: z.string().max(120).optional(), stageId: z.string().max(60).optional() }),
  destination: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), name: z.string().max(120).optional(), stageId: z.string().max(60).optional() }),
  stops: z.array(z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), name: z.string().max(120).optional() })).default([]),
  tripClass: z.enum(['tatu', 'jamaa', 'bora']).default('tatu'),
});
export type QuoteRequestBody = z.infer<typeof QuoteRequestSchema>;

/** Finds the fare rule in force now; raises when none is configured. */
export async function activeFareRule(q: Db['query'], at = new Date()): Promise<FareRule> {
  const res = await q<{ id: string; version: number; effective_from: Date; effective_to: Date | null; rule: FareRule }>(
    'select id, version, effective_from, effective_to, rule from fare_rules where effective_from <= $1 and (effective_to is null or effective_to > $1) order by effective_from desc, version desc limit 1',
    [at],
  );
  const row = res.rows[0];
  if (!row) throw badRequest('NO_FARE_RULE', 'Fares are not configured yet. Try again shortly.');
  return validateFareRule({ ...row.rule, id: row.id, version: row.version });
}

@Injectable()
export class PricingService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly map: MapProvider,
  ) {}

  async activeRule(): Promise<FareRule> {
    return activeFareRule(this.db.query);
  }

  /** The stage picker: every seeded Stage with its zone, for the destination sheet. */
  async stages(): Promise<Array<{ id: string; name: string; lat: number; lng: number; zoneName: string | null; accessible: boolean; litAtNight: boolean }>> {
    const res = await this.db.query<{ id: string; name: string; lat: number; lng: number; zone_name: string | null; accessible: boolean; lit_at_night: boolean }>(
      'select s.id, s.name, s.lat, s.lng, z.name as zone_name, s.accessible, s.lit_at_night from stages s left join zones z on z.id = s.zone_id order by z.display_order nulls last, s.name',
    );
    return res.rows.map((r) => ({ id: r.id, name: r.name, lat: r.lat, lng: r.lng, zoneName: r.zone_name, accessible: r.accessible, litAtNight: r.lit_at_night }));
  }

  /** Produces the itemised "receipt before the ride" and stores it for the booking gate. */
  async quote(passenger: AuthUser, body: QuoteRequestBody): Promise<Quote> {
    const rule = await this.activeRule();
    const estimate = await this.map.estimateRoute(body.origin, body.destination);
    const quote = createQuote({
      id: newId('quote'),
      rule,
      tripClass: body.tripClass,
      origin: body.origin as Place,
      destination: body.destination as Place,
      stops: body.stops as Place[],
      estimate,
      startedAt: new Date().toISOString(),
      issuedAt: new Date(),
    });
    await this.db.query(
      `insert into quotes (id, passenger_id, rule_id, rule_version, currency, trip_class, origin, destination, stops, estimate, breakdown, total_minor, issued_at, expires_at, fingerprint)
       values ($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9::jsonb,$10::jsonb,$11::jsonb,$12,$13,$14,$15)`,
      [quote.id, passenger.userId, quote.ruleId, quote.ruleVersion, quote.currency, quote.tripClass, JSON.stringify(quote.origin), JSON.stringify(quote.destination), JSON.stringify(quote.stops), JSON.stringify(quote.estimate), JSON.stringify(quote.breakdown), quote.totalMinor, quote.issuedAt, quote.expiresAt, quote.fingerprint],
    );
    return quote;
  }

  async getQuote(id: string): Promise<Quote | null> {
    if (!isId('quote', id)) return null;
    const res = await this.db.query<{ id: string; passenger_id: string; rule_id: string; rule_version: number; currency: string; trip_class: Quote['tripClass']; origin: Place; destination: Place; stops: Place[]; estimate: Quote['estimate']; breakdown: Quote['breakdown']; total_minor: number; issued_at: Date; expires_at: Date; fingerprint: string }>(
      'select * from quotes where id = $1',
      [id],
    );
    const r = res.rows[0];
    if (!r) return null;
    return {
      id: r.id,
      ruleId: r.rule_id,
      ruleVersion: r.rule_version,
      currency: r.currency as Quote['currency'],
      tripClass: r.trip_class,
      origin: r.origin,
      destination: r.destination,
      stops: r.stops,
      estimate: r.estimate,
      breakdown: r.breakdown,
      totalMinor: r.total_minor,
      issuedAt: new Date(r.issued_at).toISOString(),
      expiresAt: new Date(r.expires_at).toISOString(),
      fingerprint: r.fingerprint,
    };
  }
}
