import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:njia_passenger/main.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// Scripts the core over HTTP so the whole app runs unmodified: one queued
/// response per `METHOD path`, in order. The app is pointed at it through
/// `coreUrl` + `httpClient`, exactly as production wiring goes.
class ScriptedCore {
  ScriptedCore(this.scripts);

  final Map<String, List<Object>> scripts;
  final requests = <String>[];
  final bodies = <Map<String, dynamic>>[];

  http.Client get client => MockClient((req) async {
    final key = '${req.method} ${req.url.path}';
    requests.add(key);
    if (req.body.isNotEmpty) {
      bodies.add(jsonDecode(req.body) as Map<String, dynamic>);
    }
    final next = scripts[key];
    if (next == null || next.isEmpty) {
      return http.Response(
        '{"error":{"code":"NOT_SCRIPTED","message":"no script"},"status":404}',
        404,
        headers: {'content-type': 'application/json'},
      );
    }
    final script = next.removeAt(0);
    // An envelope carries a numeric status; a trip body carries its own
    // string `status` field, which is not an envelope.
    final isEnvelope = script is Map && script['status'] is int;
    return http.Response(
      jsonEncode(isEnvelope ? (script['body'] ?? {}) : script),
      isEnvelope ? (script['status'] as int) : 200,
      headers: {'content-type': 'application/json'},
    );
  });
}

const _stages = [
  {
    'id': 'stage_1',
    'name': 'CBD',
    'lat': -1.2921,
    'lng': 36.8219,
    'zoneName': 'Downtown',
    'accessible': true,
    'litAtNight': false,
  },
  {
    'id': 'stage_2',
    'name': 'Kilimani',
    'lat': -1.2921,
    'lng': 36.8619,
    'zoneName': 'Kilimani',
    'accessible': true,
    'litAtNight': true,
  },
];

Map<String, dynamic> _tripOf(String status) => {
  'id': 'trip_booked01',
  'status': status,
  'tripClass': 'tatu',
  'pickup': {'lat': -1.2921, 'lng': 36.8219, 'name': 'CBD'},
  'destination': {'lat': -1.2921, 'lng': 36.8619, 'name': 'Kilimani'},
  'quotedMinor': 150000,
  'paymentMethod': 'cash',
  'paymentState': 'unpaid',
  'driverId': null,
  'cancelReason': null,
};

Map<String, dynamic> _quoteBody() => {
  'id': 'quote_q1',
  'totalMinor': 150000,
  'issuedAt': '2026-12-30T08:00:00.000Z',
  'expiresAt': '2099-01-01T00:00:00.000Z',
  'fingerprint': 'ab12',
  'breakdown': {
    'currency': 'KES',
    'lines': [
      {'code': 'BASE', 'label': 'Base fare', 'amountMinor': 30000},
      {'code': 'DISTANCE', 'label': 'Distance · 5 km', 'amountMinor': 120000},
    ],
  },
};

Map<String, dynamic> _historyRow(String id, String destination, {int? stars}) =>
    {
      'tripId': id,
      'status': 'COMPLETED',
      'tripClass': 'tatu',
      'pickupName': 'CBD',
      'destinationName': destination,
      'quotedMinor': 150000,
      'totalMinor': 152500,
      'paymentMethod': 'cash',
      'paymentState': 'unpaid',
      'createdAt': '2026-12-28T08:00:00.000Z',
      'completedAt': '2026-12-28T08:20:00.000Z',
      'myRatingStars': stars,
    };

/// The sign-in scripts every test starts from — phone, code, stages, places.
Map<String, List<Object>> _signInScripts() => {
  'POST /v1/auth/otp/request': [
    {'expiresInSeconds': 300, 'retryAfterSeconds': 30},
  ],
  'POST /v1/auth/otp/verify': [
    {
      'user': {'id': 'user_pax', 'phone': '+254712345678', 'role': 'passenger'},
      'accessToken': 'at',
      'refreshToken': 'rt',
    },
  ],
  'GET /v1/stages': [_stages],
  'GET /v1/places': [[]],
};

