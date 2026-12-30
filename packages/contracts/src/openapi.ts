/**
 * The Njia core API contract — OpenAPI 3.1.
 *
 * Served live at `GET /v1/openapi.json`. The core's tests compare this
 * document's route table against the routes the controllers actually register
 * (with the same introspection the status page uses), so the contract and the
 * code cannot drift apart.
 *
 * Conventions the code follows (kept honest by tests, not just by convention):
 *  - Every error leaves the same envelope: `{ error: { code, message, details? } }`.
 *  - Money is integer minor units of KES; coordinates are WGS84 decimals.
 *  - `x-njia-access` mirrors what the guards enforce: `public`, `token`
 *    (any signed-in user) or the roles allowed, joined by " · ".
 */

export interface OperationSpec {
  summary: string;
  'x-njia-access': string;
  security?: Array<{ bearerAuth: string[] }>;
  parameters?: unknown[];
  requestBody?: unknown;
  responses: Record<string, unknown>;
}

function pathParam(name: string, description: string) {
  return { name, in: 'path', required: true, schema: { type: 'string' }, description };
}
const okJson = (description: string, schema: unknown) => ({
  description,
  content: { 'application/json': { schema } },
});

const errorResponse = {
  description: 'Error envelope',
  content: {
    'application/json': {
      schema: { $ref: '#/components/schemas/Error' },
    },
  },
};

const noContent = (description: string) => ({ description });

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });

/** Path parameters as the zod pipes enforce them. */
const tripIdParam = {
  name: 'tripId',
  in: 'path',
  required: true,
  schema: { type: 'string', pattern: '^trip_[a-z0-9]{6,24}$' },
};
const offerIdParam = {
  name: 'offerId',
  in: 'path',
  required: true,
  schema: { type: 'string', pattern: '^trip_[a-z0-9]{6,24}\\.r[a-z0-9]{1,8}o\\d{1,3}$' },
};
const providerParam = {
  name: 'provider',
  in: 'path',
  required: true,
  schema: { type: 'string', enum: ['mock'] },
};
const driverIdParam = {
  name: 'driverId',
  in: 'path',
  required: true,
  schema: { type: 'string', pattern: '^user_[a-z0-9]{6,24}$' },
};

const jsonBody = (schema: unknown, description = 'Request body') => ({
  required: true,
  content: { 'application/json': { schema } },
});

