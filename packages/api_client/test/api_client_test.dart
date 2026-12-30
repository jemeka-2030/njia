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
  final List<Map<String, dynamic>> bodies = [];
  HttpServer? _server;

  Future<Uri> start() async {
    _server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    _server!.listen((req) async {
      final body = await utf8.decoder.bind(req).join();
      final key = '${req.method} ${req.uri.path}';
      requests.add(key);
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
        final isEnvelope = script is Map && script.containsKey('status');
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
}
