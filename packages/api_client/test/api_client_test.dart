import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:njia_api_client/njia_api_client.dart';

/// One script per request: a queue keyed by `METHOD path`. Each entry is either
/// a JSON body (200) or `{status, body}` for any other status code.
class FakeCore {
  FakeCore(Map<String, List<Object>> scripts) {
    for (final e in scripts.entries) {
      _queue[e.key] = [...e.value];
    }
  }

  final Map<String, List<Object>> _queue = {};
  final List<String> requests = [];
  final List<String> uris = [];
  final List<Map<String, dynamic>> bodies = [];
  HttpServer? _server;

  Future<Uri> start() async {
    _server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    _server!.listen((req) async {
      final body = await utf8.decoder.bind(req).join();
      final key = '${req.method} ${req.uri.path}';
      requests.add(key);
      uris.add(req.uri.toString());
      bodies.add(body.isEmpty ? {} : jsonDecode(body) as Map<String, dynamic>);
      final script = _queue[key]?.isNotEmpty == true
          ? _queue[key]!.removeAt(0)
          : null;
      final res = req.response;
      res.headers.contentType = ContentType.json;
      if (script == null) {
        res.statusCode = 404;
        res.write('{}');
      } else {
        // An error envelope is the only script whose `status` is an int —
        // a domain payload may carry a string `status` of its own.
        final isEnvelope = script is Map && script['status'] is int;
        res.statusCode = isEnvelope ? (script['status'] as int) : 200;
        res.write(jsonEncode(isEnvelope ? (script['body'] ?? {}) : script));
      }
      await res.close();
    });
    return Uri.parse('http://127.0.0.1:${_server!.port}');
  }

  Future<void> stop() async {
    await _server!.close();
  }
}

