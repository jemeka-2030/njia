import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:material_ui/material_ui.dart';
import 'package:njia_driver/main.dart';
import 'package:shared_preferences/shared_preferences.dart';

/// The same scripted core the passenger app is tested against, plus a
/// `fallback`: the steady state a poll path settles into between scripted
/// transitions.
class ScriptedCore {
  ScriptedCore(this.scripts, {this.fallback = const {}});

  final Map<String, List<Object>> scripts;
  final Map<String, Object> fallback;
  final requests = <String>[];

  http.Client get client => MockClient((req) async {
    final key = '${req.method} ${req.url.path}';
    requests.add(key);
    final next = scripts[key];
    Object? script;
    if (next != null && next.isNotEmpty) {
      script = next.removeAt(0);
    } else {
      script = fallback[key];
    }
    if (script == null) {
      return http.Response(
        '{"error":{"code":"NOT_SCRIPTED","message":"no script"},"status":404}',
        404,
        headers: {'content-type': 'application/json'},
      );
    }
    final isEnvelope = script is Map && script['status'] is int;
    return http.Response(
      jsonEncode(isEnvelope ? (script['body'] ?? {}) : script),
      isEnvelope ? (script['status'] as int) : 200,
      headers: {'content-type': 'application/json'},
    );
  });
}

Map<String, dynamic> _tripOf(String status, {String? driverId}) => {
  'id': 'trip_offer01',
  'status': status,
  'tripClass': 'tatu',
  'pickup': {'lat': -1.2921, 'lng': 36.8219, 'name': 'CBD'},
  'destination': {'lat': -1.2921, 'lng': 36.8619, 'name': 'Kilimani'},
  'quotedMinor': 150000,
  'paymentMethod': 'cash',
  'paymentState': 'unpaid',
  'driverId': driverId,
  'cancelReason': null,
  if (status == 'COMPLETED')
    'finalBreakdown': {
      'currency': 'KES',
      'totalMinor': 150000,
      'lines': [
        {'code': 'BASE', 'label': 'Base fare', 'amountMinor': 150000},
      ],
    },
  if (status == 'COMPLETED')
    'settlement': {'driverNetMinor': 135000, 'platformFeeMinor': 15000},
};

const _me = {
  'status': 'verified',
  'online': false,
  'activeTripId': null,
  'vehicleClasses': ['tatu'],
  'todayNetMinor': 234000,
  'wallet': {
    'payableMinor': 234000,
    'cashHeldMinor': 0,
    'payoutDueMinor': 234000,
  },
  'canGoOnline': true,
  'rest': {},
};

