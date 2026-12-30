import { FareBreakdown } from '../pricing/calculator.js';
import { FareChange } from '../pricing/adjustments.js';
import { TripClass } from '../pricing/fare-rules.js';
import { Place, Quote } from '../pricing/quote.js';
import { Settlement } from '../pricing/driver-settlement.js';

/**
 * The trip lifecycle is owned by the server. Screens never decide what state a
 * ride is in; they render the last event the server emitted.
 */
export enum TripStatus {
  REQUESTED = 'REQUESTED',
  SEARCHING = 'SEARCHING',
  OFFERED = 'OFFERED',
  DRIVER_ASSIGNED = 'DRIVER_ASSIGNED',
  DRIVER_EN_ROUTE = 'DRIVER_EN_ROUTE',
  DRIVER_ARRIVED = 'DRIVER_ARRIVED',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
  NO_DRIVER = 'NO_DRIVER',
  CANCELLED_BY_PASSENGER = 'CANCELLED_BY_PASSENGER',
  CANCELLED_BY_DRIVER = 'CANCELLED_BY_DRIVER',
}

export const TERMINAL_STATUSES: ReadonlySet<TripStatus> = new Set([
  TripStatus.COMPLETED,
  TripStatus.CANCELLED_BY_PASSENGER,
  TripStatus.CANCELLED_BY_DRIVER,
]);

/** Payment state is a separate object — a trip can complete while its payment is pending. */
export type PaymentMethod = 'cash' | 'mpesa';
export type PaymentState = 'unpaid' | 'pending' | 'paid' | 'failed' | 'refunded';

export type ActorRole = 'passenger' | 'driver' | 'system' | 'admin';
export interface Actor {
  role: ActorRole;
  userId: string;
}

/** Driver cancellations that return the trip to SEARCHING are capped. */
export const MAX_REASSIGNMENTS = 3;

export interface Trip {
  id: string;
  passengerId: string;
  driverId: string | null;
  offeredDriverId: string | null;
  offerId: string | null;
  status: TripStatus;
  tripClass: TripClass;
  pickup: Place;
  destination: Place;
  stops: Place[];
  quoteId: string;
  quotedMinor: number;
  paymentMethod: PaymentMethod;
  paymentState: PaymentState;
  pinHash: string | null;
  pinAttempts: number;
  cancelReason: string | null;
  reassignments: number;
  finalBreakdown: FareBreakdown | null;
  settlement: Settlement | null;
  /** The fare-lock delta report, present once the trip completes. */
  fareChange?: FareChange | null;
  /** True when the driver sees the destination as a zone only — the address
   *  arrives with the pickup PIN, not before (the staged-destination promise). */
  destinationMasked?: boolean;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

export type TripEventType =
  | 'trip.requested'
  | 'trip.searching'
  | 'trip.offered'
  | 'trip.offer_closed'
  | 'trip.driver_assigned'
  | 'trip.no_driver'
  | 'trip.retried'
  | 'trip.driver_en_route'
  | 'trip.driver_arrived'
  | 'trip.in_progress'
  | 'trip.completed'
  | 'trip.reassigned'
  | 'trip.cancelled'
  | 'trip.pin_failed';

export interface TripEvent<D = Record<string, unknown>> {
  type: TripEventType | 'trip.payment_updated';
  tripId: string;
  /** Status of the trip right after the event. */
  status: TripStatus;
  actor: Actor;
  at: string;
  data: D;
}

export interface CreateTripParams {
  id: string;
  passengerId: string;
  quote: Quote;
  pickup: Place;
  destination: Place;
  stops?: Place[];
  paymentMethod: PaymentMethod;
  now: Date;
}

export function createTrip(p: CreateTripParams): Trip {
  const iso = p.now.toISOString();
  return {
    id: p.id,
    passengerId: p.passengerId,
    driverId: null,
    offeredDriverId: null,
    offerId: null,
    status: TripStatus.REQUESTED,
    tripClass: p.quote.tripClass,
    pickup: p.pickup,
    destination: p.destination,
    stops: p.stops ?? [],
    quoteId: p.quote.id,
    quotedMinor: p.quote.totalMinor,
    paymentMethod: p.paymentMethod,
    paymentState: 'unpaid',
    pinHash: null,
    pinAttempts: 0,
    cancelReason: null,
    reassignments: 0,
    finalBreakdown: null,
    settlement: null,
    createdAt: iso,
    updatedAt: iso,
    startedAt: null,
    completedAt: null,
  };
}
