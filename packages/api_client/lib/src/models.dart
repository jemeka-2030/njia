/// Typed views of the core's responses. Only what the apps read is typed;
/// anything else stays in [raw].

// ---------- auth ----------

class User {
  User({required this.id, required this.phone, required this.role});

  final String id;
  final String phone;
  final String role;

  bool get isDriver => role == 'driver';
  bool get isPassenger => role == 'passenger';
}

class Tokens {
  Tokens({required this.accessToken, required this.refreshToken});

  final String accessToken;
  final String refreshToken;

  Map<String, dynamic> toJson() => {
    'accessToken': accessToken,
    'refreshToken': refreshToken,
  };

  static Tokens fromJson(Map<String, dynamic> json) => Tokens(
    accessToken: json['accessToken'] as String,
    refreshToken: json['refreshToken'] as String,
  );
}

class Session {
  Session({required this.user, required this.tokens});

  final User user;
  final Tokens tokens;
}

// ---------- places, stages, quotes ----------

class Place {
  const Place({required this.lat, required this.lng, this.name, this.stageId});

  final double lat;
  final double lng;
  final String? name;
  final String? stageId;
}

class Stage {
  Stage({
    required this.id,
    required this.name,
    required this.lat,
    required this.lng,
    required this.zoneName,
    required this.accessible,
    required this.litAtNight,
  });

  final String id;
  final String name;
  final double lat;
  final double lng;
  final String? zoneName;
  final bool accessible;
  final bool litAtNight;
}

class FareLine {
  FareLine({
    required this.code,
    required this.label,
    required this.amountMinor,
  });

  final String code;
  final String label;
  final int amountMinor;
}

class Quote {
  Quote({
    required this.id,
    required this.totalMinor,
    required this.lines,
    required this.issuedAt,
    required this.expiresAt,
    required this.fingerprint,
    required this.currency,
  });

  final String id;
  final int totalMinor;
  final String currency;
  final List<FareLine> lines;
  final DateTime issuedAt;
  final DateTime expiresAt;
  final String fingerprint;

  bool get expired => DateTime.now().isAfter(expiresAt);
}

// ---------- trips ----------

/// Every status the server owns. An app never invents one of its own.
enum TripState {
  requested,
  searching,
  offered,
  driverAssigned,
  driverEnRoute,
  driverArrived,
  inProgress,
  completed,
  noDriver,
  cancelledByPassenger,
  cancelledByDriver,
  unknown;

  static TripState fromServer(String s) => switch (s) {
    'REQUESTED' => requested,
    'SEARCHING' => searching,
    'OFFERED' => offered,
    'DRIVER_ASSIGNED' => driverAssigned,
    'DRIVER_EN_ROUTE' => driverEnRoute,
    'DRIVER_ARRIVED' => driverArrived,
    'IN_PROGRESS' => inProgress,
    'COMPLETED' => completed,
    'NO_DRIVER' => noDriver,
    'CANCELLED_BY_PASSENGER' => cancelledByPassenger,
    'CANCELLED_BY_DRIVER' => cancelledByDriver,
    _ => unknown,
  };

  bool get isTerminal =>
      this == completed ||
      this == cancelledByPassenger ||
      this == cancelledByDriver;

  /// What a passenger can still do.
  bool get cancellable => !isTerminal && this != noDriver;
}

class Trip {
  Trip({
    required this.id,
    required this.status,
    required this.tripClass,
    required this.pickup,
    required this.destination,
    required this.quotedMinor,
    required this.paymentMethod,
    required this.paymentState,
    required this.driverId,
    required this.cancelReason,
    this.pin,
    this.finalTotalMinor,
    this.destinationMasked = false,
    this.fareChange,
    this.raw = const {},
  });

  final String id;
  final TripState status;
  final String tripClass;
  final Place pickup;
  final Place destination;
  final int quotedMinor;
  final String paymentMethod;
  final String paymentState;
  final String? driverId;
  final String? cancelReason;
  final String? pin;
  final int? finalTotalMinor;

  /// True when the driver sees the destination as a zone only — the address
  /// arrives with the pickup PIN, never before.
  final bool destinationMasked;

  /// The fare-lock delta report, once the trip completes: the receipt explains
  /// any change line by line.
  final FareChange? fareChange;

  /// Everything the app did not type, for screens that need a field we have not modelled yet.
  final Map<String, dynamic> raw;

  bool get live => !status.isTerminal && status != TripState.noDriver;
}

