import { z } from 'zod';

/**
 * Schemas for the outbox topics the core publishes. Every payload that goes
 * through the outbox is validated by the core's tests against these schemas —
 * the zod shapes are what the code is tested against, and the JSON Schemas
 * below (embedded in the OpenAPI document) are proven to describe the same
 * shape by this package's own tests.
 */

export const actorSchema = z.object({
  role: z.enum(['passenger', 'driver', 'system', 'admin']),
  userId: z.string(),
});

export const tripEventSchema = z.object({
  type: z.enum([
    'trip.requested',
    'trip.searching',
    'trip.offered',
    'trip.offer_closed',
    'trip.driver_assigned',
    'trip.no_driver',
    'trip.retried',
    'trip.driver_en_route',
    'trip.driver_arrived',
    'trip.in_progress',
    'trip.completed',
    'trip.reassigned',
    'trip.cancelled',
    'trip.pin_failed',
    'trip.payment_updated',
  ]),
  tripId: z.string(),
  status: z.enum([
    'REQUESTED',
    'SEARCHING',
    'OFFERED',
    'NO_DRIVER',
    'DRIVER_ASSIGNED',
    'DRIVER_EN_ROUTE',
    'DRIVER_ARRIVED',
    'IN_PROGRESS',
    'COMPLETED',
    'CANCELLED_BY_PASSENGER',
    'CANCELLED_BY_DRIVER',
  ]),
  actor: actorSchema,
  at: z.string(),
  data: z.record(z.string(), z.unknown()),
  /** Position of this event in the trip's event stream, starting at 1. */
  seq: z.number().int().min(1),
});

export const tripLocationSchema = z.object({
  driverId: z.string(),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  at: z.string(),
  /** The driver's active trip, or null between trips. */
  tripId: z.string().nullable(),
});

export const dispatchDecisionSchema = z.object({
  tripId: z.string(),
  /** Drivers the SQL pre-filter considered. */
  considered: z.number().int().min(0),
  /** Drivers that survived eligibility and ranking. */
  eligible: z.number().int().min(0),
  /** Drivers dropped at the eligibility stage, and why. */
  excluded: z.array(z.object({ driverId: z.string(), reason: z.string() })),
  offered: z.array(z.object({ driverId: z.string(), reasons: z.array(z.enum(['closest', 'waited_longest', 'high_acceptance', 'quality_tags'])) })),
});

/**
 * Safety incidents. The actor is whoever acted: a passenger opens an SOS,
 * staff (support/safety/admin) acknowledge and resolve — so the role is a
 * plain string here, wider than the domain's in-trip Actor.
 */
export const incidentEventSchema = z.object({
  type: z.enum(['incident.opened', 'incident.acknowledged', 'incident.resolved']),
  incidentId: z.string(),
  tripId: z.string(),
  status: z.enum(['open', 'acknowledged', 'resolved']),
  actor: z.object({ role: z.string(), userId: z.string() }),
  at: z.string(),
  data: z.record(z.string(), z.unknown()),
});

export const eventSchemas = {
  'trip.event': tripEventSchema,
  'trip.location': tripLocationSchema,
  'dispatch.decision': dispatchDecisionSchema,
  'incident.event': incidentEventSchema,
} as const;

export type EventTopic = keyof typeof eventSchemas;

/**
 * JSON Schema 2020-12 mirrors, embedded into the OpenAPI document so clients
 * can see the event shapes. `openapi.test.ts` proves they match the zod
 * schemas above, so they cannot drift.
 */
export const eventJsonSchemas: Record<EventTopic, Record<string, unknown>> = {
  'trip.event': {
    type: 'object',
    required: ['type', 'tripId', 'status', 'actor', 'at', 'data', 'seq'],
    properties: {
      type: { type: 'string', enum: ['trip.requested', 'trip.searching', 'trip.offered', 'trip.offer_closed', 'trip.driver_assigned', 'trip.no_driver', 'trip.retried', 'trip.driver_en_route', 'trip.driver_arrived', 'trip.in_progress', 'trip.completed', 'trip.reassigned', 'trip.cancelled', 'trip.pin_failed', 'trip.payment_updated'] },
      tripId: { type: 'string' },
      status: { type: 'string', enum: ['REQUESTED', 'SEARCHING', 'OFFERED', 'NO_DRIVER', 'DRIVER_ASSIGNED', 'DRIVER_EN_ROUTE', 'DRIVER_ARRIVED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED_BY_PASSENGER', 'CANCELLED_BY_DRIVER'] },
      actor: { $ref: '#/components/schemas/Actor' },
      at: { type: 'string' },
      data: { type: 'object', additionalProperties: true },
      seq: { type: 'integer', minimum: 1 },
    },
    additionalProperties: false,
  },
  'trip.location': {
    type: 'object',
    required: ['driverId', 'lat', 'lng', 'at', 'tripId'],
    properties: {
      driverId: { type: 'string' },
      lat: { type: 'number', minimum: -90, maximum: 90 },
      lng: { type: 'number', minimum: -180, maximum: 180 },
      at: { type: 'string' },
      tripId: { type: ['string', 'null'] },
    },
    additionalProperties: false,
  },
  'dispatch.decision': {
    type: 'object',
    required: ['tripId', 'considered', 'eligible', 'excluded', 'offered'],
    properties: {
      tripId: { type: 'string' },
      considered: { type: 'integer', minimum: 0 },
      eligible: { type: 'integer', minimum: 0 },
      excluded: { type: 'array', items: { type: 'object', required: ['driverId', 'reason'], properties: { driverId: { type: 'string' }, reason: { type: 'string' } }, additionalProperties: false } },
      offered: { type: 'array', items: { type: 'object', required: ['driverId', 'reasons'], properties: { driverId: { type: 'string' }, reasons: { type: 'array', items: { type: 'string', enum: ['closest', 'waited_longest', 'high_acceptance', 'quality_tags'] } } }, additionalProperties: false } },
    },
    additionalProperties: false,
  },
  'incident.event': {
    type: 'object',
    required: ['type', 'incidentId', 'tripId', 'status', 'actor', 'at', 'data'],
    properties: {
      type: { type: 'string', enum: ['incident.opened', 'incident.acknowledged', 'incident.resolved'] },
      incidentId: { type: 'string' },
      tripId: { type: 'string' },
      status: { type: 'string', enum: ['open', 'acknowledged', 'resolved'] },
      actor: { type: 'object', required: ['role', 'userId'], properties: { role: { type: 'string' }, userId: { type: 'string' } }, additionalProperties: false },
      at: { type: 'string' },
      data: { type: 'object', additionalProperties: true },
    },
    additionalProperties: false,
  },
};