Future<void> _pumpApp(WidgetTester tester, ScriptedCore core) async {
  SharedPreferences.setMockInitialValues({});
  await tester.pumpWidget(
    NjiaPassengerApp(
      hour: 14,
      coreUrl: 'http://core.test',
      httpClient: core.client,
    ),
  );
  await tester.pumpAndSettle();
  await tester.enterText(find.byType(TextField).first, '0712345678');
  await tester.tap(find.text('Send code'));
  await tester.pumpAndSettle();
  await tester.enterText(find.byType(TextField).last, '4747');
  await tester.tap(find.text('Verify'));
  await tester.pumpAndSettle();
}

/// The trip screen polls every 5s on a timer whose phase the test cannot
/// know — so wait for the *effect* (the finder becoming visible) instead of
/// betting a fixed pump on landing past a poll boundary.
Future<void> _pumpUntil(
  WidgetTester tester,
  Finder what, {
  Duration step = const Duration(seconds: 2),
  int rounds = 8,
}) async {
  for (var i = 0; i < rounds && what.evaluate().isEmpty; i++) {
    await tester.pump(step);
  }
  await tester.pumpAndSettle();
}

/// `contains` over a list of maps compares by identity, which never matches a
/// decoded-JSON map against a literal — so the body assertions deep-compare.
bool _deepEquals(Object? a, Object? b) {
  if (a is Map && b is Map) {
    if (a.length != b.length) {
      return false;
    }
    return a.keys.every((k) => b.containsKey(k) && _deepEquals(a[k], b[k]));
  }
  if (a is List && b is List) {
    if (a.length != b.length) {
      return false;
    }
    return a.asMap().keys.every((i) => _deepEquals(a[i], b[i]));
  }
  return a == b;
}