/// One line of "why your fare changed": a quote line against its actual.
class FareChangeLine {
  FareChangeLine({
    required this.code,
    required this.label,
    required this.quotedMinor,
    required this.actualMinor,
    required this.deltaMinor,
  });

  final String code;
  final String label;
  final int quotedMinor;
  final int actualMinor;
  final int deltaMinor;
}

/// The fare-lock promise kept after the ride: the delta report the receipt
/// shows when the final fare moved beyond the quoted one.
class FareChange {
  FareChange({
    required this.quotedMinor,
    required this.actualMinor,
    required this.deltaMinor,
    required this.requiresExplanation,
    required this.lines,
  });

  final int quotedMinor;
  final int actualMinor;
  final int deltaMinor;
  final bool requiresExplanation;
  final List<FareChangeLine> lines;
}

class TripEvent {
  TripEvent({
    required this.seq,
    required this.type,
    required this.tripId,
    required this.raw,
  });

  final int seq;
  final String type;
  final String tripId;
  final Map<String, dynamic> raw;

  /// The state change, for events that carry one (`trip.driver_assigned` and friends).
  String? get status => raw['status'] as String?;
}

// ---------- driver ----------

class Wallet {
  Wallet({
    required this.payableMinor,
    required this.cashHeldMinor,
    required this.payoutDueMinor,
  });

  final int payableMinor;
  final int cashHeldMinor;
  final int payoutDueMinor;
}

class DriverSummary {
  DriverSummary({
    required this.status,
    required this.online,
    required this.activeTripId,
    required this.vehicleClasses,
    required this.todayNetMinor,
    required this.wallet,
    required this.canGoOnline,
    required this.restReason,
    this.restLockedUntil,
  });

  final String status;
  final bool online;
  final String? activeTripId;
  final List<String> vehicleClasses;
  final int todayNetMinor;
  final Wallet wallet;
  final bool canGoOnline;
  final String? restReason;

  /// When the rest guard lets the driver back on the road, if it is holding.
  final DateTime? restLockedUntil;
}

class LocationPoint {
  LocationPoint({
    required this.lat,
    required this.lng,
    required this.at,
    this.speedMps,
    this.headingDeg,
  });

  final double lat;
  final double lng;
  final DateTime at;
  final double? speedMps;
  final double? headingDeg;

  Map<String, dynamic> toJson() => {
    'lat': lat,
    'lng': lng,
    'at': at.toIso8601String(),
    if (speedMps != null) 'speedMps': speedMps,
    if (headingDeg != null) 'headingDeg': headingDeg,
  };
}

/// The offer a driver sees: destination staged to its zone, take-home first.
class DriverOffer {
  DriverOffer({
    required this.offerId,
    required this.tripId,
    required this.tripClass,
    required this.expiresAt,
    required this.secondsLeft,
    required this.pickup,
    required this.pickupDistanceMeters,
    required this.pickupEtaSeconds,
    required this.destinationZone,
    required this.paymentMethod,
    required this.grossMinor,
    required this.driverNetMinor,
    required this.platformFeeMinor,
    this.reasons = const [],
  });

  final String offerId;
  final String tripId;
  final String tripClass;
  final DateTime expiresAt;
  final int secondsLeft;
  final Place pickup;
  final int? pickupDistanceMeters;
  final int? pickupEtaSeconds;
  final String destinationZone;
  final String paymentMethod;
  final int grossMinor;
  final int driverNetMinor;
  final int platformFeeMinor;
  final List<String> reasons;
}

// ---------- passenger depth: history, ratings, saved places ----------

/// The tags a rider can attach to a driver — mirrored from
/// `packages/domain/src/rating`. A fixed vocabulary keeps the analytics honest;
/// the sheet renders these and nothing else.
const List<String> kDriverRatingTags = [
  'safe_driving',
  'clean_vehicle',
  'polite',
  'patient',
  'knows_route',
  'helpful',
  'good_music',
  'cool_ac',
];

/// The tags a driver can attach to a rider.
const List<String> kPassengerRatingTags = [
  'on_time',
  'polite',
  'clear_directions',
  'patient',
  'good_company',
];

/// One row of the receipt drawer. Terminal trips only — the server decides
/// what counts as finished.
class TripSummary {
  TripSummary({
    required this.tripId,
    required this.status,
    required this.tripClass,
    required this.pickupName,
    required this.destinationName,
    required this.quotedMinor,
    required this.totalMinor,
    required this.paymentMethod,
    required this.paymentState,
    required this.createdAt,
    required this.completedAt,
    required this.myRatingStars,
  });

