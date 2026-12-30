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

  http.Client get client => MockClient((req) async {
    final key = '${req.method} ${req.url.path}';
    requests.add(key);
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

void main() {
  testWidgets('signs in, prices a ride and books it end to end', (
    tester,
  ) async {
    final core = ScriptedCore({
      'POST /v1/auth/otp/request': [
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
                'label': 'Distance · 5 km',
                'amountMinor': 120000,
              },
            ],
          },
        },
      ],
      'POST /v1/trips': [
        {..._tripOf('SEARCHING'), 'pin': '1234'},
      ],
      'GET /v1/trips/trip_booked01': [_tripOf('SEARCHING')],
      // The poll delivers the assignment a moment later.
    });
    SharedPreferences.setMockInitialValues({});
    await tester.pumpWidget(
      NjiaPassengerApp(
        hour: 14,
        coreUrl: 'http://core.test',
        httpClient: core.client,
      ),
    );
    await tester.pumpAndSettle();

    // Sign-in: phone, then the code.
    expect(find.text('Send code'), findsOneWidget);
    await tester.enterText(find.byType(TextField).first, '0712345678');
    await tester.tap(find.text('Send code'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField).last, '4747');
    await tester.tap(find.text('Verify'));
    await tester.pumpAndSettle();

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
    await tester.pump(const Duration(seconds: 6));
    await tester.pumpAndSettle();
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
  });
}
