import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

import 'errors.dart';
import 'models.dart';

export 'errors.dart';

typedef OnTokensChanged = void Function(Tokens tokens);

/// The Njia platform-core client.
///
/// One instance per app. [baseUrl] is the core's origin — for the Android
/// emulator that is http://10.0.2.2:4000 (the host's loopback).
///
/// Tokens are the caller's: pass them in, persist whatever arrives through
/// [onTokensChanged] (sign-in and every silent refresh both report there).
/// A 401 triggers exactly one refresh-and-retry before the error surfaces.
class NjiaApi {
  NjiaApi({
    required this.baseUrl,
    Tokens? tokens,
    OnTokensChanged? onTokensChanged,
    http.Client? client,
  }) : _client = client ?? http.Client(),
       _tokens = tokens,
       _onTokensChanged = onTokensChanged;

  final Uri baseUrl;
  final http.Client _client;
  final OnTokensChanged? _onTokensChanged;
  Tokens? _tokens;

  bool get signedIn => _tokens != null;

  /// The current tokens, for callers that open the realtime channel.
  Tokens? get tokens => _tokens;

  /// The app replaces tokens wholesale (sign-out, family revocation elsewhere).
  void setTokens(Tokens? tokens) => _tokens = tokens;

  // ---------- auth ----------

  /// During an invite-only pilot, a first-time passenger joins with a code
  /// from whoever invited them. Existing phones ignore it.
  Future<void> requestOtp(
    String phone, {
    String role = 'passenger',
    String? inviteCode,
  }) => _postJson('/v1/auth/otp/request', {
    'phone': phone,
    'role': role,
    if (inviteCode != null && inviteCode.trim().isNotEmpty)
      'inviteCode': inviteCode.trim(),
  }, auth: false);

  Future<Session> verifyOtp({
    required String phone,
    required String code,
    required String deviceId,
    String platform = 'android',
  }) async {
    final body = await _postJson('/v1/auth/otp/verify', {
      'phone': phone,
      'code': code,
      'deviceId': deviceId,
      'platform': platform,
    }, auth: false);
    return Session(
      user: _user(body['user'] as Map<String, dynamic>),
      tokens: _adoptTokens(body),
    );
  }

  /// Rotates the refresh token. The core returns only the new pair — the
  /// signed-in identity does not change, so the app keeps its cached user.
  Future<Tokens> refresh() async {
    final t = _tokens;
    if (t == null) throw ApiException(401, 'NO_SESSION', 'Not signed in.');
    final body = await _postJson('/v1/auth/refresh', {
      'refreshToken': t.refreshToken,
    }, auth: false);
    return _adoptTokens(body);
  }

  // ---------- reference ----------

  Future<List<Stage>> stages() async {
    final body = await _getJson('/v1/stages');
    return [for (final s in body as List) _stage(s as Map<String, dynamic>)];
  }

  // ---------- passenger ----------

  Future<Quote> quote({
    required Place origin,
    required Place destination,
    String tripClass = 'tatu',
  }) async {
    final body = await _postJson('/v1/quotes', {
      'origin': _place(origin),
      'destination': _place(destination),
      'tripClass': tripClass,
    });
    return _quote(body as Map<String, dynamic>);
  }

  Future<Trip> book({
    required String quoteId,
    required String paymentMethod,
  }) async {
    final body = await _postJson('/v1/trips', {
      'quoteId': quoteId,
      'paymentMethod': paymentMethod,
    });
    // The core wraps the trip (with the PIN beside it); older scripts send
    // the bare trip. Both parse.
    final m = body as Map<String, dynamic>;
    return _trip((m['trip'] ?? m) as Map<String, dynamic>, extra: m);
  }

  /// The caller's live trip, if any — the resume point after a restart.
  Future<Trip?> activeTrip() async {
    final body = await _getJson('/v1/trips/active');
    final raw = (body as Map<String, dynamic>)['trip'];
    if (raw == null) return null;
    return _trip(raw as Map<String, dynamic>, extra: body);
  }