  final String tripId;
  final TripState status;
  final String tripClass;
  final String? pickupName;
  final String? destinationName;
  final int quotedMinor;
  final int totalMinor;
  final String paymentMethod;
  final String paymentState;
  final DateTime createdAt;
  final DateTime? completedAt;
  final int? myRatingStars;

  bool get rated => myRatingStars != null;

  /// "KES 1500" style — fares are minor units (cents); the label shows whole shillings.
  String get amountLabel => 'KES ${(totalMinor / 100).round()}';
}

/// One page of history. Walk pages with [nextBefore] until it is null.
class HistoryPage {
  HistoryPage({required this.trips, required this.nextBefore});

  final List<TripSummary> trips;
  final String? nextBefore;

  bool get hasMore => nextBefore != null;
}

/// One side's verdict on a trip: whole stars, fixed-vocabulary tags, a short note.
class Rating {
  Rating({required this.stars, required this.tags, required this.comment});

  final int stars;
  final List<String> tags;
  final String? comment;
}

/// Both sides' verdicts on one trip, plus whether the caller may still add theirs.
class TripRating {
  TripRating({
    required this.tripId,
    required this.status,
    required this.rateable,
    required this.passengerToDriver,
    required this.driverToPassenger,
  });

  final String tripId;
  final TripState status;
  final bool rateable;
  final Rating? passengerToDriver;
  final Rating? driverToPassenger;
}

/// A passenger's saved place: "Home", "Work", "Mum's".
class SavedPlace {
  SavedPlace({
    required this.id,
    required this.name,
    required this.lat,
    required this.lng,
    this.stageId,
    this.stageName,
  });

  final String id;
  final String name;
  final double lat;
  final double lng;
  final String? stageId;
  final String? stageName;
}

// ---------- driver depth: earnings, the documents shelf ----------

/// One Nairobi day of take-home.
class EarningsDay {
  EarningsDay({required this.day, required this.netMinor, required this.trips});

  final String day;
  final int netMinor;
  final int trips;
}

/// One completed trip behind the week's take-home.
class EarningsTrip {
  EarningsTrip({
    required this.tripId,
    required this.tripClass,
    required this.pickupName,
    required this.destinationName,
    required this.grossMinor,
    required this.netMinor,
    required this.completedAt,
  });

  final String tripId;
  final String tripClass;
  final String? pickupName;
  final String? destinationName;

  /// What the rider paid — the final total, which may differ from the quote.
  final int grossMinor;

  /// What the driver takes home after the platform fee.
  final int netMinor;
  final DateTime completedAt;
}

class DriverEarnings {
  DriverEarnings({
    required this.weekNetMinor,
    required this.days,
    required this.trips,
  });

  final int weekNetMinor;
  final List<EarningsDay> days;
  final List<EarningsTrip> trips;
}

/// One document on the shelf, with the badge the UI shows.
class DriverShelfItem {
  DriverShelfItem({
    required this.type,
    required this.status,
    required this.expiresAt,
    required this.verifiedAt,
    required this.state,
  });

  final String type;
  final String status;
  final DateTime? expiresAt;
  final DateTime? verifiedAt;

  /// 'ok', 'expiring_soon' or 'expired' — the server's judgement, not the app's.
  final String state;

  bool get expired => state == 'expired';
}

class DriverDocuments {
  DriverDocuments({required this.documents, required this.missing});

  final List<DriverShelfItem> documents;

  /// Required types with nothing on file — the driver's to-do list.
  final List<String> missing;
}

// ---------- payments and payouts (Phase 8) ----------

/// An M-Pesa payment intent: started, not paid. Nothing is owed to anyone
/// until the core confirms — the trip's `paymentState` is the truth.
class PayIntent {
  PayIntent({
    required this.intentId,
    required this.amountMinor,
    required this.currency,
    this.status,
  });

  final String intentId;
  final int amountMinor;
  final String currency;
  final String? status;
}

/// The driver's own payout request: queued for the money desk to approve.
/// Nothing moves until staff approve and the provider confirms.
class PayoutRequest {
  PayoutRequest({
    required this.payoutId,
    required this.amountMinor,
    required this.currency,
    required this.status,
  });

  final String payoutId;
  final int amountMinor;
  final String currency;
  final String status;
}