export const openApiDocument = {
  openapi: '3.1.0',
  info: {
    title: 'Njia platform core',
    version: '0.1.0',
    summary: 'Nairobi-first ride-hailing: quotes, trips, dispatch, payments and the ledger.',
    description:
      'The platform core behind the Njia passenger and driver apps. ' +
      'Authentication is a phone OTP sign-in; every route requires a bearer access token unless marked public. ' +
      'All money amounts are integer minor units (cents) of KES. ' +
      'Provider webhooks carry an HMAC-SHA256 signature over the raw body in the `x-njia-signature` header.',
  },
  servers: [{ url: '/', description: 'This service' }],
  paths: {
    '/v1/auth/otp/request': {
      post: {
        summary: 'Request a sign-in code by SMS',
        'x-njia-access': 'public',
        requestBody: jsonBody(ref('OtpRequest')),
        responses: {
          202: okJson('The code was sent.', ref('OtpRequested')),
          400: errorResponse,
          429: errorResponse,
        },
      },
    },
    '/v1/auth/otp/verify': {
      post: {
        summary: 'Verify the code and receive tokens',
        'x-njia-access': 'public',
        requestBody: jsonBody(ref('OtpVerify')),
        responses: {
          200: okJson('Signed in.', ref('TokenPairResponse')),
          400: errorResponse,
          401: errorResponse,
          429: errorResponse,
        },
      },
    },
    '/v1/auth/refresh': {
      post: {
        summary: 'Rotate a refresh token',
        description: 'Presenting an already-rotated token revokes the whole session family.',
        'x-njia-access': 'public',
        requestBody: jsonBody(ref('RefreshRequest')),
        responses: {
          200: okJson('A fresh pair.', ref('TokenPairResponse')),
          401: errorResponse,
          429: errorResponse,
        },
      },
    },
    '/v1/auth/logout': {
      post: {
        summary: 'Revoke a refresh token',
        'x-njia-access': 'public',
        requestBody: jsonBody(ref('RefreshRequest')),
        responses: { 204: noContent('The session is revoked.'), 401: errorResponse },
      },
    },
    '/v1/quotes': {
      post: {
        summary: 'Price a ride before booking',
        description: 'The itemised "receipt before the ride". The quote is fingerprinted and expires. During a geofenced pilot (SERVICE_AREA_MODE=zones) both ends must sit inside a zone — outside is a 409 SERVICE_AREA with the waitlist behind it.',
        'x-njia-access': 'passenger',
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(ref('QuoteRequest')),
        responses: {
          200: okJson('The quote.', ref('Quote')),
          400: errorResponse,
          401: errorResponse,
          409: errorResponse,
          429: errorResponse,
        },
      },
    },
    '/v1/fare-rules/active': {
      get: {
        summary: 'The fare rule in force now',
        'x-njia-access': 'token',
        security: [{ bearerAuth: [] }],
        responses: {
          200: okJson('The active rule.', ref('FareRule')),
          400: errorResponse,
          401: errorResponse,
        },
      },
    },
    '/v1/trips': {
      get: {
        summary: "The passenger's past trips — the receipt drawer",
        description: 'Newest first, one page at a time, keyed by `before` (an ISO timestamp).',
        'x-njia-access': 'passenger',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 } },
          { name: 'before', in: 'query', schema: { type: 'string', format: 'date-time' } },
        ],
        responses: {
          200: okJson('One page of history.', {
            type: 'object',
            required: ['trips', 'nextBefore'],
            properties: { trips: { type: 'array', items: ref('TripSummary') }, nextBefore: { type: ['string', 'null'], format: 'date-time' } },
          }),
          400: errorResponse,
          401: errorResponse,
          403: errorResponse,
          429: errorResponse,
        },
      },
      post: {
        summary: 'Book a trip from a quote',
        description: 'Returns the trip and the 4-digit pickup PIN the passenger shows the driver.',
        'x-njia-access': 'passenger',
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(ref('BookTrip')),
        responses: {
          201: okJson('The trip, with its pickup PIN.', ref('BookedTrip')),
          400: errorResponse,
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
          409: errorResponse,
          429: errorResponse,
        },
      },
    },
    '/v1/trips/{tripId}/rating': {
      post: {
        summary: 'Rate the trip — once per side, on a completed trip',
        description: "The rater's role picks the direction: a passenger rates the driver, a driver rates the passenger. The passenger's verdict feeds the driver's dispatch quality score.",
        'x-njia-access': 'token',
        security: [{ bearerAuth: [] }],
        parameters: [tripIdParam],
        requestBody: jsonBody(ref('RatingInput')),
        responses: {
          201: okJson('The stored rating.', ref('RatingPair')),
          400: errorResponse,
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
          409: errorResponse,
          429: errorResponse,
        },
      },
      get: {
        summary: "Both sides' verdicts on one trip",
        'x-njia-access': 'token',
        security: [{ bearerAuth: [] }],
        parameters: [tripIdParam],
        responses: {
          200: okJson('The pair, nulls until rated.', ref('RatingPair')),
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
        },
      },
    },
    '/v1/places': {
      get: {
        summary: "The passenger's saved places",
        'x-njia-access': 'passenger',
        security: [{ bearerAuth: [] }],
        responses: {
          200: okJson('Every saved place, newest first.', { type: 'array', items: ref('SavedPlace') }),
          401: errorResponse,
          403: errorResponse,
          429: errorResponse,
        },
      },
      post: {
        summary: 'Save a place',
        description: 'A named pin — "Home", "Work", "Mum\'s". At most 10 per passenger.',
        'x-njia-access': 'passenger',
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(ref('SavePlaceInput')),
        responses: {
          201: okJson('The saved place.', ref('SavedPlace')),
          400: errorResponse,
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
          409: errorResponse,
          429: errorResponse,
        },
      },
    },
    '/v1/places/{placeId}': {
      delete: {
        summary: 'Remove a saved place',
        'x-njia-access': 'passenger',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'placeId', in: 'path', required: true, schema: { type: 'string', pattern: '^place_[a-z0-9]{6,24}$' } }],
        responses: {
          204: { description: 'Removed.' },
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
          429: errorResponse,
        },
      },
    },
    '/v1/trips/active': {
      get: {
        summary: "The caller's live trip, if any",
        description: 'The app resume point after a restart. NO_DRIVER counts as live: the passenger still has a decision to make. The PIN is included for the passenger.',
        'x-njia-access': 'token',
        security: [{ bearerAuth: [] }],
        responses: {
          200: okJson('The live trip or null.', { type: 'object', required: ['trip'], properties: { trip: { oneOf: [ref('Trip'), { type: 'null' }] }, pin: { type: 'string', pattern: '^\\d{4}$' } } }),
          401: errorResponse,
          429: errorResponse,
        },
      },
    },
    '/v1/stages': {
      get: {
        summary: 'The seeded Stages with their zones — the destination picker data',
        'x-njia-access': 'token',
        security: [{ bearerAuth: [] }],
        responses: {
          200: okJson('Every stage, ordered by zone then name.', {
            type: 'array',
            items: {
              type: 'object',
              required: ['id', 'name', 'lat', 'lng', 'accessible', 'litAtNight'],
              properties: {
                id: { type: 'string' },
                name: { type: 'string' },
                lat: { type: 'number' },
                lng: { type: 'number' },
                zoneName: { type: ['string', 'null'] },
                accessible: { type: 'boolean' },
                litAtNight: { type: 'boolean' },
              },
            },
          }),
          401: errorResponse,
          429: errorResponse,
        },
      },
    },
    '/v1/trips/{tripId}': {
      get: {
        summary: 'One trip (participants and staff)',
        description: 'The PIN is included only for the passenger of a live trip.',
        'x-njia-access': 'token',
        security: [{ bearerAuth: [] }],
        parameters: [tripIdParam],
        responses: {
          200: okJson('The trip.', ref('BookedTrip')),
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
        },
      },
    },
    '/v1/trips/{tripId}/events': {
      get: {
        summary: 'The trip event stream, optionally after a sequence number',
        'x-njia-access': 'token',
        security: [{ bearerAuth: [] }],
        parameters: [tripIdParam, { name: 'after', in: 'query', schema: { type: 'integer', minimum: 0, default: 0 } }],
        responses: {
          200: okJson('Numbered, replayable events.', { type: 'object', required: ['events', 'lastSeq'], properties: { events: { type: 'array', items: ref('TripEvent') }, lastSeq: { type: 'integer' } } }),
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
        },
      },
    },
    '/v1/trips/{tripId}/cancel': {
      post: {
        summary: 'The passenger cancels',
        'x-njia-access': 'passenger',
        security: [{ bearerAuth: [] }],
        parameters: [tripIdParam],
        requestBody: jsonBody(ref('Reason')),
        responses: {
          200: okJson('The cancelled trip.', { type: 'object', required: ['trip'], properties: { trip: ref('Trip') } }),
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
          409: errorResponse,
        },
      },
    },
    '/v1/trips/{tripId}/retry': {
      post: {
        summary: 'The passenger restarts the driver search',
        'x-njia-access': 'passenger',
        security: [{ bearerAuth: [] }],
        parameters: [tripIdParam],
        responses: {
          200: okJson('The trip, searching again.', { type: 'object', required: ['trip'], properties: { trip: ref('Trip') } }),
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
          409: errorResponse,
        },
      },
    },
    '/v1/trips/{tripId}/pickup': {
      post: {
        summary: 'The assigned driver sets off to the pickup',
        'x-njia-access': 'driver',
        security: [{ bearerAuth: [] }],
        parameters: [tripIdParam],
        responses: {
          200: okJson('The trip.', { type: 'object', required: ['trip'], properties: { trip: ref('Trip') } }),
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
          409: errorResponse,
        },
      },
    },
    '/v1/trips/{tripId}/arrive': {
      post: {
        summary: 'The driver has arrived at the pickup',
        'x-njia-access': 'driver',
        security: [{ bearerAuth: [] }],
        parameters: [tripIdParam],
        responses: {
          200: okJson('The trip.', { type: 'object', required: ['trip'], properties: { trip: ref('Trip') } }),
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
          409: errorResponse,
        },
      },
    },
    '/v1/trips/{tripId}/start': {
      post: {
        summary: 'Start the meter with the passenger PIN',
        'x-njia-access': 'driver',
        security: [{ bearerAuth: [] }],
        parameters: [tripIdParam],
        requestBody: jsonBody(ref('Pin')),
        responses: {
          200: okJson('The trip in progress.', { type: 'object', required: ['trip'], properties: { trip: ref('Trip') } }),
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
          409: errorResponse,
          422: errorResponse,
          423: errorResponse,
        },
      },
    },
    '/v1/trips/{tripId}/complete': {
      post: {
        summary: 'End the trip with the real route',
        description: 'Recomputes the fare from distance and time, explains any change from the quote, settles the driver and posts the ledger.',
        'x-njia-access': 'driver',
        security: [{ bearerAuth: [] }],
        parameters: [tripIdParam],
        requestBody: jsonBody(ref('CompleteTrip')),
        responses: {
          200: okJson('The completed trip and the fare change explanation.', ref('CompletedTrip')),
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
          409: errorResponse,
        },
      },
    },
    '/v1/trips/{tripId}/driver-cancel': {
      post: {
        summary: 'The driver cancels; the trip may re-queue',
        'x-njia-access': 'driver',
        security: [{ bearerAuth: [] }],
        parameters: [tripIdParam],
        requestBody: jsonBody(ref('Reason')),
        responses: {
          200: okJson('The trip.', { type: 'object', required: ['trip'], properties: { trip: ref('Trip') } }),
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
          409: errorResponse,
        },
      },
    },
    '/v1/driver/offer': {
      get: {
        summary: "The driver's open offer, if any",
        description: '`{ offer: null }` when nothing is open — never an empty body.',
        'x-njia-access': 'driver',
        security: [{ bearerAuth: [] }],
        responses: {
          200: okJson('The open offer.', ref('DriverOfferEnvelope')),
          401: errorResponse,
          403: errorResponse,
        },
      },
    },
    '/v1/offers/{offerId}/accept': {
      post: {
        summary: 'The atomic claim: one driver, one trip',
        'x-njia-access': 'driver',
        security: [{ bearerAuth: [] }],
        parameters: [offerIdParam],
        responses: {
          200: okJson('The accepted trip.', { type: 'object', required: ['trip'], properties: { trip: ref('Trip') } }),
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
          409: errorResponse,
        },
      },
    },
    '/v1/offers/{offerId}/decline': {
      post: {
        summary: 'Decline and move to the next driver',
        'x-njia-access': 'driver',
        security: [{ bearerAuth: [] }],
        parameters: [offerIdParam],
        responses: {
          200: okJson('Whether another offer follows immediately.', { type: 'object', required: ['next'], properties: { next: { type: 'boolean' } } }),
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
          409: errorResponse,
        },
      },
    },
    '/v1/driver/me': {
      get: {
        summary: "The driver's summary: status, wallet, rest",
        'x-njia-access': 'driver',
        security: [{ bearerAuth: [] }],
        responses: {
          200: okJson('The driver summary.', ref('DriverSummary')),
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
        },
      },
    },
    '/v1/driver/availability': {
      post: {
        summary: 'Go online or offline',
        description: 'Going online requires a verified account, valid documents and no rest lock.',
        'x-njia-access': 'driver',
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(ref('Availability')),
        responses: {
          200: okJson('The new availability.', ref('AvailabilityResponse')),
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
          409: errorResponse,
        },
      },
    },
    '/v1/driver/locations': {
      post: {
        summary: 'Ingest a batch of GPS points',
        description: 'Newest-wins; impossible jumps and stale points are rejected and reported.',
        'x-njia-access': 'driver',
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(ref('LocationsBatch')),
        responses: {
          202: okJson('What was accepted.', ref('LocationsResult')),
          400: errorResponse,
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
        },
      },
    },
    '/v1/driver/earnings': {
      get: {
        summary: "The week's take-home: per-day nets and the trips behind them",
        description: 'Net comes from the settlement each completed trip already carries. `days` caps at 31.',
        'x-njia-access': 'driver',
        security: [{ bearerAuth: [] }],
        parameters: [
          {
            name: 'days',
            in: 'query',
            description: 'How many Nairobi days back, 1–31. Default 7.',
            schema: { type: 'integer', minimum: 1, maximum: 31, default: 7 },
          },
        ],
        responses: {
          200: okJson("The driver's earnings.", ref('DriverEarnings')),
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
        },
      },
    },
    '/v1/driver/documents': {
      get: {
        summary: 'The documents shelf: every document, its state and expiry badge',
        'x-njia-access': 'driver',
        security: [{ bearerAuth: [] }],
        responses: {
          200: okJson('The shelf and the missing required types.', ref('DriverDocuments')),
          401: errorResponse,
          403: errorResponse,
        },
      },
      post: {
        summary: 'Attach or replace a document',
        description: 'Only metadata (a storage key) is stored; re-submitting restarts verification.',
        'x-njia-access': 'driver',
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(ref('DriverDocument')),
        responses: {
          201: okJson('Pending verification.', { type: 'object', required: ['status'], properties: { status: { type: 'string', enum: ['pending'] } } }),
          400: errorResponse,
          401: errorResponse,
          403: errorResponse,
        },
      },
    },
    '/v1/admin/fare-rules': {
      get: {
        summary: 'The fare-rule timeline: every version with its status',
        'x-njia-access': 'admin',
        security: [{ bearerAuth: [] }],
        responses: {
          200: okJson('Every version, newest first.', {
            type: 'array',
            items: { $ref: '#/components/schemas/FareRuleVersion' },
          }),
          401: errorResponse,
          403: errorResponse,
        },
      },
      post: {
        summary: 'The Fare Studio schedules a new version of the fare rule',
        description: 'Appends a version and trims the window of the one it replaces; quotes pick it up within the rule cache TTL (60 s bound). History before the new effectiveFrom is never touched.',
        'x-njia-access': 'admin',
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(ref('ScheduleFareRule')),
        responses: {
          201: okJson('The new version.', ref('FareRuleVersion')),
          400: errorResponse,
          401: errorResponse,
          403: errorResponse,
          409: errorResponse,
        },
      },
    },
    '/v1/admin/fare-rules/rollback': {
      post: {
        summary: 'Bring back the previous version as a new version',
        description: 'The timeline is append-only: a rollback schedules the replaced prices again, it does not edit history.',
        'x-njia-access': 'admin',
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody({
          type: 'object',
          properties: { effectiveFrom: { type: 'string', format: 'date-time' } },
        }),
        responses: {
          200: okJson('The restored version.', ref('FareRuleVersion')),
          401: errorResponse,
          403: errorResponse,
          409: errorResponse,
        },
      },
    },
    '/v1/driver/payouts': {
      post: {
        summary: "The driver asks for what they are owed",
        description: "Creates a `requested` payout in the money desk's queue — one open request per driver. No money moves until staff approve, and then a verified provider callback.",
        'x-njia-access': 'driver',
        security: [{ bearerAuth: [] }],
        responses: {
          201: okJson('The requested payout.', ref('PayoutResult')),
          401: errorResponse,
          403: errorResponse,
          409: errorResponse,
        },
      },
    },
    '/v1/admin/payouts/{payoutId}/approve': {
      post: {
        summary: 'Staff approval: the step that starts the B2C transfer',
        description: 'The amount is re-checked against the driver’s current position at approval time.',
        'x-njia-access': 'admin · finance',
        security: [{ bearerAuth: [] }],
        parameters: [pathParam('payoutId', 'The payout id.')],
        responses: {
          200: okJson('The payout, now pending with the provider.', ref('PayoutResult')),
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
          409: errorResponse,
        },
      },
    },
    '/v1/admin/drivers/{driverId}/verify': {
      post: {
        summary: 'Verify every pending document and activate a driver',
        'x-njia-access': 'admin',
        security: [{ bearerAuth: [] }],
        parameters: [driverIdParam],
        responses: {
          200: okJson('The driver is verified.', { type: 'object', required: ['status', 'verified'], properties: { status: { type: 'string' }, verified: { type: 'integer' } } }),
          400: errorResponse,
          401: errorResponse,
          403: errorResponse,
          409: errorResponse,
        },
      },
    },
    '/v1/trips/{tripId}/sos': {
      post: {
        summary: 'The passenger raises an SOS',
        description: 'Freezes a snapshot of the live trip — who is in the car, the vehicle, the last known location — into a safety incident. Repeated taps join the open alert.',
        'x-njia-access': 'passenger',
        security: [{ bearerAuth: [] }],
        parameters: [tripIdParam],
        responses: {
          201: okJson('The incident.', ref('Incident')),
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
          409: errorResponse,
        },
      },
    },
    '/v1/trips/{tripId}/driver-safety': {
      post: {
        summary: 'The driver’s discreet “I feel unsafe” alert',
        description: 'Freezes the same trip snapshot into the incident queue with no visible change on the driver’s screen. Repeated triggers join the open alert.',
        'x-njia-access': 'driver',
        security: [{ bearerAuth: [] }],
        parameters: [pathParam('tripId', 'The driver’s live trip.')],
        responses: {
          201: okJson('The incident.', ref('Incident')),
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
          409: errorResponse,
        },
      },
    },
    '/v1/incidents/{incidentId}/ntsa-report': {
      get: {
        summary: 'The NTSA 24-hour accident report for an incident',
        description: 'The frozen snapshot, the full event timeline and the response clock in one exportable document. Exporting is audited; the 24-hour deadline is stated, not implied.',
        'x-njia-access': 'support · safety · admin',
        security: [{ bearerAuth: [] }],
        parameters: [pathParam('incidentId', 'The incident.')],
        responses: {
          200: okJson('The report.', ref('NtsaReport')),
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
        },
      },
    },
    '/v1/incidents': {
      get: {
        summary: 'The Incident room queue',
        description: 'Live incidents first, the oldest and most-breached alert on top, with the SLA clock.',
        'x-njia-access': 'support · safety · admin',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'status', in: 'query', schema: { type: 'string', enum: ['open', 'acknowledged', 'resolved'] } }],
        responses: {
          200: okJson('The queue.', ref('IncidentQueue')),
          401: errorResponse,
          403: errorResponse,
        },
      },
    },
    '/v1/incidents/{incidentId}/acknowledge': {
      post: {
        summary: 'An operator picks the alert up',
        description: 'Stops the first-response SLA clock. The action is audited.',
        'x-njia-access': 'support · safety · admin',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'incidentId', in: 'path', required: true, schema: { type: 'string', pattern: '^inc_[a-z0-9]{6,24}$' } }],
        responses: {
          200: okJson('The acknowledged incident.', ref('Incident')),
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
          409: errorResponse,
        },
      },
    },
    '/v1/incidents/{incidentId}/resolve': {
      post: {
        summary: 'Close the alert with an honest code',
        description: 'Resolution codes keep the safety record usable. The action is audited.',
        'x-njia-access': 'support · safety · admin',
        security: [{ bearerAuth: [] }],
        parameters: [{ name: 'incidentId', in: 'path', required: true, schema: { type: 'string', pattern: '^inc_[a-z0-9]{6,24}$' } }],
        requestBody: jsonBody(ref('IncidentResolve')),
        responses: {
          200: okJson('The resolved incident.', ref('Incident')),
          400: errorResponse,
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
          409: errorResponse,
        },
      },
    },
    '/v1/admin/trips': {
      get: {
        summary: 'The Live wall: trips still in flight',
        'x-njia-access': 'support · safety · admin · finance',
        security: [{ bearerAuth: [] }],
        responses: {
          200: okJson('Live trips.', ref('LiveWall')),
          401: errorResponse,
          403: errorResponse,
        },
      },
    },
    '/v1/admin/drivers': {
      get: {
        summary: 'The driver desk',
        'x-njia-access': 'support · admin',
        security: [{ bearerAuth: [] }],
        responses: {
          200: okJson('Drivers, pending verification on top.', ref('DriverDesk')),
          401: errorResponse,
          403: errorResponse,
        },
      },
    },
    '/v1/admin/audit': {
      get: {
        summary: 'The audit log viewer',
        description: 'Every privileged action, newest first. Page backwards with `before` (the last id of the page you have).',
        'x-njia-access': 'admin',
        security: [{ bearerAuth: [] }],
        parameters: [
          { name: 'limit', in: 'query', schema: { type: 'integer', minimum: 1, maximum: 200, default: 50 } },
          { name: 'before', in: 'query', schema: { type: 'integer', minimum: 1 } },
        ],
        responses: {
          200: okJson('Audit entries.', ref('AuditPage')),
          401: errorResponse,
          403: errorResponse,
        },
      },
    },
    '/v1/admin/ledger': {
      get: {
        summary: 'The ledger, as the money desk sees it',
        'x-njia-access': 'admin · finance',
        security: [{ bearerAuth: [] }],
        responses: {
          200: okJson('Accounts and the trial balance.', ref('LedgerView')),
          401: errorResponse,
          403: errorResponse,
        },
      },
    },
    '/v1/trips/{tripId}/pay': {
      post: {
        summary: 'Start an M-Pesa collection for a completed trip',
        'x-njia-access': 'passenger',
        security: [{ bearerAuth: [] }],
        parameters: [tripIdParam],
        responses: {
          201: okJson('The pending intent.', ref('PaymentIntentResponse')),
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
          409: errorResponse,
        },
      },
    },
    '/v1/webhooks/payments/{provider}': {
      post: {
        summary: 'Signed provider callback',
        description:
          'The raw body must be signed with HMAC-SHA256 in `x-njia-signature`. ' +
          'A `kind` of `payout` settles a driver payout instead of a collection. ' +
          'Duplicates are acknowledged and change nothing twice.',
        'x-njia-access': 'public',
        parameters: [providerParam],
        requestBody: jsonBody(ref('Webhook')),
        responses: {
          200: okJson('Acknowledged.', ref('WebhookResult')),
          400: errorResponse,
          401: errorResponse,
          404: errorResponse,
        },
      },
    },
    '/v1/admin/refunds': {
      post: {
        summary: 'Refund a paid M-Pesa trip',
        description: 'Admin- or finance-initiated, with a reason. Takes back the driver net and the platform fee, credits what the passenger is owed, and marks the trip refunded. Audited.',
        'x-njia-access': 'admin · finance',
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(ref('RefundRequest')),
        responses: {
          200: okJson('The refund.', ref('RefundResult')),
          400: errorResponse,
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
          409: errorResponse,
        },
      },
    },
    '/v1/admin/payouts': {
      get: {
        summary: 'The payout queue, pending first',
        'x-njia-access': 'admin · finance',
        security: [{ bearerAuth: [] }],
        responses: {
          200: okJson('Payouts, pending first.', ref('PayoutQueue')),
          401: errorResponse,
          403: errorResponse,
        },
      },
      post: {
        summary: 'Start a driver payout',
        description: 'Pays out what the platform owes the driver, net of cash they hold. The money only leaves on the provider callback. Audited.',
        'x-njia-access': 'admin · finance',
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(ref('PayoutRequest')),
        responses: {
          201: okJson('The pending payout.', ref('PayoutResult')),
          400: errorResponse,
          401: errorResponse,
          403: errorResponse,
          404: errorResponse,
          409: errorResponse,
        },
      },
    },
    '/': {
      get: {
        summary: 'Human status page',
        description: 'What this service is, and — outside production — the route table. HTML.',
        'x-njia-access': 'public',
        responses: { 200: { description: 'HTML page', content: { 'text/html': { schema: { type: 'string' } } } } },
      },
    },
    '/healthz': {
      get: {
        summary: 'Liveness',
        'x-njia-access': 'public',
        responses: { 200: okJson('Alive.', { type: 'object', required: ['status'], properties: { status: { type: 'string' } } }) },
      },
    },
    '/readyz': {
      get: {
        summary: 'Readiness (database, migrations)',
        'x-njia-access': 'public',
        responses: {
          200: okJson('Ready, or the reason it is not.', { type: 'object', properties: { status: { type: 'string' }, migrationsApplied: { type: 'integer' }, uptimeSeconds: { type: 'integer' }, reason: { type: 'string' } } }),
        },
      },
    },
    '/v1/openapi.json': {
      get: {
        summary: 'This document',
        'x-njia-access': 'public',
        responses: { 200: okJson('The OpenAPI 3.1 document for this build.', { type: 'object' }) },
      },
    },
  },
  components: {
    securitySchemes: {
      bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT', description: 'Access token from POST /v1/auth/otp/verify or /v1/auth/refresh.' },
    },
    schemas: {
      Error: {
        type: 'object',
        required: ['error', 'status'],
        properties: {
          error: {
            type: 'object',
            required: ['code', 'message'],
            properties: {
              code: { type: 'string', description: 'Machine-readable, stable across releases.' },
              message: { type: 'string', description: 'English human copy (Kiswahili arrives with localisation).' },
              details: {},
            },
          },
          status: { type: 'integer' },
        },
      },
      Actor: {
        type: 'object',
        required: ['role', 'userId'],
        properties: { role: { type: 'string', enum: ['passenger', 'driver', 'system', 'admin'] }, userId: { type: 'string' } },
      },
      Place: {
        type: 'object',
        required: ['lat', 'lng'],
        properties: {
          lat: { type: 'number', minimum: -90, maximum: 90 },
          lng: { type: 'number', minimum: -180, maximum: 180 },
          name: { type: 'string' },
          stageId: { type: 'string', description: 'Set when this point is a verified Njia Stage.' },
        },
      },
      RouteEstimate: {
        type: 'object',
        required: ['distanceMeters', 'durationSeconds', 'provider'],
        properties: { distanceMeters: { type: 'number' }, durationSeconds: { type: 'number' }, provider: { type: 'string' } },
      },
      FareLine: {
        type: 'object',
        required: ['code', 'label', 'amountMinor'],
        properties: {
          code: { type: 'string', enum: ['BASE', 'DISTANCE', 'TIME', 'NIGHT', 'WAITING', 'DISCOUNT', 'MINIMUM_FARE', 'BOOKING_LEVY'] },
          label: { type: 'string' },
          amountMinor: { type: 'integer', description: 'Positive for charges, negative for discounts.' },
        },
      },
      FareBreakdown: {
        type: 'object',
        required: ['currency', 'tripClass', 'ruleVersion', 'lines', 'rideMinor', 'levyMinor', 'totalMinor'],
        properties: {
          currency: { type: 'string', enum: ['KES'] },
          tripClass: { type: 'string', enum: ['tatu', 'jamaa', 'bora'] },
          ruleVersion: { type: 'integer' },
          lines: { type: 'array', items: ref('FareLine') },
          rideMinor: { type: 'integer' },
          levyMinor: { type: 'integer' },
          totalMinor: { type: 'integer' },
        },
      },
      Settlement: {
        type: 'object',
        required: ['currency', 'grossMinor', 'platformFeeMinor', 'driverNetMinor', 'termsVersion'],
        properties: {
          currency: { type: 'string', enum: ['KES'] },
          grossMinor: { type: 'integer' },
          platformFeeMinor: { type: 'integer' },
          driverNetMinor: { type: 'integer' },
          termsVersion: { type: 'integer' },
        },
      },
      FareRule: {
        type: 'object',
        required: ['id', 'version', 'currency', 'effectiveFrom', 'baseFareMinor', 'perKmMinor', 'perMinuteMinor', 'minimumFareMinor', 'bookingLevyMinor', 'classes', 'quoteTtlSeconds', 'maxStops'],
        properties: {
          id: { type: 'string' },
          version: { type: 'integer' },
          currency: { type: 'string', enum: ['KES'] },
          effectiveFrom: { type: 'string' },
          effectiveTo: { type: 'string' },
          baseFareMinor: { type: 'integer' },
          perKmMinor: { type: 'integer' },
          perMinuteMinor: { type: 'integer' },
          minimumFareMinor: { type: 'integer' },
          bookingLevyMinor: { type: 'integer' },
          classes: {
            type: 'object',
            required: ['tatu', 'jamaa', 'bora'],
            properties: {
              tatu: ref('ClassRule'),
              jamaa: ref('ClassRule'),
              bora: ref('ClassRule'),
            },
          },
          night: { type: 'object', required: ['startHour', 'endHour', 'percentBps'], properties: { startHour: { type: 'integer' }, endHour: { type: 'integer' }, percentBps: { type: 'integer' } } },
          waiting: { type: 'object', required: ['freeMinutes', 'perMinuteMinor'], properties: { freeMinutes: { type: 'integer' }, perMinuteMinor: { type: 'integer' } } },
          discountBps: { type: 'integer' },
          quoteTtlSeconds: { type: 'integer' },
          maxStops: { type: 'integer' },
        },
      },
      ClassRule: {
        type: 'object',
        required: ['multiplierBps', 'seats', 'label'],
        properties: { multiplierBps: { type: 'integer' }, seats: { type: 'integer' }, label: { type: 'string' } },
      },
      Quote: {
        type: 'object',
        required: ['id', 'ruleId', 'ruleVersion', 'currency', 'tripClass', 'origin', 'destination', 'stops', 'estimate', 'breakdown', 'totalMinor', 'issuedAt', 'expiresAt', 'fingerprint'],
        properties: {
          id: { type: 'string' },
          ruleId: { type: 'string' },
          ruleVersion: { type: 'integer' },
          currency: { type: 'string', enum: ['KES'] },
          tripClass: { type: 'string', enum: ['tatu', 'jamaa', 'bora'] },
          origin: ref('Place'),
          destination: ref('Place'),
          stops: { type: 'array', items: ref('Place') },
          estimate: ref('RouteEstimate'),
          breakdown: ref('FareBreakdown'),
          totalMinor: { type: 'integer' },
          issuedAt: { type: 'string' },
          expiresAt: { type: 'string' },
          fingerprint: { type: 'string', description: 'SHA-256 of the canonical quote; checked again at booking.' },
        },
      },
      Trip: {
        type: 'object',
        required: ['id', 'passengerId', 'driverId', 'offeredDriverId', 'offerId', 'status', 'tripClass', 'pickup', 'destination', 'stops', 'quoteId', 'quotedMinor', 'paymentMethod', 'paymentState', 'pinAttempts', 'reassignments', 'createdAt', 'updatedAt'],
        properties: {
          id: { type: 'string' },
          passengerId: { type: 'string' },
          driverId: { type: ['string', 'null'] },
          offeredDriverId: { type: ['string', 'null'] },
          offerId: { type: ['string', 'null'] },
          status: { type: 'string', enum: ['REQUESTED', 'SEARCHING', 'OFFERED', 'NO_DRIVER', 'DRIVER_ASSIGNED', 'DRIVER_EN_ROUTE', 'DRIVER_ARRIVED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED_BY_PASSENGER', 'CANCELLED_BY_DRIVER'] },
          tripClass: { type: 'string', enum: ['tatu', 'jamaa', 'bora'] },
          pickup: ref('Place'),
          destination: ref('Place'),
          stops: { type: 'array', items: ref('Place') },
          quoteId: { type: 'string' },
          quotedMinor: { type: 'integer' },
          paymentMethod: { type: 'string', enum: ['cash', 'mpesa'] },
          paymentState: { type: 'string', enum: ['unpaid', 'pending', 'paid', 'failed', 'refunded'] },
          pinHash: { type: ['string', 'null'] },
          pinAttempts: { type: 'integer' },
          cancelReason: { type: ['string', 'null'] },
          reassignments: { type: 'integer' },
          finalBreakdown: { oneOf: [ref('FareBreakdown'), { type: 'null' }] },
          settlement: { oneOf: [ref('Settlement'), { type: 'null' }] },
          createdAt: { type: 'string' },
          updatedAt: { type: 'string' },
          startedAt: { type: ['string', 'null'] },
          completedAt: { type: ['string', 'null'] },
        },
      },
      TripEvent: {
        type: 'object',
        required: ['type', 'tripId', 'status', 'actor', 'at', 'data', 'seq'],
        properties: {
          type: { type: 'string' },
          tripId: { type: 'string' },
          status: { type: 'string' },
          actor: ref('Actor'),
          at: { type: 'string' },
          data: { type: 'object' },
          seq: { type: 'integer', minimum: 1 },
        },
      },
      FareChange: {
        type: 'object',
        description: 'Why the final fare differs from the quote, when it does.',
        properties: {
          quoteMinor: { type: 'integer' },
          finalMinor: { type: 'integer' },
          deltaMinor: { type: 'integer' },
          withinTolerance: { type: 'boolean' },
          lines: { type: 'array', items: { type: 'object' } },
        },
      },
      BookedTrip: {
        type: 'object',
        required: ['trip'],
        properties: { trip: ref('Trip'), pin: { type: 'string', description: 'The 4-digit pickup PIN, for the passenger.' } },
      },
      CompletedTrip: {
        type: 'object',
        required: ['trip', 'fareChange'],
        properties: { trip: ref('Trip'), fareChange: { oneOf: [ref('FareChange'), { type: 'null' }] } },
      },
      DriverOffer: {
        type: 'object',
        required: ['offerId', 'tripId', 'tripClass', 'expiresAt', 'secondsLeft', 'pickup', 'destinationZone', 'paymentMethod', 'grossMinor', 'driverNetMinor', 'platformFeeMinor', 'reasons'],
        properties: {
          offerId: { type: 'string' },
          tripId: { type: 'string' },
          tripClass: { type: 'string' },
          expiresAt: { type: 'string' },
          secondsLeft: { type: 'integer' },
          pickup: ref('Place'),
          pickupDistanceMeters: { type: ['integer', 'null'] },
          pickupEtaSeconds: { type: ['integer', 'null'] },
          destinationZone: { type: 'string' },
          paymentMethod: { type: 'string' },
          grossMinor: { type: 'integer' },
          driverNetMinor: { type: 'integer' },
          platformFeeMinor: { type: 'integer' },
          reasons: { type: 'array', items: { type: 'string', enum: ['closest', 'waited_longest', 'high_acceptance', 'quality_tags'] } },
        },
      },
      DriverOfferEnvelope: {
        type: 'object',
        required: ['offer'],
        properties: { offer: { oneOf: [ref('DriverOffer'), { type: 'null' }] } },
      },
      Wallet: {
        type: 'object',
        required: ['payableMinor', 'cashHeldMinor', 'payoutDueMinor'],
        properties: {
          payableMinor: { type: 'integer', description: 'What the platform owes the driver.' },
          cashHeldMinor: { type: 'integer', description: 'Cash from trips the driver holds for the platform.' },
          payoutDueMinor: { type: 'integer', description: 'Payable minus cash held; negative means the driver owes the platform.' },
        },
      },
      FareRuleVersion: {
        type: 'object',
        required: ['id', 'version', 'effectiveFrom', 'effectiveTo', 'status'],
        properties: {
          id: { type: 'string' },
          version: { type: 'integer' },
          effectiveFrom: { type: 'string', format: 'date-time' },
          effectiveTo: { type: 'string', format: 'date-time', nullable: true },
          status: { type: 'string', enum: ['scheduled', 'active', 'ended'] },
        },
      },
      ScheduleFareRule: {
        type: 'object',
        description: 'Every field of a rule except id, version and the window — the server owns those.',
        required: ['effectiveFrom', 'currency', 'baseFareMinor', 'perKmMinor', 'perMinuteMinor', 'minimumFareMinor', 'bookingLevyMinor', 'classes', 'quoteTtlSeconds', 'maxStops'],
        properties: {
          effectiveFrom: { type: 'string', format: 'date-time' },
          currency: { type: 'string', enum: ['KES'] },
          baseFareMinor: { type: 'integer' },
          perKmMinor: { type: 'integer' },
          perMinuteMinor: { type: 'integer' },
          minimumFareMinor: { type: 'integer' },
          bookingLevyMinor: { type: 'integer' },
          classes: { type: 'object', additionalProperties: true },
          night: { type: 'object', additionalProperties: true },
          waiting: { type: 'object', additionalProperties: true },
          discountBps: { type: 'integer' },
          quoteTtlSeconds: { type: 'integer' },
          maxStops: { type: 'integer' },
        },
      },
      DriverEarnings: {
        type: 'object',
        required: ['weekNetMinor', 'days', 'trips'],
        properties: {
          weekNetMinor: { type: 'integer', description: 'Take-home over the window, minor units.' },
          days: {
            type: 'array',
            description: 'One row per Nairobi day with completed trips, newest first.',
            items: { $ref: '#/components/schemas/EarningsDay' },
          },
          trips: {
            type: 'array',
            description: 'The trips behind those days, newest first.',
            items: { $ref: '#/components/schemas/EarningsTrip' },
          },
        },
      },
      EarningsDay: {
        type: 'object',
        required: ['day', 'netMinor', 'trips'],
        properties: {
          day: { type: 'string', description: 'Nairobi date, YYYY-MM-DD.' },
          netMinor: { type: 'integer' },
          trips: { type: 'integer' },
        },
      },
      EarningsTrip: {
        type: 'object',
        required: ['tripId', 'tripClass', 'grossMinor', 'netMinor', 'completedAt'],
        properties: {
          tripId: { type: 'string' },
          tripClass: { type: 'string' },
          pickupName: { type: 'string', nullable: true },
          destinationName: { type: 'string', nullable: true },
          grossMinor: { type: 'integer', description: 'What the rider paid.' },
          netMinor: { type: 'integer', description: 'What the driver takes home.' },
          completedAt: { type: 'string', format: 'date-time' },
        },
      },
      DriverDocuments: {
        type: 'object',
        required: ['documents', 'missing'],
        properties: {
          documents: {
            type: 'array',
            items: { $ref: '#/components/schemas/DriverShelfItem' },
          },
          missing: {
            type: 'array',
            description: 'Required document types with nothing on file.',
            items: { type: 'string' },
          },
        },
      },
      DriverShelfItem: {
        type: 'object',
        required: ['type', 'status', 'expiresAt', 'verifiedAt', 'state'],
        properties: {
          type: { type: 'string' },
          status: { type: 'string', enum: ['pending', 'verified', 'rejected'] },
          expiresAt: { type: 'string', format: 'date-time', nullable: true },
          verifiedAt: { type: 'string', format: 'date-time', nullable: true },
          state: { type: 'string', enum: ['ok', 'expiring_soon', 'expired'], description: 'The expiry badge the shelf shows.' },
        },
      },
      DriverSummary: {
        type: 'object',
        required: ['status', 'online', 'activeTripId', 'vehicleClasses', 'todayNetMinor', 'wallet', 'terms', 'rest', 'canGoOnline'],
        properties: {
          status: { type: 'string' },
          online: { type: 'boolean' },
          activeTripId: { type: ['string', 'null'] },
          vehicleClasses: { type: 'array', items: { type: 'string' } },
          todayNetMinor: { type: 'integer', description: 'Net earned today, on the Nairobi clock.' },
          wallet: ref('Wallet'),
          terms: { type: 'object', properties: { platformFeeBps: { type: 'integer' }, fixedFeeMinor: { type: 'integer' } } },
          rest: { type: 'object' },
          canGoOnline: { type: 'boolean' },
        },
      },
      OtpRequest: {
        type: 'object',
        required: ['phone'],
        properties: {
          phone: { type: 'string', description: 'Kenyan mobile in any common form; normalised to E.164.' },
          role: { type: 'string', enum: ['passenger', 'driver'], default: 'passenger' },
          inviteCode: { type: 'string', description: 'The pilot\u2019s registration gate: needed the first time a passenger signs up while PILOT_INVITE_MODE=code. Existing phones ignore it; drivers are recruited offline.' },
        },
      },
      OtpVerify: {
        type: 'object',
        required: ['phone', 'code', 'deviceId'],
        properties: {
          phone: { type: 'string' },
          code: { type: 'string', pattern: '^\\d{4}$' },
          deviceId: { type: 'string' },
          platform: { type: 'string', enum: ['android', 'ios', 'web'], default: 'android' },
        },
      },
      OtpRequested: {
        type: 'object',
        required: ['expiresInSeconds', 'retryAfterSeconds', 'message'],
        properties: { expiresInSeconds: { type: 'integer' }, retryAfterSeconds: { type: 'integer' }, message: { type: 'string' } },
      },
      RefreshRequest: { type: 'object', required: ['refreshToken'], properties: { refreshToken: { type: 'string' } } },
      TokenPairResponse: {
        type: 'object',
        required: ['user', 'accessToken', 'refreshToken', 'expiresInSeconds'],
        properties: {
          user: { type: 'object', required: ['id', 'phone', 'role'], properties: { id: { type: 'string' }, phone: { type: 'string' }, role: { type: 'string' } } },
          accessToken: { type: 'string' },
          refreshToken: { type: 'string' },
          expiresInSeconds: { type: 'integer' },
        },
      },
      QuoteRequest: {
        type: 'object',
        required: ['origin', 'destination'],
        properties: {
          origin: ref('Place'),
          destination: ref('Place'),
          stops: { type: 'array', items: ref('Place') },
          tripClass: { type: 'string', enum: ['tatu', 'jamaa', 'bora'], default: 'tatu' },
        },
      },
      BookTrip: {
        type: 'object',
        required: ['quoteId', 'paymentMethod'],
        properties: { quoteId: { type: 'string' }, paymentMethod: { type: 'string', enum: ['cash', 'mpesa'] } },
      },
      Pin: { type: 'object', required: ['pin'], properties: { pin: { type: 'string', pattern: '^\\d{4}$' } } },
      Reason: { type: 'object', properties: { reason: { type: 'string', maxLength: 60 } } },
      CompleteTrip: {
        type: 'object',
        required: ['distanceMeters', 'durationSeconds'],
        properties: {
          distanceMeters: { type: 'integer', minimum: 0, maximum: 600000 },
          durationSeconds: { type: 'integer', minimum: 0, maximum: 86400 },
          waitingMinutes: { type: 'integer', minimum: 0, maximum: 180, default: 0 },
        },
      },
      TripSummary: {
        type: 'object',
        required: ['tripId', 'status', 'tripClass', 'pickupName', 'destinationName', 'quotedMinor', 'totalMinor', 'paymentMethod', 'paymentState', 'createdAt', 'completedAt', 'myRatingStars'],
        properties: {
          tripId: { type: 'string' },
          status: { type: 'string', enum: ['COMPLETED', 'CANCELLED_BY_PASSENGER', 'CANCELLED_BY_DRIVER'] },
          tripClass: { type: 'string', enum: ['tatu', 'jamaa', 'bora'] },
          pickupName: { type: ['string', 'null'] },
          destinationName: { type: ['string', 'null'] },
          quotedMinor: { type: 'integer' },
          totalMinor: { type: 'integer', description: 'The final fare, or the quote when the trip ended early.' },
          paymentMethod: { type: 'string', enum: ['cash', 'mpesa'] },
          paymentState: { type: 'string' },
          createdAt: { type: 'string', format: 'date-time' },
          completedAt: { type: ['string', 'null'], format: 'date-time' },
          myRatingStars: { type: ['integer', 'null'], minimum: 1, maximum: 5, description: 'The stars this passenger gave the driver, if they did.' },
        },
      },
      RatingInput: {
        type: 'object',
        required: ['stars'],
        properties: {
          stars: { type: 'integer', minimum: 1, maximum: 5 },
          tags: { type: 'array', maxItems: 8, items: { type: 'string', maxLength: 24 }, description: 'From the fixed vocabulary in packages/domain (DRIVER_RATING_TAGS / PASSENGER_RATING_TAGS).' },
          comment: { type: 'string', maxLength: 500 },
        },
      },
      RatingPair: {
        type: 'object',
        required: ['tripId', 'status', 'rateable', 'passengerToDriver', 'driverToPassenger'],
        properties: {
          tripId: { type: 'string' },
          status: { type: 'string' },
          rateable: { type: 'boolean' },
          passengerToDriver: { type: ['object', 'null'], properties: { stars: { type: 'integer' }, tags: { type: 'array', items: { type: 'string' } }, comment: { type: ['string', 'null'] } } },
          driverToPassenger: { type: ['object', 'null'], properties: { stars: { type: 'integer' }, tags: { type: 'array', items: { type: 'string' } }, comment: { type: ['string', 'null'] } } },
        },
      },
      SavedPlace: {
        type: 'object',
        required: ['id', 'name', 'lat', 'lng', 'stageId', 'stageName'],
        properties: {
          id: { type: 'string' },
          name: { type: 'string', maxLength: 40 },
          lat: { type: 'number' },
          lng: { type: 'number' },
          stageId: { type: ['string', 'null'] },
          stageName: { type: ['string', 'null'] },
        },
      },
      SavePlaceInput: {
        type: 'object',
        required: ['name', 'lat', 'lng'],
        properties: {
          name: { type: 'string', minLength: 1, maxLength: 40 },
          lat: { type: 'number', minimum: -90, maximum: 90 },
          lng: { type: 'number', minimum: -180, maximum: 180 },
          stageId: { type: 'string', maxLength: 60 },
        },
      },
      Availability: { type: 'object', required: ['online'], properties: { online: { type: 'boolean' } } },
      AvailabilityResponse: {
        type: 'object',
        required: ['online'],
        properties: { online: { type: 'boolean' }, restLockedUntil: { type: ['string', 'null'] } },
      },
      LocationsBatch: {
        type: 'object',
        required: ['points'],
        properties: {
          points: {
            type: 'array',
            minItems: 1,
            maxItems: 120,
            items: {
              type: 'object',
              required: ['lat', 'lng', 'at'],
              properties: {
                lat: { type: 'number', minimum: -90, maximum: 90 },
                lng: { type: 'number', minimum: -180, maximum: 180 },
                at: { type: 'string' },
                speedMps: { type: 'number', minimum: 0, maximum: 120 },
                headingDeg: { type: 'number', minimum: 0, maximum: 360, exclusiveMaximum: true },
              },
            },
          },
        },
      },
      LocationsResult: {
        type: 'object',
        required: ['accepted', 'rejected', 'forcedOffline'],
        properties: {
          accepted: { type: 'integer' },
          rejected: { type: 'array', items: { type: 'object', required: ['at', 'reason'], properties: { at: { type: 'string' }, reason: { type: 'string' } } } },
          forcedOffline: { type: 'boolean', description: 'The rest guard took the driver offline.' },
        },
      },
      DriverDocument: {
        type: 'object',
        required: ['type', 'storageKey'],
        properties: {
          type: { type: 'string', enum: ['national_id', 'driving_licence', 'psv_badge', 'vehicle_registration', 'insurance', 'inspection'] },
          expiresAt: { type: ['string', 'null'] },
          storageKey: { type: 'string' },
        },
      },
      PaymentIntentResponse: {
        type: 'object',
        required: ['intentId', 'amountMinor', 'currency', 'status', 'instructions'],
        properties: {
          intentId: { type: 'string' },
          amountMinor: { type: 'integer' },
          currency: { type: 'string' },
          status: { type: 'string', enum: ['pending'] },
          instructions: { type: 'string' },
        },
      },
      Webhook: {
        type: 'object',
        required: ['providerTransactionId', 'status'],
        properties: {
          kind: { type: 'string', enum: ['collection', 'payout'], default: 'collection' },
          providerTransactionId: { type: 'string', minLength: 6 },
          status: { type: 'string', enum: ['SUCCESS', 'FAILED'] },
          failureReason: { type: 'string', maxLength: 200 },
        },
      },
      WebhookResult: {
        type: 'object',
        required: ['received'],
        properties: { received: { type: 'boolean' }, duplicate: { type: 'boolean' }, status: { type: 'string' } },
      },
      RefundRequest: {
        type: 'object',
        required: ['tripId', 'reason'],
        properties: { tripId: { type: 'string' }, reason: { type: 'string', minLength: 3, maxLength: 200 } },
      },
      RefundResult: {
        type: 'object',
        required: ['refundId', 'tripId', 'paymentState', 'totalMinor', 'currency'],
        properties: { refundId: { type: 'string' }, tripId: { type: 'string' }, paymentState: { type: 'string', enum: ['refunded'] }, totalMinor: { type: 'integer' }, currency: { type: 'string' } },
      },
      PayoutRequest: {
        type: 'object',
        required: ['driverId'],
        properties: {
          driverId: { type: 'string' },
          amountMinor: { type: 'integer', exclusiveMinimum: 0, description: 'Defaults to everything the platform owes this driver, net of cash held.' },
        },
      },
      PayoutResult: {
        type: 'object',
        required: ['payoutId', 'driverId', 'amountMinor', 'currency', 'status'],
        properties: {
          payoutId: { type: 'string' },
          driverId: { type: 'string' },
          amountMinor: { type: 'integer' },
          currency: { type: 'string' },
          status: { type: 'string', enum: ['pending'] },
        },
      },
      IncidentSnapshot: {
        type: 'object',
        description: 'Evidence frozen at the moment of the alert — not a live view.',
        required: ['trip', 'passenger'],
        properties: {
          trip: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              status: { type: 'string' },
              tripClass: { type: 'string' },
              pickup: ref('Place'),
              destination: ref('Place'),
              paymentMethod: { type: 'string' },
              quotedMinor: { type: 'integer' },
            },
          },
          passenger: { type: 'object', properties: { id: { type: 'string' }, phone: { type: ['string', 'null'] } } },
          driver: {
            type: ['object', 'null'],
            properties: {
              id: { type: 'string' },
              phone: { type: ['string', 'null'] },
              plate: { type: ['string', 'null'] },
              vehicleModel: { type: ['string', 'null'] },
              lastLocation: { type: ['object', 'null'], properties: { lat: { type: 'number' }, lng: { type: 'number' }, at: { type: 'string' } } },
            },
          },
        },
      },
      NtsaReport: {
        type: 'object',
        required: ['reportId', 'generatedAt', 'platform', 'reportingObligation', 'incident', 'snapshot', 'timeline', 'accidentAt', 'reportingDeadline24h', 'exportedWithinDeadline'],
        properties: {
          reportId: { type: 'string' },
          generatedAt: { type: 'string', format: 'date-time' },
          platform: { type: 'string' },
          reportingObligation: { type: 'string', description: 'The legal basis, quoted.' },
          incident: { type: 'object', additionalProperties: true },
          snapshot: { type: 'object', additionalProperties: true, description: 'The trip frozen at the moment of the alert.' },
          timeline: { type: 'array', items: { type: 'object', additionalProperties: true } },
          accidentAt: { type: 'string', format: 'date-time' },
          reportingDeadline24h: { type: 'string', format: 'date-time' },
          exportedWithinDeadline: { type: 'boolean' },
          notes: { type: ['string', 'null'] },
        },
      },
      Incident: {
        type: 'object',
        required: ['incidentId', 'tripId', 'passengerId', 'driverId', 'status', 'trigger', 'snapshot', 'openedAt', 'firstResponseAt', 'acknowledgedBy', 'resolvedAt', 'resolutionCode', 'notes', 'resolvedBy', 'secondsOpen', 'slaSeconds', 'slaBreached', 'escalatedAt', 'escalationLevel', 'escalationTo', 'ntsaReportable', 'ntsaExportedAt'],
        properties: {
          incidentId: { type: 'string' },
          tripId: { type: 'string' },
          passengerId: { type: 'string' },
          driverId: { type: ['string', 'null'] },
          status: { type: 'string', enum: ['open', 'acknowledged', 'resolved'] },
          trigger: { type: 'string', enum: ['passenger_sos', 'sms_fallback', 'console'] },
          snapshot: ref('IncidentSnapshot'),
          openedAt: { type: 'string' },
          firstResponseAt: { type: ['string', 'null'] },
          acknowledgedBy: { type: ['string', 'null'] },
          resolvedAt: { type: ['string', 'null'] },
          resolutionCode: { type: ['string', 'null'], enum: ['RESOLVED_SAFELY', 'FALSE_ALARM', 'ESCALATED_EMERGENCY', 'PASSENGER_UNREACHABLE', 'DRIVER_UNREACHABLE', null] },
          notes: { type: ['string', 'null'] },
          resolvedBy: { type: ['string', 'null'] },
          secondsOpen: { type: 'integer' },
          slaSeconds: { type: 'integer' },
          slaBreached: { type: 'boolean' },
          escalatedAt: { type: ['string', 'null'], format: 'date-time', description: 'The first moment an open alert crossed the SLA unacknowledged.' },
          escalationLevel: { type: ['integer', 'null'], enum: [1, 2, 3, null], description: '1 response agent · 2 incident lead · 3 ops manager + emergency services.' },
          escalationTo: { type: ['string', 'null'] },
          ntsaReportable: { type: 'boolean', description: 'True when the resolution involved emergency services — the 24-hour NTSA report is then an obligation.' },
          ntsaExportedAt: { type: ['string', 'null'], format: 'date-time' },
        },
      },
      IncidentQueue: {
        type: 'object',
        required: ['slaSeconds', 'liveCount', 'incidents'],
        properties: {
          slaSeconds: { type: 'integer' },
          liveCount: { type: 'integer' },
          incidents: { type: 'array', items: ref('Incident') },
        },
      },
      IncidentResolve: {
        type: 'object',
        required: ['code'],
        properties: {
          code: { type: 'string', enum: ['RESOLVED_SAFELY', 'FALSE_ALARM', 'ESCALATED_EMERGENCY', 'PASSENGER_UNREACHABLE', 'DRIVER_UNREACHABLE'] },
          notes: { type: 'string', maxLength: 2000 },
        },
      },
      LiveWall: {
        type: 'object',
        required: ['count', 'trips'],
        properties: {
          count: { type: 'integer' },
          trips: {
            type: 'array',
            items: {
              type: 'object',
              required: ['id', 'status', 'trip_class', 'payment_state', 'pickup', 'destination', 'created_at', 'updated_at', 'passenger_phone'],
              properties: {
                id: { type: 'string' },
                status: { type: 'string' },
                trip_class: { type: 'string' },
                payment_state: { type: 'string' },
                pickup: ref('Place'),
                destination: ref('Place'),
                created_at: { type: 'string' },
                updated_at: { type: 'string' },
                passenger_phone: { type: 'string' },
                driver_id: { type: ['string', 'null'] },
                plate: { type: ['string', 'null'] },
                driver_lat: { type: ['number', 'null'] },
                driver_lng: { type: ['number', 'null'] },
                driver_location_at: { type: ['string', 'null'] },
              },
            },
          },
        },
      },
      DriverDesk: {
        type: 'object',
        required: ['count', 'drivers'],
        properties: {
          count: { type: 'integer' },
          drivers: {
            type: 'array',
            items: {
              type: 'object',
              required: ['user_id', 'phone', 'status', 'online', 'pending_documents', 'updated_at'],
              properties: {
                user_id: { type: 'string' },
                phone: { type: 'string' },
                status: { type: 'string' },
                online: { type: 'boolean' },
                active_trip_id: { type: ['string', 'null'] },
                plate: { type: ['string', 'null'] },
                vehicle_model: { type: ['string', 'null'] },
                vehicle_classes: { type: 'array', items: { type: 'string' } },
                lat: { type: ['number', 'null'] },
                lng: { type: ['number', 'null'] },
                location_at: { type: ['string', 'null'] },
                rest_locked_until: { type: ['string', 'null'] },
                updated_at: { type: 'string' },
                pending_documents: { type: 'integer' },
              },
            },
          },
        },
      },
      AuditPage: {
        type: 'object',
        required: ['entries', 'nextBefore'],
        properties: {
          entries: { type: 'array', items: ref('AuditEntry') },
          nextBefore: { type: ['integer', 'null'], description: 'The id of the last entry on this page; pass as `before` for the next page.' },
        },
      },
      AuditEntry: {
        type: 'object',
        required: ['id', 'at', 'action', 'subject_type', 'subject_id', 'detail'],
        properties: {
          id: { type: 'integer' },
          at: { type: 'string' },
          actor_id: { type: ['string', 'null'] },
          actor_role: { type: ['string', 'null'] },
          action: { type: 'string', description: 'Dotted and greppable: driver.verify, trip.refund, payout.initiate, incident.acknowledge…' },
          subject_type: { type: 'string' },
          subject_id: { type: 'string' },
          detail: { type: 'object' },
        },
      },
      PayoutQueue: {
        type: 'object',
        required: ['count', 'payouts'],
        properties: {
          count: { type: 'integer' },
          payouts: {
            type: 'array',
            items: {
              type: 'object',
              required: ['id', 'driver_id', 'driver_phone', 'amount_minor', 'currency', 'status', 'provider', 'created_at', 'updated_at', 'initiated_by_phone'],
              properties: {
                id: { type: 'string' },
                driver_id: { type: 'string' },
                driver_phone: { type: 'string' },
                amount_minor: { type: 'integer' },
                currency: { type: 'string' },
                status: { type: 'string', enum: ['pending', 'paid', 'failed'] },
                provider: { type: 'string' },
                provider_transaction_id: { type: ['string', 'null'] },
                failure_reason: { type: ['string', 'null'] },
                created_at: { type: 'string' },
                updated_at: { type: 'string' },
                initiated_by_phone: { type: 'string' },
              },
            },
          },
        },
      },
      LedgerView: {
        type: 'object',
        required: ['currency', 'accounts', 'trialBalanceMinor', 'balanced'],
        properties: {
          currency: { type: 'string' },
          accounts: {
            type: 'array',
            items: {
              type: 'object',
              required: ['account', 'debitMinor', 'creditMinor', 'netMinor', 'lines'],
              properties: {
                account: { type: 'string' },
                debitMinor: { type: 'integer' },
                creditMinor: { type: 'integer' },
                netMinor: { type: 'integer' },
                lines: { type: 'integer' },
              },
            },
          },
          trialBalanceMinor: { type: 'integer' },
          balanced: { type: 'boolean' },
        },
      },
    },
  },
  tags: [
    { name: 'auth', description: 'Phone OTP sign-in and token rotation.' },
    { name: 'pricing', description: 'Quotes and fare rules.' },
    { name: 'trips', description: 'Booking to completion, the passenger and driver paths.' },
    { name: 'dispatch', description: 'Driver offers and the atomic claim.' },
    { name: 'drivers', description: 'Driver availability, location, documents.' },
    { name: 'payments', description: 'M-Pesa collections, the signed webhook, refunds and payouts.' },
    { name: 'ops', description: 'Health, the status page and this contract.' },
  ],
} as const;

export type OpenApiDocument = typeof openApiDocument;

/** Every operation, flattened to method + path + access — the shape the core compares with its controllers. */
export function routeTable(doc: OpenApiDocument = openApiDocument): Array<{ method: string; path: string; access: string }> {
  const out: Array<{ method: string; path: string; access: string }> = [];
  for (const [path, item] of Object.entries(doc.paths)) {
    for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
      const op = (item as Record<string, OperationSpec | undefined>)[method];
      if (op) out.push({ method: method.toUpperCase(), path, access: op['x-njia-access'] });
    }
  }
  return out.sort((a, b) => a.path.localeCompare(b.path) || a.method.localeCompare(b.method));
}
