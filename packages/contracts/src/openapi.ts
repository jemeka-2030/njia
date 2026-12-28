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
        description: 'The itemised "receipt before the ride". The quote is fingerprinted and expires.',
        'x-njia-access': 'passenger',
        security: [{ bearerAuth: [] }],
        requestBody: jsonBody(ref('QuoteRequest')),
        responses: {
          200: okJson('The quote.', ref('Quote')),
          400: errorResponse,
          401: errorResponse,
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
    '/v1/driver/documents': {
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
