import { Inject, Injectable } from '@nestjs/common';
import { FareRule, Place, Quote, createQuote, validateFareRule } from '@njia/domain';
import { z } from 'zod';
import { AuditService } from '../common/audit.js';
import { ConfigService } from '../config/env.js';
import { distanceMeters } from '../common/geo.js';
import { AuthUser } from '../common/auth.decorators.js';
import { badRequest, conflict } from '../common/errors.js';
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

/** The Fare Studio changes prices without an app release; the quote path
 * reads the active rule through a short cache so a pricing pass costs one
 * query per half-minute, and a scheduled version shows up in quotes within
 * the TTL — the acceptance bound is 60 s. */
const RULE_CACHE_TTL_MS = 30_000;

@Injectable()
export class PricingService {
  private ruleCache: { rule: FareRule; at: number } | null = null;

  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly map: MapProvider,
    private readonly audit: AuditService,
    private readonly config: ConfigService,
  ) {}

  async activeRule(): Promise<FareRule> {
    const hit = this.ruleCache;
    if (hit && Date.now() - hit.at < RULE_CACHE_TTL_MS) {
      return hit.rule;
    }
    const rule = await activeFareRule(this.db.query);
    this.ruleCache = { rule, at: Date.now() };
    return rule;
  }

  /** The Fare Studio (and the tests) drop the cache to activate immediately in-process. */
  dropRuleCache(): void {
    this.ruleCache = null;
  }

  /** Every version on the timeline, newest first, with its derived status. */
  async fareRuleVersions(): Promise<Array<Record<string, unknown>>> {
    const rows = (
      await this.db.query<{ id: string; version: number; effective_from: Date; effective_to: Date | null }>(
        'select id, version, effective_from, effective_to from fare_rules order by effective_from desc, version desc limit 100',
      )
    ).rows;
    const now = Date.now();
    return rows.map((r) => {
      const from = new Date(r.effective_from).getTime();
      const to = r.effective_to ? new Date(r.effective_to).getTime() : null;
      return {
        id: r.id,
        version: r.version,
        effectiveFrom: new Date(from).toISOString(),
        effectiveTo: to === null ? null : new Date(to).toISOString(),
        status: now < from ? 'scheduled' : to !== null && now >= to ? 'ended' : 'active',
      };
    });
  }

  /**
   * The Fare Studio's one mutation: append a new version and trim the window
   * of the rule it replaces. History before the new effectiveFrom is never
   * touched; quotes made before the change keep their recorded version.
   */
  async scheduleRule(actor: AuthUser, body: Record<string, unknown>): Promise<Record<string, unknown>> {
    const fromMs = Date.parse(body.effectiveFrom as string);
    if (Number.isNaN(fromMs)) throw badRequest('VALIDATION', 'effectiveFrom must be an ISO timestamp.');
    if (fromMs < Date.now() - 60_000) throw badRequest('VALIDATION', 'effectiveFrom cannot be in the past.');
    return this.db.tx(async (q) => {
      const current = (await q<{ id: string; version: number; effective_from: Date; effective_to: Date | null; rule: FareRule }>(
        'select id, version, effective_from, effective_to, rule from fare_rules order by effective_from desc, version desc limit 1 for update',
      )).rows[0];
      if (!current) throw conflict('NO_RULE', 'There is no rule to schedule a version against. Seed the reference data first.');
      const currentFrom = new Date(current.effective_from).getTime();
      if (currentFrom >= fromMs) {
        throw conflict('SCHEDULE_CONFLICT', 'A version is already scheduled at or after that moment. Roll it back first, or schedule after it.');
      }
      const draft: FareRule = {
        ...(body as unknown as Omit<FareRule, 'id' | 'version' | 'effectiveTo'>),
        id: current.id,
        version: current.version + 1,
        effectiveFrom: body.effectiveFrom as string,
      };
      delete (draft as Partial<FareRule>).effectiveTo;
      validateFareRule(draft);
      await q('insert into fare_rules (id, version, effective_from, rule) values ($1, $2, $3, $4::jsonb)', [
        draft.id,
        draft.version,
        new Date(fromMs),
        JSON.stringify(draft),
      ]);
      // The replaced rule ends exactly where the new one begins.
      await q('update fare_rules set effective_to = $3 where id = $1 and version = $2', [current.id, current.version, new Date(fromMs)]);
      await this.audit.write(q, {
        actor,
        action: 'fare_rules.schedule',
        subjectType: 'fare_rule',
        subjectId: `${draft.id}#${draft.version}`,
        detail: { replacesVersion: current.version, effectiveFrom: body.effectiveFrom },
      });
      this.ruleCache = null;
      return { id: draft.id, version: draft.version, effectiveFrom: body.effectiveFrom, status: fromMs > Date.now() ? 'scheduled' : 'active' };
    });
  }

  /**
   * Rollback: the previous version's prices come back, as a NEW version —
   * the timeline is append-only, history is never edited.
   */
  async rollbackRule(actor: AuthUser, body: { effectiveFrom?: string }): Promise<Record<string, unknown>> {
    const fromMs = body.effectiveFrom ? Date.parse(body.effectiveFrom) : Date.now();
    if (Number.isNaN(fromMs)) throw badRequest('VALIDATION', 'effectiveFrom must be an ISO timestamp.');
    const from = body.effectiveFrom ?? new Date(fromMs).toISOString();
    return this.db.tx(async (q) => {
      const rows = (
        await q<{ id: string; version: number; effective_from: Date; effective_to: Date | null; rule: FareRule }>(
          'select id, version, effective_from, effective_to, rule from fare_rules order by effective_from desc, version desc limit 2',
        )
      ).rows;
      if (rows.length < 2 || !rows[0].rule) throw conflict('NOTHING_TO_ROLL_BACK', 'There is no earlier version to return to.');
      const [active, previous] = rows;
      const prev = previous.rule;
      const draft: FareRule = { ...prev, id: active.id, version: active.version + 1, effectiveFrom: from };
      delete (draft as Partial<FareRule>).effectiveTo;
      validateFareRule(draft);
      await q('insert into fare_rules (id, version, effective_from, rule) values ($1, $2, $3, $4::jsonb)', [
        draft.id,
        draft.version,
        new Date(fromMs),
        JSON.stringify(draft),
      ]);
      await q('update fare_rules set effective_to = $3 where id = $1 and version = $2', [active.id, active.version, new Date(fromMs)]);
      await this.audit.write(q, {
        actor,
        action: 'fare_rules.rollback',
        subjectType: 'fare_rule',
        subjectId: `${draft.id}#${draft.version}`,
        detail: { rollsBackFrom: active.version, toPreviousVersion: previous.version, effectiveFrom: from },
      });
      this.ruleCache = null;
      return { id: draft.id, version: draft.version, effectiveFrom: from, restoredFromVersion: previous.version, status: 'active' };
    });
  }

  /** The stage picker: every seeded Stage with its zone, for the destination sheet. */
  async stages(): Promise<Array<{ id: string; name: string; lat: number; lng: number; zoneName: string | null; accessible: boolean; litAtNight: boolean }>> {
    const res = await this.db.query<{ id: string; name: string; lat: number; lng: number; zone_name: string | null; accessible: boolean; lit_at_night: boolean }>(
      'select s.id, s.name, s.lat, s.lng, z.name as zone_name, s.accessible, s.lit_at_night from stages s left join zones z on z.id = s.zone_id order by z.display_order nulls last, s.name',
    );
    return res.rows.map((r) => ({ id: r.id, name: r.name, lat: r.lat, lng: r.lng, zoneName: r.zone_name, accessible: r.accessible, litAtNight: r.lit_at_night }));
  }

  /**
   * The pilot's geofence: when SERVICE_AREA_MODE=zones, both ends of the ride
   * must sit inside a seeded zone. Outside is not an error to apologise for —
   * it is an honest "not yet in your area" with the waitlist behind it.
   */
  private async assertInsideServiceArea(body: QuoteRequestBody): Promise<void> {
    if (this.config.get('SERVICE_AREA_MODE') !== 'zones') {
      return;
    }
    const zones = (await this.db.query<{ lat: number; lng: number; radius_m: number }>('select lat, lng, radius_m from zones')).rows;
    const inside = (p: { lat: number; lng: number }) =>
      zones.some((z) => distanceMeters(z.lat, z.lng, p.lat, p.lng) <= z.radius_m);
    if (!inside(body.origin) || !inside(body.destination)) {
      throw conflict(
        'SERVICE_AREA',
        'Njia is not running in your area yet. Join the waitlist and we will text you when we launch there.',
        { waitlist: true },
      );
    }
  }

  /** Produces the itemised "receipt before the ride" and stores it for the booking gate. */
  async quote(passenger: AuthUser, body: QuoteRequestBody): Promise<Quote> {
    await this.assertInsideServiceArea(body);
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