  Future<Trip> trip(String tripId) async {
    final body = await _getJson('/v1/trips/$tripId');
    final m = body as Map<String, dynamic>;
    return _trip((m['trip'] ?? m) as Map<String, dynamic>, extra: m);
  }

  Future<List<TripEvent>> tripEvents(String tripId, {int after = 0}) async {
    final body = await _getJson('/v1/trips/$tripId/events?after=$after');
    return [
      for (final e in (body as Map<String, dynamic>)['events'] as List)
        _event(e as Map<String, dynamic>),
    ];
  }

  Future<Trip> cancelTrip(String tripId, {String reason = ''}) async {
    final body = await _postJson('/v1/trips/$tripId/cancel', {
      'reason': reason,
    });
    return _trip(
      (body as Map<String, dynamic>)['trip'] as Map<String, dynamic>,
    );
  }

  Future<Trip> retryTrip(String tripId) async {
    final body = await _postJson('/v1/trips/$tripId/retry', const {});
    return _trip(
      (body as Map<String, dynamic>)['trip'] as Map<String, dynamic>,
    );
  }

  /// The receipt drawer, newest first. Pass a page's [before] to walk back.
  Future<HistoryPage> history({int limit = 20, String? before}) async {
    final query =
        'limit=$limit'
        '${before == null ? '' : '&before=${Uri.encodeQueryComponent(before)}'}';
    final body = await _getJson('/v1/trips?$query');
    return _historyPage(body as Map<String, dynamic>);
  }

  /// The rider's verdict on a finished trip — once, from the fixed tag list.
  Future<void> rateTrip(
    String tripId, {
    required int stars,
    List<String>? tags,
    String? comment,
  }) => _postJson('/v1/trips/$tripId/rating', {
    'stars': stars,
    if (tags != null && tags.isNotEmpty) 'tags': tags,
    if (comment != null && comment.trim().isNotEmpty) 'comment': comment.trim(),
  });

  /// Both sides' verdicts on one trip, and whether the caller may still rate.
  Future<TripRating> ratingFor(String tripId) async {
    final body = await _getJson('/v1/trips/$tripId/rating');
    return _ratingPair(body as Map<String, dynamic>);
  }

  /// The caller's saved places, most recent first.
  Future<List<SavedPlace>> places() async {
    final body = await _getJson('/v1/places');
    return [
      for (final p in body as List) _savedPlace(p as Map<String, dynamic>),
    ];
  }

  /// Saves a place; the core caps the set at ten and answers 409 past that.
  Future<SavedPlace> savePlace({
    required String name,
    required double lat,
    required double lng,
    String? stageId,
  }) async {
    final body = await _postJson('/v1/places', {
      'name': name,
      'lat': lat,
      'lng': lng,
      if (stageId != null) 'stageId': stageId,
    });
    return _savedPlace(body as Map<String, dynamic>);
  }

  Future<void> deletePlace(String placeId) =>
      _deleteJson('/v1/places/$placeId');

  // ---------- payments ----------

  /// Starts the M-Pesa payment for a completed trip. The trip is `pending`
  /// — the honest state — until the core confirms the provider callback.
  Future<PayIntent> payTrip(String tripId) async {
    final body = await _postJson('/v1/trips/$tripId/pay', const {});
    final m = body as Map<String, dynamic>;
    return PayIntent(
      intentId: m['intentId'] as String,
      amountMinor: m['amountMinor'] as int,
      currency: m['currency'] as String? ?? 'KES',
      status: m['status'] as String?,
    );
  }

  // ---------- driver ----------

  Future<DriverSummary> driverSummary() async {
    final body = await _getJson('/v1/driver/me');
    return _summary(body as Map<String, dynamic>);
  }

  Future<DriverSummary> setAvailability(bool online) async {
    final body = await _postJson('/v1/driver/availability', {'online': online});
    return _summary(body as Map<String, dynamic>);
  }