void main() {
  testWidgets('signs in, prices a ride and books it end to end', (
    tester,
  ) async {
    final core = ScriptedCore({
      ..._signInScripts(),
      'POST /v1/quotes': [_quoteBody()],
      'POST /v1/trips': [
        {..._tripOf('SEARCHING'), 'pin': '1234'},
      ],
      'GET /v1/trips/trip_booked01': [_tripOf('SEARCHING')],
      // The poll delivers the assignment a moment later.
    });
    await _pumpApp(tester, core);

    // The stage picker.
    expect(find.text('Where are you going?'), findsOneWidget);
    expect(find.text('CBD'), findsOneWidget);

    // Choose a destination → the itemised price.
    await tester.tap(find.text('CBD'));
    await tester.pumpAndSettle();
    expect(find.text('KSh 1,500'), findsOneWidget);
    expect(find.text('Distance · 5 km'), findsOneWidget);

    // Book → the live trip screen, still looking for a driver.
    await tester.tap(find.textContaining('Book'));
    await tester.pumpAndSettle();
    expect(find.text('Looking for your driver'), findsOneWidget);
    expect(find.text('Cancel'), findsOneWidget);

    // The poll brings the assignment: now the PIN is there to show the driver.
    core.scripts['GET /v1/trips/trip_booked01'] = [
      {..._tripOf('DRIVER_ASSIGNED'), 'driverId': 'user_driver'},
    ];
    await _pumpUntil(tester, find.text('Driver found'));
    expect(find.text('Driver found'), findsOneWidget);
    expect(find.text('1234'), findsOneWidget);
    expect(
      core.requests,
      containsAllInOrder([
        'POST /v1/auth/otp/request',
        'POST /v1/auth/otp/verify',
        'GET /v1/stages',
        'POST /v1/quotes',
        'POST /v1/trips',
      ]),
    );

    // The ride finishes: the trip screen offers the rating before Done.
    final finished = {
      ..._tripOf('COMPLETED'),
      'driverId': 'user_driver',
      'finalBreakdown': {'totalMinor': 152500},
    };
    core.scripts['GET /v1/trips/trip_booked01'] = List<Object>.filled(
      3,
      finished,
      growable: true,
    );
    core.scripts['GET /v1/trips/trip_booked01/rating'] = [
      {
        'tripId': 'trip_booked01',
        'status': 'COMPLETED',
        'rateable': true,
        'passengerToDriver': null,
        'driverToPassenger': null,
      },
    ];
    core.scripts['POST /v1/trips/trip_booked01/rating'] = [
      {'ratingId': 'rating_1', 'direction': 'passenger_to_driver'},
    ];
    await _pumpUntil(tester, find.text('Arrived. Asante!'));
    expect(find.text('Arrived. Asante!'), findsOneWidget);
    expect(find.text('Rate your driver'), findsOneWidget);

    // Rate: five stars, a tag from the fixed list, a short note.
    await tester.tap(find.text('Rate your driver'));
    await tester.pumpAndSettle();
    expect(find.text('How was your driver?'), findsOneWidget);
    await tester.tap(find.byTooltip('5 stars'));
    await tester.pump();
    await tester.tap(find.text('Safe Driving'));
    await tester.pump();
    await tester.enterText(find.byType(TextField), 'smooth ride');
    await tester.tap(find.text('Send rating'));
    await tester.pumpAndSettle();

    // The sheet is gone, the button with it — only Done remains.
    expect(find.text('Rate your driver'), findsNothing);
    expect(find.text('Done'), findsOneWidget);
    expect(
      core.requests,
      containsAllInOrder([
        'GET /v1/trips/trip_booked01/rating',
        'POST /v1/trips/trip_booked01/rating',
      ]),
    );
    expect(
      core.bodies.any(
        (b) => _deepEquals(b, const {
          'stars': 5,
          'tags': ['safe_driving'],
          'comment': 'smooth ride',
        }),
      ),
      isTrue,
    );
  });

  testWidgets('saved places quote by tap and new ones are saved by name', (
    tester,
  ) async {
    // The quote card plus the persistent book bar cannot both fit the
    // default 600-tall viewport, and the card scrolls no further — so the
    // saved-places flow runs on a taller screen, as real phones are.
    await tester.binding.setSurfaceSize(const Size(800, 1400));
    addTearDown(() => tester.binding.setSurfaceSize(null));
    final home = {
      'id': 'place_1',
      'name': 'Home',
      'lat': -1.29,
      'lng': 36.86,
      'stageId': 'stage_2',
      'stageName': 'Kilimani',
    };
    final core = ScriptedCore({
      ..._signInScripts(),
      'GET /v1/places': [
        [home],
        [
          home,
          {'id': 'place_2', 'name': 'Mum', 'lat': -1.29, 'lng': 36.86},
        ],
      ],
      'POST /v1/quotes': [_quoteBody()],
      'POST /v1/places': [
        {'id': 'place_2', 'name': 'Mum', 'lat': -1.29, 'lng': 36.86},
      ],
    });
    await _pumpApp(tester, core);

    // The saved place is one tap from a price.
    expect(find.text('Saved places'), findsOneWidget);
    await tester.tap(find.text('Home'));
    await tester.pumpAndSettle();
    expect(find.text('KSh 1,500'), findsOneWidget);
    expect(
      core.bodies.any(
        (b) =>
            b['destination'] is Map &&
            (b['destination'] as Map)['stageId'] == 'stage_2',
      ),
      isTrue,
    );

    // Saving keeps it under a name the rider chooses. The quote card sits
    // behind the book bar at the bottom of the small test viewport, so the
    // list is dragged clear before tapping.
    await tester.tap(find.text('Save as place'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), 'Mum');
    await tester.tap(find.text('Save'));
    await tester.pumpAndSettle();
    expect(core.requests, contains('POST /v1/places'));
    expect(
      core.bodies.any(
        (b) => _deepEquals(b, const {
          'name': 'Mum',
          'lat': -1.29,
          'lng': 36.86,
          'stageId': 'stage_2',
        }),
      ),
      isTrue,
    );
    expect(find.text('Mum'), findsOneWidget);
  });

  testWidgets('the receipt drawer pages through history and rates from a row', (
    tester,
  ) async {
    final core = ScriptedCore({
      ..._signInScripts(),
      'GET /v1/trips': [
        {
          'trips': [
            _historyRow('trip_a', 'Kilimani'),
            _historyRow('trip_b', 'Westlands'),
          ],
          'nextBefore': '2026-12-27T08:00:00.000Z',
        },
        {
          'trips': [_historyRow('trip_c', 'Karen', stars: 5)],
          'nextBefore': null,
        },
      ],
      'POST /v1/trips/trip_a/rating': [
        {'ratingId': 'rating_a', 'direction': 'passenger_to_driver'},
      ],
    });
    await _pumpApp(tester, core);

    await tester.tap(find.byTooltip('Your trips'));
    await tester.pumpAndSettle();
    expect(find.text('Your trips'), findsOneWidget);
    expect(find.text('Kilimani'), findsOneWidget);
    expect(find.text('Westlands'), findsOneWidget);
    // Only the first page so far.
    expect(find.text('Karen'), findsNothing);

    await tester.tap(find.text('Show more'));
    await tester.pumpAndSettle();
    expect(find.text('Karen'), findsOneWidget);
    expect(find.text('★★★★★'), findsOneWidget);
    expect(find.text('Rate this ride'), findsNWidgets(2));

    // Rate right from the drawer: the row keeps its stars without a refetch.
    await tester.tap(find.text('Rate this ride').first);
    await tester.pumpAndSettle();
    await tester.tap(find.byTooltip('4 stars'));
    await tester.pump();
    await tester.tap(find.text('Knows Route'));
    await tester.pump();
    await tester.tap(find.text('Send rating'));
    await tester.pumpAndSettle();
    expect(core.requests, contains('POST /v1/trips/trip_a/rating'));
    expect(find.text('★★★★'), findsOneWidget);
    expect(find.text('Rate this ride'), findsOneWidget);
  });

  testWidgets('pays with M-Pesa after the ride, honestly pending until paid', (
    tester,
  ) async {
    final core = ScriptedCore({
      ..._signInScripts(),
      'POST /v1/quotes': [_quoteBody()],
      'POST /v1/trips': [
        {..._tripOf('SEARCHING'), 'pin': '1234', 'paymentMethod': 'mpesa'},
      ],
      'GET /v1/trips/trip_booked01': [_tripOf('SEARCHING')],
      'GET /v1/trips/trip_booked01/rating': [
        {
          'tripId': 'trip_booked01',
          'status': 'COMPLETED',
          'rateable': true,
          'passengerToDriver': null,
          'driverToPassenger': null,
        },
      ],
      'POST /v1/trips/trip_booked01/pay': [
        {
          'intentId': 'pay_abc',
          'amountMinor': 152500,
          'currency': 'KES',
          'status': 'pending',
        },
      ],
    });
    await _pumpApp(tester, core);

    // Choose the destination, then M-Pesa as the way to pay.
    await tester.tap(find.text('CBD'));
    await tester.pumpAndSettle();
    await tester.tap(find.text('M-Pesa'));
    await tester.pumpAndSettle();
    expect(
      find.text('M-Pesa after the ride — you will confirm it in the app.'),
      findsOneWidget,
    );
    await tester.tap(find.textContaining('Book'));
    await tester.pumpAndSettle();
    expect(find.text('Looking for your driver'), findsOneWidget);

    // The ride completes and the pay offer replaces nothing: Done waits beside it.
    core.scripts['GET /v1/trips/trip_booked01'] = List<Object>.filled(4, {
      ..._tripOf('COMPLETED'),
      'driverId': 'user_driver',
      'finalBreakdown': {'totalMinor': 152500},
      'paymentMethod': 'mpesa',
    }, growable: true);
    await _pumpUntil(tester, find.text('Arrived. Asante!'));
    expect(find.text('Pay with M-Pesa'), findsOneWidget);
    expect(find.text('Waiting for M-Pesa…'), findsNothing);

    // Pay: the intent goes out, the pending state is honest, never "paid".
    await tester.tap(find.text('Pay with M-Pesa'));
    core.scripts['GET /v1/trips/trip_booked01'] = List<Object>.filled(4, {
      ..._tripOf('COMPLETED'),
      'driverId': 'user_driver',
      'finalBreakdown': {'totalMinor': 152500},
      'paymentMethod': 'mpesa',
      'paymentState': 'pending',
    }, growable: true);
    await _pumpUntil(
      tester,
      find.text('M-Pesa sent — waiting for confirmation.'),
    );
    expect(core.requests, contains('POST /v1/trips/trip_booked01/pay'));
    expect(find.text('Waiting for M-Pesa…'), findsOneWidget);

    // The poll brings the confirmation: paid, and the button is gone.
    core.scripts['GET /v1/trips/trip_booked01'] = List<Object>.filled(4, {
      ..._tripOf('COMPLETED'),
      'driverId': 'user_driver',
      'finalBreakdown': {'totalMinor': 152500},
      'paymentMethod': 'mpesa',
      'paymentState': 'paid',
    }, growable: true);
    await _pumpUntil(tester, find.text('Paid by M-Pesa. Asante!'));
    expect(find.text('Pay with M-Pesa'), findsNothing);
    expect(find.text('Paid ✓'), findsOneWidget);
  });

  testWidgets('an invited pilot passenger joins with their code', (
    tester,
  ) async {
    final core = ScriptedCore({
      'POST /v1/auth/otp/request': [
        {
          'status': 403,
          'body': {
            'error': {
              'code': 'INVITE_REQUIRED',
              'message': 'Njia is invite-only for now. Enter your invite code to join.',
            },
            'status': 403,
          },
        },
        {'expiresInSeconds': 300, 'retryAfterSeconds': 30},
      ],
      'POST /v1/auth/otp/verify': [
        {
          'user': {
            'id': 'user_pax',
            'phone': '+254712345678',
            'role': 'passenger',
          },
          'accessToken': 'at',
          'refreshToken': 'rt',
        },
      ],
      'GET /v1/stages': [_stages],
      'GET /v1/places': [[]],
    });
    // This test drives the sign-in itself: the first request is the gate.
    SharedPreferences.setMockInitialValues({});
    await tester.pumpWidget(
      NjiaPassengerApp(
        hour: 14,
        coreUrl: 'http://core.test',
        httpClient: core.client,
      ),
    );
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(TextField).first, '0712345678');
    await tester.tap(find.text('Send code'));
    await tester.pumpAndSettle();

    // The pilot's gate: the honest message, and the field appears.
    expect(find.textContaining('invite-only'), findsOneWidget);
    expect(find.text('Invite code'), findsOneWidget);

    // The code goes along; the request goes out again and the gate opens.
    await tester.enterText(find.byType(TextField).last, 'WESTLANDS-2027');
    await tester.tap(find.text('Send code'));
    await tester.pumpAndSettle();
    expect(find.text('4-digit code'), findsOneWidget);
    expect(core.bodies.any((b) => b['inviteCode'] == 'WESTLANDS-2027'), isTrue);
    expect(
      core.requests.where((r) => r == 'POST /v1/auth/otp/request'),
      hasLength(2),
    );
  });

  testWidgets('the SOS cap arms only after a three-second hold', (
    tester,
  ) async {
    final core = ScriptedCore({
      ..._signInScripts(),
      'POST /v1/quotes': [_quoteBody()],
      'POST /v1/trips': [
        {..._tripOf('SEARCHING'), 'pin': '1234'},
      ],
      'GET /v1/trips/trip_booked01': [_tripOf('SEARCHING')],
      'POST /v1/trips/trip_booked01/sos': [
        {
          'incidentId': 'inc_1',
          'tripId': 'trip_booked01',
          'trigger': 'passenger_sos',
          'status': 'open',
        },
      ],
    });
    await _pumpApp(tester, core);

    await tester.tap(find.text('CBD'));
    await tester.pumpAndSettle();
    await tester.tap(find.textContaining('Book'));
    await tester.pumpAndSettle();
    core.scripts['GET /v1/trips/trip_booked01'] = List<Object>.filled(3, {
      ..._tripOf('DRIVER_ASSIGNED'),
      'driverId': 'user_driver',
    }, growable: true);
    await _pumpUntil(tester, find.text('Driver found'));

    // The cap is there on a live trip, and honest about what it does.
    expect(find.textContaining('Hold 3 seconds'), findsOneWidget);

    // A short press does nothing — a bump in the car sends nobody anywhere.
    final center = tester.getCenter(find.textContaining('Hold 3 seconds'));
    var gesture = await tester.startGesture(center);
    await gesture.up();
    await tester.pumpAndSettle();
    expect(core.requests, isNot(contains('POST /v1/trips/trip_booked01/sos')));

    // Held to the end: the response centre is told, once.
    gesture = await tester.startGesture(center);
    await tester.pump(const Duration(milliseconds: 600));
    await tester.pump(const Duration(seconds: 3));
    await gesture.up();
    await tester.pumpAndSettle();
    expect(core.requests, contains('POST /v1/trips/trip_booked01/sos'));
    expect(
      find.textContaining('The response centre has your trip details.'),
      findsOneWidget,
    );

    // A second full hold joins the open alert; the UI stays calm.
    gesture = await tester.startGesture(center);
    await tester.pump(const Duration(milliseconds: 600));
    await tester.pump(const Duration(seconds: 3));
    await gesture.up();
    await tester.pumpAndSettle();
    expect(
      core.requests.where((r) => r == 'POST /v1/trips/trip_booked01/sos'),
      hasLength(2),
    );
  });

  testWidgets('the receipt explains a changed fare line by line', (
    tester,
  ) async {
    final core = ScriptedCore({
      ..._signInScripts(),
      'POST /v1/quotes': [_quoteBody()],
      'POST /v1/trips': [
        {..._tripOf('SEARCHING'), 'pin': '1234'},
      ],
      'GET /v1/trips/trip_booked01': List<Object>.filled(4, {
        ..._tripOf('COMPLETED'),
        'driverId': 'user_driver',
        'finalBreakdown': {'totalMinor': 187500},
        'fareChange': {
          'quotedMinor': 150000,
          'actualMinor': 187500,
          'deltaMinor': 37500,
          'requiresExplanation': true,
          'lines': [
            {
              'code': 'BASE',
              'label': 'Base fare',
              'quotedMinor': 30000,
              'actualMinor': 30000,
              'deltaMinor': 0,
            },
            {
              'code': 'DISTANCE',
              'label': 'Distance · 12 km',
              'quotedMinor': 120000,
              'actualMinor': 157500,
              'deltaMinor': 37500,
            },
          ],
        },
      }, growable: true),
    });
    await _pumpApp(tester, core);

    await tester.tap(find.text('CBD'));
    await tester.pumpAndSettle();
    await tester.tap(find.textContaining('Book'));
    await tester.pumpAndSettle();
    await _pumpUntil(tester, find.text('Arrived. Asante!'));

    // The fare-lock promise, kept after the ride.
    expect(find.text('Why your fare changed'), findsOneWidget);
    expect(find.textContaining('You were quoted'), findsOneWidget);
    expect(find.text('Distance · 12 km'), findsOneWidget);
    expect(find.text('+KSh 375'), findsOneWidget);
  });
}
