import { TripClass } from '../pricing/fare-rules.js';

export type DocumentType = 'national_id' | 'driving_licence' | 'psv_badge' | 'vehicle_registration' | 'insurance' | 'inspection';

/** Documents every driver must hold, verified and unexpired, to receive an offer. */
export const REQUIRED_DOCUMENTS: readonly DocumentType[] = ['national_id', 'driving_licence', 'psv_badge', 'vehicle_registration', 'insurance', 'inspection'];

export interface DriverDocument {
  type: DocumentType;
  /** ISO date-time; null means no expiry. */
  expiresAt: string | null;
  status: 'verified' | 'pending' | 'rejected' | 'expired';
}

export type AccountStatus = 'pending' | 'verified' | 'suspended' | 'deactivated' | 'rejected';

/** A read model of a driver at the moment of dispatch. */
export interface DriverSnapshot {
  id: string;
  accountStatus: AccountStatus;
  online: boolean;
  activeTripId: string | null;
  vehicleClasses: TripClass[];
  documents: DriverDocument[];
  restLockedUntil: string | null;
  /** Epoch ms of the last accepted GPS point; null if never seen. */
  lastLocationAt: number | null;
}

export interface EligibilityContext {
  /** Epoch ms. */
  now: number;
  tripClass: TripClass;
  /** A location older than this is stale and must not be used. */
  staleAfterMs: number;
}

export type IneligibilityReason =
  | 'SUSPENDED'
  | 'OFFLINE'
  | 'ON_TRIP'
  | 'UNVERIFIED'
  | 'DOCUMENT_MISSING'
  | 'DOCUMENT_EXPIRED'
  | 'REST_LOCKED'
  | 'CLASS_INELIGIBLE'
  | 'STALE_LOCATION';

export type Eligibility = { ok: true } | { ok: false; reason: IneligibilityReason; detail?: string };

/**
 * Which classes a vehicle can cover beyond those it is registered for.
 * A six-seater (jamaa) or a premium car (bora) may serve a standard (tatu)
 * request at the standard fare; never the reverse. Drivers may decline.
 */
export const CLASS_COVERS: Readonly<Record<TripClass, readonly TripClass[]>> = { tatu: [], jamaa: ['tatu'], bora: ['tatu'] };

export function canServeClass(vehicleClasses: readonly TripClass[], requested: TripClass): boolean {
  return vehicleClasses.some((served) => served === requested || CLASS_COVERS[served].includes(requested));
}

/**
 * An unverified, un-insured, rest-locked or stale driver never receives an offer.
 * Checks run from most to least severe so the reason is the honest one.
 */
export function checkEligibility(d: DriverSnapshot, ctx: EligibilityContext): Eligibility {
  if (d.accountStatus === 'suspended' || d.accountStatus === 'deactivated' || d.accountStatus === 'rejected') return { ok: false, reason: 'SUSPENDED' };
  if (!d.online) return { ok: false, reason: 'OFFLINE' };
  if (d.activeTripId !== null) return { ok: false, reason: 'ON_TRIP' };
  if (d.accountStatus !== 'verified') return { ok: false, reason: 'UNVERIFIED' };
  for (const required of REQUIRED_DOCUMENTS) {
    const doc = d.documents.find((x) => x.type === required);
    if (!doc || doc.status !== 'verified') return { ok: false, reason: 'DOCUMENT_MISSING', detail: required };
    if (doc.expiresAt !== null && Date.parse(doc.expiresAt) <= ctx.now) return { ok: false, reason: 'DOCUMENT_EXPIRED', detail: required };
  }
  if (d.restLockedUntil !== null && Date.parse(d.restLockedUntil) > ctx.now) return { ok: false, reason: 'REST_LOCKED', detail: d.restLockedUntil };
  if (!canServeClass(d.vehicleClasses, ctx.tripClass)) return { ok: false, reason: 'CLASS_INELIGIBLE' };
  if (d.lastLocationAt === null || ctx.now - d.lastLocationAt > ctx.staleAfterMs) return { ok: false, reason: 'STALE_LOCATION' };
  return { ok: true };
}

/** Splits candidates and records why each was excluded (for dispatch audits). */
export function partitionEligible(drivers: DriverSnapshot[], ctx: EligibilityContext): { eligible: DriverSnapshot[]; excluded: Array<{ driverId: string; reason: IneligibilityReason; detail?: string }> } {
  const eligible: DriverSnapshot[] = [];
  const excluded: Array<{ driverId: string; reason: IneligibilityReason; detail?: string }> = [];
  for (const d of drivers) {
    const e = checkEligibility(d, ctx);
    if (e.ok) eligible.push(d);
    else excluded.push({ driverId: d.id, reason: e.reason, detail: e.detail });
  }
  return { eligible, excluded };
}