  /// Ask the money desk for what the driver is owed. The request waits in the
  /// queue as `requested` — staff approval starts the transfer.
  Future<PayoutRequest> requestPayout() async {
    final body = await _postJson('/v1/driver/payouts', const {});
    final m = body as Map<String, dynamic>;
    return PayoutRequest(
      payoutId: m['payoutId'] as String,
      amountMinor: m['amountMinor'] as int,
      currency: m['currency'] as String? ?? 'KES',
      status: m['status'] as String,
    );
  }

  /// The week's take-home: per-day nets and the trips behind them.
  Future<DriverEarnings> earnings({int days = 7}) async {
    final body = await _getJson('/v1/driver/earnings?days=$days');
    return _earnings(body as Map<String, dynamic>);
  }

  /// The documents shelf: every document, its badge, and what is missing.
  Future<DriverDocuments> documents() async {
    final body = await _getJson('/v1/driver/documents');
    return _shelf(body as Map<String, dynamic>);
  }

  Future<int> sendLocations(List<LocationPoint> points) async {
    if (points.isEmpty) return 0;
    final body = await _postJson('/v1/driver/locations', {
      'points': [for (final p in points) p.toJson()],
    });
    return (body as Map<String, dynamic>)['accepted'] as int;
  }

  Future<DriverOffer?> currentOffer() async {
    final body = await _getJson('/v1/driver/offer');
    final raw = (body as Map<String, dynamic>)['offer'];
    return raw == null ? null : _offer(raw as Map<String, dynamic>);
  }

  Future<Trip> acceptOffer(String offerId) async {
    final body = await _postJson('/v1/offers/$offerId/accept', const {});
    return _trip(
      (body as Map<String, dynamic>)['trip'] as Map<String, dynamic>,
    );
  }

  Future<void> declineOffer(String offerId) =>
      _postJson('/v1/offers/$offerId/decline', const {});

  Future<Trip> startPickup(String tripId) async {
    final body = await _postJson('/v1/trips/$tripId/pickup', const {});
    return _trip(
      (body as Map<String, dynamic>)['trip'] as Map<String, dynamic>,
    );
  }

  Future<Trip> arrive(String tripId) async {
    final body = await _postJson('/v1/trips/$tripId/arrive', const {});
    return _trip(
      (body as Map<String, dynamic>)['trip'] as Map<String, dynamic>,
    );
  }

  Future<Trip> startTrip(String tripId, String pin) async {
    final body = await _postJson('/v1/trips/$tripId/start', {'pin': pin});
    return _trip(
      (body as Map<String, dynamic>)['trip'] as Map<String, dynamic>,
    );
  }

  Future<Trip> completeTrip(String tripId) async {
    final body = await _postJson('/v1/trips/$tripId/complete', const {});
    return _trip(
      (body as Map<String, dynamic>)['trip'] as Map<String, dynamic>,
    );
  }

  Future<Trip> driverCancel(
    String tripId, {
    String reason = 'DRIVER_CANCELLED',
  }) async {
    final body = await _postJson('/v1/trips/$tripId/driver-cancel', {
      'reason': reason,
    });
    return _trip(
      (body as Map<String, dynamic>)['trip'] as Map<String, dynamic>,
    );
  }

  // ---------- safety ----------

  /// Raise an SOS on the caller's live trip.
  Future<Map<String, dynamic>> sos(String tripId) async =>
      (await _postJson('/v1/trips/$tripId/sos', const {}))
          as Map<String, dynamic>;

  /// The driver's discreet "I feel unsafe": freezes the same snapshot into
  /// the response centre's queue, with no visible change on the driver's
  /// own screen.
  Future<Map<String, dynamic>> driverSafety(String tripId) async =>
      (await _postJson('/v1/trips/$tripId/driver-safety', const {}))
          as Map<String, dynamic>;

  // ---------- plumbing ----------

  Future<dynamic> _getJson(String path) => _send('GET', path, null);

  Future<dynamic> _deleteJson(String path) => _send('DELETE', path, null);

  Future<dynamic> _postJson(
    String path,
    Map<String, dynamic> body, {
    bool auth = true,
  }) => _send('POST', path, body, auth: auth);