void main() {
  test('verifyOtp adopts tokens and reports them to the app', () async {
    final core = FakeCore({
      'POST /v1/auth/otp/verify': [
        {
          'user': {
            'id': 'user_1',
            'phone': '+254700000001',
            'role': 'passenger',
          },
          'accessToken': 'at-1',
          'refreshToken': 'rt-1',
        },
      ],
    });
    final base = await core.start();
    Tokens? seen;
    final api = NjiaApi(baseUrl: base, onTokensChanged: (t) => seen = t);
    final s = await api.verifyOtp(
      phone: '+254700000001',
      code: '4747',
      deviceId: 'dev-1',
    );
    expect(s.user.role, 'passenger');
    expect(api.signedIn, isTrue);
    expect(seen?.accessToken, 'at-1');
    await core.stop();
  });

  test('a 401 triggers exactly one refresh-and-retry', () async {
    final envelope = {
      'status': 401,
      'body': {
        'error': {'code': 'UNAUTHORIZED', 'message': 'Sign in to continue.'},
        'status': 401,
      },
    };
    final stages = [
      {
        'id': 'stage_1',
        'name': 'CBD',
        'lat': -1.29,
        'lng': 36.82,
        'zoneName': 'Downtown',
        'accessible': true,
        'litAtNight': false,
      },
    ];
    final core = FakeCore({
      'GET /v1/stages': [envelope, stages],
      'POST /v1/auth/refresh': [
        {'accessToken': 'at-2', 'refreshToken': 'rt-2'},
      ],
    });
    final base = await core.start();
    Tokens? seen;
    final api = NjiaApi(
      baseUrl: base,
      tokens: Tokens(accessToken: 'stale', refreshToken: 'rt-1'),
      onTokensChanged: (t) => seen = t,
    );
    final result = await api.stages();
    expect(result.single.name, 'CBD');
    expect(seen?.accessToken, 'at-2');
    expect(core.requests, [
      'GET /v1/stages',
      'POST /v1/auth/refresh',
      'GET /v1/stages',
    ]);
    await core.stop();
  });

  test('activeTrip returns null when the caller has no live trip', () async {
    final core = FakeCore({
      'GET /v1/trips/active': [
        {'trip': null},
      ],
    });
    final base = await core.start();
    final api = NjiaApi(baseUrl: base);
    expect(await api.activeTrip(), isNull);
    await core.stop();
  });

  test('activeTrip parses the live trip and the resumed PIN', () async {
    final trip = {
      'id': 'trip_abc123',
      'status': 'DRIVER_ASSIGNED',
      'tripClass': 'tatu',
      'pickup': {'lat': -1.2921, 'lng': 36.8219, 'name': 'CBD'},
      'destination': {'lat': -1.2921, 'lng': 36.8619, 'name': 'Stage B'},
      'quotedMinor': 150000,
      'paymentMethod': 'cash',
      'paymentState': 'unpaid',
      'driverId': 'user_driver',
      'cancelReason': null,
    };
    final core = FakeCore({
      'GET /v1/trips/active': [
        {'trip': trip, 'pin': '1234'},
      ],
    });
    final base = await core.start();
    final api = NjiaApi(baseUrl: base);
    final t = await api.activeTrip();
    expect(t!.id, 'trip_abc123');
    expect(t.status, TripState.driverAssigned);
    expect(t.pin, '1234');
    expect(t.live, isTrue);
    await core.stop();
  });

  test(
    'the error envelope becomes an ApiException with the core code',
    () async {
      final core = FakeCore({
        'POST /v1/trips': [
          {
            'status': 409,
            'body': {
              'error': {
                'code': 'QUOTE_EXPIRED',
                'message': 'That quote has expired.',
                'details': {'newQuoteNeeded': true},
              },
              'status': 409,
            },
          },
        ],
      });
      final base = await core.start();
      final api = NjiaApi(baseUrl: base);
      try {
        await api.book(quoteId: 'quote_x', paymentMethod: 'cash');
        fail('should have thrown');
      } on ApiException catch (e) {
        expect(e.code, 'QUOTE_EXPIRED');
        expect(e.status, 409);
        expect((e.details as Map)['newQuoteNeeded'], true);
      }
      await core.stop();
    },
  );

  test('a quote parses with its itemised lines and expiry', () async {
    final core = FakeCore({
      'POST /v1/quotes': [
        {
          'id': 'quote_q1',
          'totalMinor': 150000,
          'issuedAt': '2026-12-30T08:00:00.000Z',
          'expiresAt': '2099-01-01T00:00:00.000Z',
          'fingerprint': 'ab12',
          'breakdown': {
            'currency': 'KES',
            'lines': [
              {'code': 'BASE', 'label': 'Base fare', 'amountMinor': 30000},
              {
                'code': 'DISTANCE',
                'label': 'Distance · 12 km',
                'amountMinor': 120000,
              },
            ],
          },
        },
      ],
    });
    final base = await core.start();
    final api = NjiaApi(baseUrl: base);
    final q = await api.quote(
      origin: Place(lat: -1.29, lng: 36.82),
      destination: Place(lat: -1.3, lng: 36.9),
    );
    expect(q.totalMinor, 150000);
    expect(q.lines.map((l) => l.code), ['BASE', 'DISTANCE']);
    expect(q.expired, isFalse);
    expect(core.bodies.single['origin']['lat'], -1.29);
    await core.stop();
  });

  test('a driver offer parses with the take-home figures', () async {
    final offer = {
      'offerId': 'trip_abc123.r01o0',
      'tripId': 'trip_abc123',
      'tripClass': 'tatu',
      'expiresAt': '2099-01-01T00:00:00.000Z',
      'secondsLeft': 12,
      'pickup': {
        'lat': -1.2921,
        'lng': 36.8219,
        'name': 'CBD',
        'stageId': null,
      },
      'pickupDistanceMeters': 800,
      'pickupEtaSeconds': 240,
      'destinationZone': 'Eastlands',
      'paymentMethod': 'cash',
      'grossMinor': 150000,
      'driverNetMinor': 135000,
      'platformFeeMinor': 15000,
      'reasons': [],
    };
    final core = FakeCore({
      'GET /v1/driver/offer': [
        {'offer': offer},
      ],
    });
    final base = await core.start();
    final api = NjiaApi(baseUrl: base);
    final o = await api.currentOffer();
    expect(o!.driverNetMinor, 135000);
    expect(o.destinationZone, 'Eastlands');
    await core.stop();
  });

  Map<String, dynamic> historyRow(String id, {String? stars}) => {
    'tripId': id,
    'status': 'COMPLETED',
    'tripClass': 'tatu',
    'pickupName': 'CBD',
    'destinationName': 'Stage B',
    'quotedMinor': 150000,
    'totalMinor': 152500,
    'paymentMethod': 'cash',
    'paymentState': 'unpaid',
    'createdAt': '2026-12-2${id}T08:00:00.000Z',
    'completedAt': '2026-12-2${id}T08:20:00.000Z',
    'myRatingStars': stars == null ? null : int.parse(stars),
  };

  test('history walks pages by the cursor the server hands back', () async {
    final core = FakeCore({
      'GET /v1/trips': [
        {
          'trips': [historyRow('1'), historyRow('2')],
          'nextBefore': '2026-12-21T08:00:00.000Z',
        },
        {
          'trips': [historyRow('3', stars: '5')],
          'nextBefore': null,
        },
      ],
    });
    final base = await core.start();
    final api = NjiaApi(baseUrl: base);
    final first = await api.history(limit: 2);
    expect(first.trips.map((t) => t.tripId), ['1', '2']);
    expect(first.hasMore, isTrue);
    expect(first.trips.first.amountLabel, 'KES 1525');
    final second = await api.history(before: first.nextBefore);
    expect(second.trips.single.tripId, '3');
    expect(second.trips.single.rated, isTrue);
    expect(second.hasMore, isFalse);
    // The cursor rides in the query, URL-encoded, never in the path.
    expect(core.uris[0], endsWith('/v1/trips?limit=2'));
    expect(
      core.uris[1],
      endsWith('/v1/trips?limit=20&before=2026-12-21T08%3A00%3A00.000Z'),
    );
    await core.stop();
  });

  test('rateTrip posts stars, tags and a trimmed comment', () async {
    final core = FakeCore({
      'POST /v1/trips/trip_1/rating': [
        {'ratingId': 'rating_1', 'direction': 'passenger_to_driver'},
      ],
      'GET /v1/trips/trip_1/rating': [
        {
          'tripId': 'trip_1',
          'status': 'COMPLETED',
          'rateable': true,
          'passengerToDriver': {
            'stars': 5,
            'tags': ['safe_driving'],
            'comment': 'smooth ride',
          },
          'driverToPassenger': null,
        },
      ],
    });
    final base = await core.start();
    final api = NjiaApi(baseUrl: base);
    await api.rateTrip(
      'trip_1',
      stars: 5,
      tags: ['safe_driving'],
      comment: '  smooth ride  ',
    );
    expect(core.bodies.single, {
      'stars': 5,
      'tags': ['safe_driving'],
      'comment': 'smooth ride',
    });
    final pair = await api.ratingFor('trip_1');
    expect(pair.rateable, isTrue);
    expect(pair.passengerToDriver!.tags, ['safe_driving']);
    expect(pair.driverToPassenger, isNull);
    await core.stop();
  });

  test('rating twice surfaces the core’s ALREADY_RATED verdict', () async {
    final core = FakeCore({
      'POST /v1/trips/trip_1/rating': [
        {
          'status': 409,
          'body': {
            'error': {
              'code': 'ALREADY_RATED',
              'message': 'This trip has already been rated.',
            },
            'status': 409,
          },
        },
      ],
    });
    final base = await core.start();
    final api = NjiaApi(baseUrl: base);
    try {
      await api.rateTrip('trip_1', stars: 4);
      fail('should have thrown');
    } on ApiException catch (e) {
      expect(e.code, 'ALREADY_RATED');
    }
    await core.stop();
  });

  test('saved places round-trip: list, save with a stage, delete', () async {
    final core = FakeCore({
      'GET /v1/places': [
        [
          {
            'id': 'place_1',
            'name': 'Home',
            'lat': -1.2921,
            'lng': 36.8219,
            'stageId': 'stage_1',
            'stageName': 'CBD',
          },
        ],
      ],
      'POST /v1/places': [
        {'id': 'place_2', 'name': 'Work', 'lat': -1.3, 'lng': 36.8},
      ],
      'DELETE /v1/places/place_2': [{}],
    });
    final base = await core.start();
    final api = NjiaApi(baseUrl: base);
    final listed = await api.places();
    expect(listed.single.stageName, 'CBD');
    final saved = await api.savePlace(
      name: 'Work',
      lat: -1.3,
      lng: 36.8,
      stageId: 'stage_1',
    );
    expect(saved.id, 'place_2');
    expect(core.bodies[1], {
      'name': 'Work',
      'lat': -1.3,
      'lng': 36.8,
      'stageId': 'stage_1',
    });
    await api.deletePlace('place_2');
    expect(core.requests.last, 'DELETE /v1/places/place_2');
    await core.stop();
  });

  test(
    'earnings and the documents shelf parse for the driver dashboard',
    () async {
      final core = FakeCore({
        'GET /v1/driver/earnings': [
          {
            'weekNetMinor': 675000,
            'days': [
              {'day': '2026-12-29', 'netMinor': 300000, 'trips': 2},
              {'day': '2026-12-30', 'netMinor': 375000, 'trips': 3},
            ],
            'trips': [
              {
                'tripId': 'trip_e1',
                'tripClass': 'tatu',
                'pickupName': 'CBD',
                'destinationName': 'Kilimani',
                'grossMinor': 150000,
                'netMinor': 135000,
                'completedAt': '2026-12-30T08:20:00.000Z',
              },
            ],
          },
        ],
        'GET /v1/driver/documents': [
          {
            'documents': [
              {
                'type': 'driving_licence',
                'status': 'verified',
                'expiresAt': '2030-01-01T00:00:00.000Z',
                'verifiedAt': '2026-12-01T00:00:00.000Z',
                'state': 'ok',
              },
              {
                'type': 'insurance',
                'status': 'verified',
                'expiresAt': null,
                'verifiedAt': '2026-12-01T00:00:00.000Z',
                'state': 'expired',
              },
            ],
            'missing': ['psv_badge'],
          },
        ],
      });
      final base = await core.start();
      final api = NjiaApi(baseUrl: base);
      final earned = await api.earnings();
      expect(earned.weekNetMinor, 675000);
      expect(earned.days.map((d) => d.day), ['2026-12-29', '2026-12-30']);
      expect(earned.trips.single.netMinor, 135000);
      final shelf = await api.documents();
      expect(shelf.documents.first.expired, isFalse);
      expect(shelf.documents.last.expired, isTrue);
      expect(shelf.missing, ['psv_badge']);
      await core.stop();
    },
  );

  test(
    'trip() and book() unwrap the core\u2019s {trip, pin} envelope',
    () async {
      // The core wraps; older scripts sent the bare trip. Both must parse —
      // this is the shape the real API serves.
      final wrapped = {
        'trip': {
          'id': 'trip_wrap01',
          'status': 'COMPLETED',
          'tripClass': 'tatu',
          'pickup': {'lat': -1.2921, 'lng': 36.8219, 'name': 'CBD'},
          'destination': {'lat': -1.2921, 'lng': 36.8619, 'name': 'Kilimani'},
          'quotedMinor': 150000,
          'paymentMethod': 'cash',
          'paymentState': 'paid',
          'driverId': 'user_driver',
          'cancelReason': null,
          'finalBreakdown': {'totalMinor': 187500},
          'destinationMasked': false,
          'fareChange': {
            'quotedMinor': 150000,
            'actualMinor': 187500,
            'deltaMinor': 37500,
            'requiresExplanation': true,
            'lines': [
              {
                'code': 'DISTANCE',
                'label': 'Distance · 12 km',
                'quotedMinor': 120000,
                'actualMinor': 157500,
                'deltaMinor': 37500,
              },
            ],
          },
        },
        'pin': '1234',
      };
      final core = FakeCore({
        'GET /v1/trips/trip_wrap01': [wrapped],
        'POST /v1/trips': [wrapped],
      });
      final base = await core.start();
      final api = NjiaApi(baseUrl: base);
      final trip = await api.trip('trip_wrap01');
      expect(trip.id, 'trip_wrap01');
      expect(trip.pin, '1234');
      expect(trip.destinationMasked, isFalse);
      expect(trip.fareChange!.deltaMinor, 37500);
      expect(trip.fareChange!.lines.single.label, 'Distance · 12 km');
      final booked = await api.book(quoteId: 'quote_q', paymentMethod: 'cash');
      expect(booked.id, 'trip_wrap01');
      expect(booked.pin, '1234');
      await core.stop();
    },
  );
}
