import { sampleRule } from '@njia/domain';
import type { Db } from '../db/db.js';
import { newId } from '../common/ids.js';

/**
 * Reference data for development, tests and the staging seed.
 *
 * Zones and Stages carry ILLUSTRATIVE coordinates from memory, not surveyed
 * ones. They must be replaced by the Nairobi mapping test (Phase 0) before
 * any pilot. Fares are illustrative too — the Fare Studio owns real fares.
 */
const ZONES: Array<[id: string, name: string, lat: number, lng: number, radius: number]> = [
  ['zone_westlands', 'Westlands', -1.267, 36.803, 1500],
  ['zone_kilimani', 'Kilimani', -1.292, 36.788, 1500],
  ['zone_upperhill', 'Upper Hill', -1.299, 36.817, 1200],
  ['zone_cbd', 'Nairobi CBD', -1.286, 36.82, 1500],
  ['zone_karen', 'Karen', -1.319, 36.813, 4000],
  ['zone_industrial', 'Industrial Area', -1.309, 36.842, 2500],
  ['zone_jkia', 'JKIA', -1.319, 36.928, 4000],
  ['zone_gigiri', 'Gigiri', -1.238, 36.79, 2000],
  ['zone_lavington', 'Lavington', -1.28, 36.77, 1500],
  ['zone_muthaiga', 'Muthaiga', -1.257, 36.833, 1500],
];

const STAGES: Array<[id: string, name: string, lat: number, lng: number, zone: string, accessible: boolean, lit: boolean]> = [
  ['stage_sarit', 'Sarit Centre, main entrance', -1.2667, 36.806, 'zone_westlands', true, true],
  ['stage_westgate', 'Westgate, taxi bay', -1.2655, 36.7955, 'zone_westlands', true, true],
  ['stage_kenyatta_ave', 'Kenyatta Avenue stage', -1.2835, 36.8215, 'zone_cbd', false, true],
  ['stage_yaya', 'Yaya Centre, taxi rank', -1.2935, 36.7895, 'zone_kilimani', true, true],
  ['stage_jkia_t2', 'JKIA Terminal 2, pickup', -1.3225, 36.9265, 'zone_jkia', true, true],
  ['stage_karen_hub', 'Karen Hub, main gate', -1.3205, 36.7365, 'zone_karen', true, false],
];

/** Idempotent: safe to run repeatedly. */
export async function seedReferenceData(db: Db): Promise<{ fareRules: number; zones: number; stages: number }> {
  let fareRules = 0;
  try {
    await db.query(
      'insert into fare_rules (id, version, effective_from, rule) values ($1, $2, $3, $4::jsonb) on conflict do nothing',
      [sampleRule.id, sampleRule.version, sampleRule.effectiveFrom, JSON.stringify(sampleRule)],
    );
    fareRules = 1;
  } catch {
    fareRules = 0;
  }
  const zones = await db.query(
    `insert into zones (id, name, lat, lng, radius_m) values ${ZONES.map((_, i) => `($${i * 5 + 1}, $${i * 5 + 2}, $${i * 5 + 3}, $${i * 5 + 4}, $${i * 5 + 5})`).join(', ')}
     on conflict (id) do update set name = excluded.name, lat = excluded.lat, lng = excluded.lng, radius_m = excluded.radius_m`,
    ZONES.flat(),
  );
  const stages = await db.query(
    `insert into stages (id, name, lat, lng, zone_id, accessible, lit_at_night) values ${STAGES.map((_, i) => `($${i * 7 + 1}, $${i * 7 + 2}, $${i * 7 + 3}, $${i * 7 + 4}, $${i * 7 + 5}, $${i * 7 + 6}, $${i * 7 + 7})`).join(', ')}
     on conflict (id) do update set name = excluded.name, lat = excluded.lat, lng = excluded.lng, zone_id = excluded.zone_id`,
    STAGES.flat(),
  );
  return { fareRules, zones: zones.rowCount ?? 0, stages: stages.rowCount ?? 0 };
}

/**
 * A demo staff account for the console, so an operator can sign in with the
 * development OTP code. Never created in production: staff accounts there are
 * provisioned deliberately, never by a seed.
 */
export async function seedDemoStaff(db: Db): Promise<{ adminPhone: string | null }> {
  if (process.env.NODE_ENV === 'production') return { adminPhone: null };
  const phone = process.env.STAFF_DEMO_PHONE ?? '+254700000001';
  await db.query("insert into users (id, phone, role) values ($1, $2, 'admin') on conflict (phone) do update set role = 'admin'", [newId('user'), phone]);
  return { adminPhone: phone };
}