  Future<dynamic> _send(
    String method,
    String path,
    Map<String, dynamic>? body, {
    bool auth = true,
  }) async {
    dynamic decode(http.Response res) => res.body.isEmpty
        ? null
        : (res.headers['content-type']?.contains('json') ?? false
              ? _json(res.body)
              : res.body);

    // Paths may carry a query string (`/v1/trips?limit=2`); Uri.replace would
    // percent-encode it into the path, so split it out first.
    final target = Uri.parse(path);
    final uri = baseUrl.replace(
      path: target.path,
      query: target.hasQuery ? target.query : null,
    );
    Future<http.Response> send(String? token) async {
      try {
        return await _client
            .send(
              http.Request(method, uri)
                ..headers['content-type'] = 'application/json'
                ..headers['accept'] = 'application/json'
                ..body = body == null ? '' : _encode(body),
            )
            .then(http.Response.fromStream);
      } catch (e) {
        // Transport failures (offline, DNS, refused) are one shape for callers.
        throw NetworkException('$e');
      }
    }

    var res = await send(auth ? _tokens?.accessToken : null);
    // One silent refresh-and-retry, only when we had tokens to refresh.
    if (res.statusCode == 401 && auth && _tokens != null) {
      await refresh();
      res = await send(_tokens!.accessToken);
    }
    if (res.statusCode >= 400) throw _envelope(res);
    return decode(res);
  }

  ApiException _envelope(http.Response res) {
    try {
      final body = _json(res.body) as Map<String, dynamic>;
      final error = body['error'] as Map<String, dynamic>?;
      if (error != null) {
        return ApiException(
          res.statusCode,
          error['code'] as String? ?? 'REQUEST_FAILED',
          error['message'] as String? ?? 'The core rejected the request.',
          error['details'],
        );
      }
    } catch (_) {
      // fall through to the generic shape
    }
    return ApiException(
      res.statusCode,
      'REQUEST_FAILED',
      'The core answered ${res.statusCode}.',
    );
  }

  Tokens _adoptTokens(Map<String, dynamic> body) {
    final t = Tokens.fromJson(body);
    _tokens = t;
    _onTokensChanged?.call(t);
    return t;
  }

  String _encode(Object? o) => jsonEncode(o);

  dynamic _json(String s) => jsonDecode(s);
}

// ---------- parsing ----------

User _user(Map<String, dynamic> m) => User(
  id: m['id'] as String,
  phone: m['phone'] as String,
  role: m['role'] as String,
);

Place _placeOf(Map<String, dynamic> m) => Place(
  lat: (m['lat'] as num).toDouble(),
  lng: (m['lng'] as num).toDouble(),
  name: m['name'] as String?,
  stageId: m['stageId'] as String?,
);

Map<String, dynamic> _place(Place p) => {
  'lat': p.lat,
  'lng': p.lng,
  if (p.name != null) 'name': p.name,
  if (p.stageId != null) 'stageId': p.stageId,
};

Stage _stage(Map<String, dynamic> m) => Stage(
  id: m['id'] as String,
  name: m['name'] as String,
  lat: (m['lat'] as num).toDouble(),
  lng: (m['lng'] as num).toDouble(),
  zoneName: m['zoneName'] as String?,
  accessible: m['accessible'] as bool? ?? false,
  litAtNight: m['litAtNight'] as bool? ?? false,
);

Quote _quote(Map<String, dynamic> m) {
  final breakdown = m['breakdown'] as Map<String, dynamic>;
  return Quote(
    id: m['id'] as String,
    totalMinor: m['totalMinor'] as int,
    currency: breakdown['currency'] as String? ?? 'KES',
    lines: [
      for (final l in breakdown['lines'] as List)
        FareLine(
          code: (l as Map<String, dynamic>)['code'] as String,
          label: l['label'] as String? ?? '',
          amountMinor: l['amountMinor'] as int,
        ),
    ],
    issuedAt: DateTime.parse(m['issuedAt'] as String),
    expiresAt: DateTime.parse(m['expiresAt'] as String),
    fingerprint: m['fingerprint'] as String,
  );
}