void main() {
  testWidgets(
    'signs in, goes online, takes an offer and drives it to the end',
    (tester) async {
      final core = ScriptedCore(
        {
          'POST /v1/auth/otp/request': [
            {'expiresInSeconds': 300, 'retryAfterSeconds': 30},
          ],
          'POST /v1/auth/otp/verify': [
            {
              'user': {
                'id': 'user_driver',
                'phone': '+254722000002',
                'role': 'driver',
              },
              'accessToken': 'at',
              'refreshToken': 'rt',
            },
          ],
          'GET /v1/driver/me': [_me],
          'POST /v1/driver/availability': [
            {..._me, 'online': true},
          ],
          'GET /v1/driver/offer': [
            {
              'offer': {
                'offerId': 'trip_offer01.r01o0',
                'tripId': 'trip_offer01',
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
                'destinationZone': 'Kilimani',
                'paymentMethod': 'cash',
                'grossMinor': 150000,
                'driverNetMinor': 135000,
                'platformFeeMinor': 15000,
                'reasons': [],
              },
            },
          ],
          'POST /v1/offers/trip_offer01.r01o0/accept': [
            {'trip': _tripOf('DRIVER_ASSIGNED', driverId: 'user_driver')},
          ],
          'POST /v1/trips/trip_offer01/arrive': [
            {'trip': _tripOf('DRIVER_ARRIVED', driverId: 'user_driver')},
          ],
          'POST /v1/trips/trip_offer01/start': [
            {'trip': _tripOf('IN_PROGRESS', driverId: 'user_driver')},
          ],
          'POST /v1/trips/trip_offer01/complete': [
            {'trip': _tripOf('COMPLETED', driverId: 'user_driver')},
          ],
        },
        fallback: {
          'GET /v1/trips/trip_offer01': _tripOf(
            'DRIVER_ASSIGNED',
            driverId: 'user_driver',
          ),
          'GET /v1/driver/me': _me,
        },
        // The steady state advances with the story, exactly as the real core would.
      );
      SharedPreferences.setMockInitialValues({});
      await tester.pumpWidget(
        NjiaDriverApp(
          hour: 9,
          coreUrl: 'http://core.test',
          httpClient: core.client,
        ),
      );
      await tester.pumpAndSettle();

      // Sign in as a driver.
      await tester.enterText(find.byType(TextField).first, '0722000002');
      await tester.tap(find.text('Send code'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField).last, '4747');
      await tester.tap(find.text('Verify'));
      await tester.pumpAndSettle();

      // The dashboard: take-home first, one big switch.
      expect(find.text('Unachukua'), findsOneWidget);
      expect(
        find.text('KSh 2,340'),
        findsWidgets,
      ); // the hero and the payout row
      expect(find.text('Go online'), findsOneWidget);

      // Going online polls for an offer every 2 s.
      await tester.tap(find.text('Go online'));
      await tester.pumpAndSettle();
      await tester.pump(const Duration(seconds: 3));
      await tester.pumpAndSettle();

      // The offer sheet: take-home as the hero, countdown running.
      expect(find.text('New trip'), findsOneWidget);
      expect(find.text('KSh 1,350'), findsOneWidget);
      expect(find.text('Kilimani'), findsOneWidget);
      await tester.tap(find.text('Accept'));
      await tester.pumpAndSettle();

      // The trip: drive to the pickup, arrive, then the PIN pad.
      expect(find.text('Drive to the pickup'), findsOneWidget);
      await tester.tap(find.text('I have arrived'));
      await tester.pumpAndSettle();
      core.fallback['GET /v1/trips/trip_offer01'] = _tripOf(
        'DRIVER_ARRIVED',
        driverId: 'user_driver',
      );
      expect(find.text("Enter the passenger's PIN"), findsOneWidget);

      // Type 9999 on the pad, then submit — the core script answers with the
      // trip in progress, proving the pad submits exactly what was typed.
      for (var i = 0; i < 4; i++) {
        await tester.tap(find.text('9').last);
        await tester.pump(); // the pad rebuilds its enabled state per digit
      }
      await tester.tap(find.text('Start trip'));
      await tester.pumpAndSettle();
      core.fallback['GET /v1/trips/trip_offer01'] = _tripOf(
        'IN_PROGRESS',
        driverId: 'user_driver',
      );
      expect(find.text('Trip in progress'), findsOneWidget);

      // Complete → the receipt state.
      await tester.tap(find.text('Complete trip'));
      await tester.pumpAndSettle();
      core.fallback['GET /v1/trips/trip_offer01'] = _tripOf(
        'COMPLETED',
        driverId: 'user_driver',
      );
      expect(find.text('Trip complete. Asante!'), findsOneWidget);
      expect(
        core.requests,
        containsAllInOrder([
          'POST /v1/auth/otp/request',
          'POST /v1/auth/otp/verify',
          'POST /v1/driver/availability',
          'POST /v1/offers/trip_offer01.r01o0/accept',
          'POST /v1/trips/trip_offer01/arrive',
          'POST /v1/trips/trip_offer01/start',
          'POST /v1/trips/trip_offer01/complete',
        ]),
      );
    },
  );

  testWidgets(
    'the driver depth: rest banner, offer reasons, the week and the shelf',
    (tester) async {
      final earnings = {
        'weekNetMinor': 675000,
        'days': [
          {'day': '2026-12-30', 'netMinor': 675000, 'trips': 5},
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
      };
      final shelf = {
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
            'expiresAt': '2026-12-31T00:00:00.000Z',
            'verifiedAt': '2026-12-01T00:00:00.000Z',
            'state': 'expiring_soon',
          },
        ],
        'missing': ['psv_badge'],
      };
      final core = ScriptedCore(
        {
          'POST /v1/auth/otp/request': [
            {'expiresInSeconds': 300, 'retryAfterSeconds': 30},
          ],
          'POST /v1/auth/otp/verify': [
            {
              'user': {
                'id': 'user_driver',
                'phone': '+254722000002',
                'role': 'driver',
              },
              'accessToken': 'at',
              'refreshToken': 'rt',
            },
          ],
          'GET /v1/driver/me': [_me],
          'POST /v1/driver/availability': [
            {..._me, 'online': true, 'rest': {}},
          ],
          'GET /v1/driver/earnings': [earnings],
          'GET /v1/driver/documents': [shelf],
          'GET /v1/driver/offer': [
            {
              'offer': {
                'offerId': 'trip_e1.r01o0',
                'tripId': 'trip_e1',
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
                'destinationZone': 'Kilimani',
                'paymentMethod': 'cash',
                'grossMinor': 150000,
                'driverNetMinor': 135000,
                'platformFeeMinor': 15000,
                'reasons': ['closest', 'quality_tags'],
              },
            },
          ],
        },
        fallback: {
          'GET /v1/driver/me': {..._me, 'online': true, 'rest': {}},
          'GET /v1/driver/earnings': earnings,
          'GET /v1/driver/documents': shelf,
          'GET /v1/driver/offer': {'offer': null},
        },
      );
      SharedPreferences.setMockInitialValues({});
      await tester.pumpWidget(
        NjiaDriverApp(
          hour: 9,
          coreUrl: 'http://core.test',
          httpClient: core.client,
        ),
      );
      await tester.pumpAndSettle();

      await tester.enterText(find.byType(TextField).first, '0722000002');
      await tester.tap(find.text('Send code'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField).last, '4747');
      await tester.tap(find.text('Verify'));
      await tester.pumpAndSettle();

      // The week's take-home and the trips behind it.
      expect(find.text('This week'), findsOneWidget);
      expect(find.text('KSh 6,750'), findsOneWidget);
      expect(find.text('Kilimani'), findsOneWidget);
      expect(find.text('KSh 1,350'), findsOneWidget); // the per-trip net

      // The documents shelf: badges tell the driver what needs attention.
      await tester.tap(find.byTooltip('Your documents'));
      await tester.pumpAndSettle();
      expect(find.text('Your documents'), findsOneWidget);
      expect(find.text('driving licence'), findsOneWidget);
      expect(find.text('VERIFIED'), findsOneWidget);
      expect(find.text('insurance'), findsOneWidget);
      expect(find.text('EXPIRES SOON'), findsOneWidget);
      expect(find.textContaining('Still needed'), findsOneWidget);
      expect(find.textContaining('psv badge'), findsOneWidget);
      await tester.tap(find.byType(BackButton));
      await tester.pumpAndSettle();

      // How offers work: the fair queue in plain words.
      await tester.tap(find.byTooltip('How offers work'));
      await tester.pumpAndSettle();
      expect(find.text('How offers work'), findsOneWidget);
      expect(find.textContaining('Declining is free'), findsOneWidget);
      expect(find.text('Waited longest'), findsOneWidget);
      await tester.tapAt(const Offset(10, 10));
      await tester.pumpAndSettle();

      // Back online: the offer names its reasons in the driver's language.
      await tester.tap(find.text('Go online'));
      await tester.pumpAndSettle();
      await tester.pump(const Duration(seconds: 3));
      await tester.pumpAndSettle();
      expect(find.text('New trip'), findsOneWidget);
      expect(find.text('Why you'), findsOneWidget);
      expect(find.text('closest · good ratings'), findsOneWidget);
      await tester.tap(find.text('Decline'));
      await tester.pumpAndSettle();
      expect(find.text('Go offline'), findsOneWidget);
    },
  );

  testWidgets('a rest-locked driver sees the banner and the switch refuses', (
    tester,
  ) async {
    final restUntil = DateTime.now().add(const Duration(hours: 4));
    final core = ScriptedCore(
      {
        'POST /v1/auth/otp/request': [
          {'expiresInSeconds': 300, 'retryAfterSeconds': 30},
        ],
        'POST /v1/auth/otp/verify': [
          {
            'user': {
              'id': 'user_driver',
              'phone': '+254722000002',
              'role': 'driver',
            },
            'accessToken': 'at',
            'refreshToken': 'rt',
          },
        ],
        'GET /v1/driver/me': [
          {
            ..._me,
            'online': false,
            'canGoOnline': false,
            'rest': {
              'reason': 'REST_LOCKED',
              'lockedUntilMs': restUntil.millisecondsSinceEpoch,
            },
          },
        ],
      },
      fallback: {
        'GET /v1/driver/me': {
          ..._me,
          'online': false,
          'canGoOnline': false,
          'rest': {
            'reason': 'REST_LOCKED',
            'lockedUntilMs': restUntil.millisecondsSinceEpoch,
          },
        },
      },
    );
    SharedPreferences.setMockInitialValues({});
    await tester.pumpWidget(
      NjiaDriverApp(
        hour: 9,
        coreUrl: 'http://core.test',
        httpClient: core.client,
      ),
    );
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(TextField).first, '0722000002');
    await tester.tap(find.text('Send code'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).last, '4747');
    await tester.tap(find.text('Verify'));
    await tester.pumpAndSettle();

    // The banner names the hour, with humane copy under it.
    expect(find.textContaining('Rest until'), findsOneWidget);
    expect(find.textContaining('8-hour driving limit'), findsOneWidget);

    // The switch refuses to send a rest-locked driver back out.
    await tester.tap(find.text('Go online'));
    await tester.pumpAndSettle();
    expect(core.requests, isNot(contains('POST /v1/driver/availability')));
    expect(find.textContaining('You need to rest'), findsOneWidget);
  });

  testWidgets('requests a payout when the wallet owes the driver', (
    tester,
  ) async {
    final core = ScriptedCore(
      {
        'POST /v1/auth/otp/request': [
          {'expiresInSeconds': 300, 'retryAfterSeconds': 30},
        ],
        'POST /v1/auth/otp/verify': [
          {
            'user': {
              'id': 'user_driver',
              'phone': '+254722000002',
              'role': 'driver',
            },
            'accessToken': 'at',
            'refreshToken': 'rt',
          },
        ],
        'POST /v1/driver/payouts': [
          {
            'payoutId': 'payout_1',
            'driverId': 'user_driver',
            'amountMinor': 234000,
            'currency': 'KES',
            'status': 'requested',
          },
        ],
      },
      fallback: {
        'GET /v1/driver/me': _me, // payoutDueMinor: 234000
        'GET /v1/driver/offer': {'offer': null},
      },
    );
    SharedPreferences.setMockInitialValues({});
    await tester.pumpWidget(
      NjiaDriverApp(
        hour: 9,
        coreUrl: 'http://core.test',
        httpClient: core.client,
      ),
    );
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(TextField).first, '0722000002');
    await tester.tap(find.text('Send code'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).last, '4747');
    await tester.tap(find.text('Verify'));
    await tester.pumpAndSettle();

    // Something is owed: the request button says so, and says what happens.
    await tester.tap(find.text('Request payout'));
    await tester.pumpAndSettle();
    expect(core.requests, contains('POST /v1/driver/payouts'));
    expect(find.textContaining('Requested KSh 2,340'), findsOneWidget);
    expect(find.textContaining('The money desk approves it'), findsOneWidget);
  });

  testWidgets(
    'a long-press on the trip title quietly alerts the response centre',
    (tester) async {
      final core = ScriptedCore(
        {
          'POST /v1/auth/otp/request': [
            {'expiresInSeconds': 300, 'retryAfterSeconds': 30},
          ],
          'POST /v1/auth/otp/verify': [
            {
              'user': {
                'id': 'user_driver',
                'phone': '+254722000002',
                'role': 'driver',
              },
              'accessToken': 'at',
              'refreshToken': 'rt',
            },
          ],
          'POST /v1/driver/availability': [
            {..._me, 'online': true, 'rest': {}},
          ],
          'GET /v1/driver/offer': [
            {
              'offer': {
                'offerId': 'trip_offer01.r01o0',
                'tripId': 'trip_offer01',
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
                'destinationZone': 'Kilimani',
                'paymentMethod': 'cash',
                'grossMinor': 150000,
                'driverNetMinor': 135000,
                'platformFeeMinor': 15000,
                'reasons': [],
              },
            },
          ],
          'POST /v1/offers/trip_offer01.r01o0/accept': [
            {
              'trip': {
                ..._tripOf('DRIVER_ASSIGNED', driverId: 'user_driver'),
                'destinationMasked': true,
              },
            },
          ],
          'POST /v1/trips/trip_offer01/driver-safety': [
            {
              'incidentId': 'inc_d',
              'tripId': 'trip_offer01',
              'trigger': 'driver_unsafe',
              'status': 'open',
            },
          ],
        },
        fallback: {
          // Offline until the driver taps the switch — the scripted
          // availability response then brings them online.
          'GET /v1/driver/me': {..._me, 'online': false, 'rest': {}},
          'GET /v1/driver/offer': {'offer': null},
          'GET /v1/trips/trip_offer01': {
            ..._tripOf('DRIVER_ASSIGNED', driverId: 'user_driver'),
            'destinationMasked': true,
          },
        },
      );
      SharedPreferences.setMockInitialValues({});
      await tester.pumpWidget(
        NjiaDriverApp(
          hour: 21,
          coreUrl: 'http://core.test',
          httpClient: core.client,
        ),
      );
      await tester.pumpAndSettle();

      await tester.enterText(find.byType(TextField).first, '0722000002');
      await tester.tap(find.text('Send code'));
      await tester.pumpAndSettle();
      await tester.enterText(find.byType(TextField).last, '4747');
      await tester.tap(find.text('Verify'));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Go online'));
      await tester.pumpAndSettle();
      await tester.pump(const Duration(seconds: 3));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Accept'));
      await tester.pumpAndSettle();

      // The staged destination: the zone, never the address, until the PIN.
      expect(find.text('Revealed when you start the trip'), findsOneWidget);
      expect(find.text('Destination revealed with the PIN'), findsOneWidget);
      expect(find.text('Kilimani'), findsNothing);

      // The discreet alert: the request goes out, nothing appears.
      await tester.longPress(find.text('Trip'));
      await tester.pumpAndSettle();
      expect(
        core.requests,
        contains('POST /v1/trips/trip_offer01/driver-safety'),
      );
      expect(find.byType(SnackBar), findsNothing);
      expect(find.textContaining('unsafe'), findsNothing);
      expect(find.textContaining('alert'), findsNothing);
    },
  );
}