Trip _trip(Map<String, dynamic> m, {Map<String, dynamic>? extra}) => Trip(
  id: m['id'] as String,
  status: TripState.fromServer(m['status'] as String),
  tripClass: m['tripClass'] as String,
  pickup: _placeOf(m['pickup'] as Map<String, dynamic>),
  destination: _placeOf(m['destination'] as Map<String, dynamic>),
  quotedMinor: m['quotedMinor'] as int,
  paymentMethod: m['paymentMethod'] as String,
  paymentState: (m['paymentState'] as String?) ?? 'unpaid',
  driverId: m['driverId'] as String?,
  cancelReason: m['cancelReason'] as String?,
  pin: (extra?['pin'] ?? m['pin']) as String?,
  finalTotalMinor:
      (m['finalBreakdown'] as Map<String, dynamic>?)?['totalMinor'] as int?,
  destinationMasked: (m['destinationMasked'] as bool?) ?? false,
  fareChange: _fareChange(m['fareChange'] as Map<String, dynamic>?),
  raw: m,
);

FareChange? _fareChange(Map<String, dynamic>? m) => m == null
    ? null
    : FareChange(
        quotedMinor: m['quotedMinor'] as int,
        actualMinor: m['actualMinor'] as int,
        deltaMinor: m['deltaMinor'] as int,
        requiresExplanation: m['requiresExplanation'] as bool? ?? false,
        lines: [
          for (final e in (m['lines'] as List? ?? const []))
            () {
              final l = e as Map<String, dynamic>;
              return FareChangeLine(
                code: l['code'] as String,
                label: l['label'] as String? ?? '',
                quotedMinor: l['quotedMinor'] as int,
                actualMinor: l['actualMinor'] as int,
                deltaMinor: l['deltaMinor'] as int,
              );
            }(),
        ],
      );

TripEvent _event(Map<String, dynamic> m) => TripEvent(
  seq: m['seq'] as int,
  type: m['type'] as String,
  tripId: (m['tripId'] ?? m['trip_id'] ?? '') as String,
  raw: m,
);

DriverSummary _summary(Map<String, dynamic> m) {
  final wallet = m['wallet'] as Map<String, dynamic>;
  final rest = m['rest'] as Map<String, dynamic>? ?? const {};
  return DriverSummary(
    status: m['status'] as String,
    online: m['online'] as bool? ?? false,
    activeTripId: m['activeTripId'] as String?,
    vehicleClasses: [
      for (final c in (m['vehicleClasses'] as List? ?? const [])) c as String,
    ],
    todayNetMinor: m['todayNetMinor'] as int? ?? 0,
    wallet: Wallet(
      payableMinor: wallet['payableMinor'] as int? ?? 0,
      cashHeldMinor: wallet['cashHeldMinor'] as int? ?? 0,
      payoutDueMinor: wallet['payoutDueMinor'] as int? ?? 0,
    ),
    canGoOnline: m['canGoOnline'] as bool? ?? false,
    restReason: rest['reason'] as String?,
    restLockedUntil: rest['lockedUntilMs'] == null
        ? null
        : DateTime.fromMillisecondsSinceEpoch(rest['lockedUntilMs'] as int),
  );
}

DriverEarnings _earnings(Map<String, dynamic> m) => DriverEarnings(
  weekNetMinor: m['weekNetMinor'] as int,
  days: [
    for (final e in (m['days'] as List? ?? const []))
      () {
        final d = e as Map<String, dynamic>;
        return EarningsDay(
          day: d['day'] as String,
          netMinor: d['netMinor'] as int,
          trips: d['trips'] as int,
        );
      }(),
  ],
  trips: [
    for (final e in (m['trips'] as List? ?? const []))
      () {
        final r = e as Map<String, dynamic>;
        return EarningsTrip(
          tripId: r['tripId'] as String,
          tripClass: r['tripClass'] as String,
          pickupName: r['pickupName'] as String?,
          destinationName: r['destinationName'] as String?,
          grossMinor: r['grossMinor'] as int,
          netMinor: r['netMinor'] as int,
          completedAt: DateTime.parse(r['completedAt'] as String),
        );
      }(),
  ],
);

DriverDocuments _shelf(Map<String, dynamic> m) => DriverDocuments(
  documents: [
    for (final e in (m['documents'] as List? ?? const []))
      () {
        final d = e as Map<String, dynamic>;
        return DriverShelfItem(
          type: d['type'] as String,
          status: d['status'] as String,
          expiresAt: d['expiresAt'] == null
              ? null
              : DateTime.parse(d['expiresAt'] as String),
          verifiedAt: d['verifiedAt'] == null
              ? null
              : DateTime.parse(d['verifiedAt'] as String),
          state: d['state'] as String,
        );
      }(),
  ],
  missing: [for (final t in (m['missing'] as List? ?? const [])) t as String],
);

DriverOffer _offer(Map<String, dynamic> m) => DriverOffer(
  offerId: m['offerId'] as String,
  tripId: m['tripId'] as String,
  tripClass: m['tripClass'] as String,
  expiresAt: DateTime.parse(m['expiresAt'] as String),
  secondsLeft: m['secondsLeft'] as int? ?? 0,
  pickup: _placeOf(m['pickup'] as Map<String, dynamic>),
  pickupDistanceMeters: m['pickupDistanceMeters'] as int?,
  pickupEtaSeconds: m['pickupEtaSeconds'] as int?,
  destinationZone: m['destinationZone'] as String? ?? 'Nairobi',
  paymentMethod: m['paymentMethod'] as String,
  grossMinor: m['grossMinor'] as int,
  driverNetMinor: m['driverNetMinor'] as int,
  platformFeeMinor: m['platformFeeMinor'] as int,
  reasons: [for (final r in (m['reasons'] as List? ?? const [])) r as String],
);

HistoryPage _historyPage(Map<String, dynamic> m) => HistoryPage(
  trips: [
    for (final t in m['trips'] as List) _tripSummary(t as Map<String, dynamic>),
  ],
  nextBefore: m['nextBefore'] as String?,
);

TripSummary _tripSummary(Map<String, dynamic> m) => TripSummary(
  tripId: m['tripId'] as String,
  status: TripState.fromServer(m['status'] as String),
  tripClass: m['tripClass'] as String,
  pickupName: m['pickupName'] as String?,
  destinationName: m['destinationName'] as String?,
  quotedMinor: m['quotedMinor'] as int,
  totalMinor: m['totalMinor'] as int? ?? m['quotedMinor'] as int,
  paymentMethod: m['paymentMethod'] as String,
  paymentState: m['paymentState'] as String,
  createdAt: DateTime.parse(m['createdAt'] as String),
  completedAt: m['completedAt'] == null
      ? null
      : DateTime.parse(m['completedAt'] as String),
  myRatingStars: m['myRatingStars'] as int?,
);

Rating? _rating(Map<String, dynamic>? m) => m == null
    ? null
    : Rating(
        stars: m['stars'] as int,
        tags: [for (final t in (m['tags'] as List? ?? const [])) t as String],
        comment: m['comment'] as String?,
      );

TripRating _ratingPair(Map<String, dynamic> m) => TripRating(
  tripId: m['tripId'] as String,
  status: TripState.fromServer(m['status'] as String),
  rateable: m['rateable'] as bool? ?? false,
  passengerToDriver: _rating(m['passengerToDriver'] as Map<String, dynamic>?),
  driverToPassenger: _rating(m['driverToPassenger'] as Map<String, dynamic>?),
);

SavedPlace _savedPlace(Map<String, dynamic> m) => SavedPlace(
  id: m['id'] as String,
  name: m['name'] as String,
  lat: (m['lat'] as num).toDouble(),
  lng: (m['lng'] as num).toDouble(),
  stageId: m['stageId'] as String?,
  stageName: m['stageName'] as String?,
);
