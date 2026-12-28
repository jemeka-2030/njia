import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:njia_ui_kit/njia_ui_kit.dart';
import 'package:njia_passenger/main.dart';

void main() {
  testWidgets('asks "Wapi?" and draws the ribbon', (tester) async {
    await tester.pumpWidget(const NjiaPassengerApp(hour: 14));
    await tester.pumpAndSettle();
    expect(find.text('Wapi?'), findsOneWidget);
    expect(find.byType(Ribbon), findsOneWidget);
    expect(Theme.of(tester.element(find.byType(HomeScreen))).brightness, Brightness.light);
  });

  testWidgets('is in the night mood at 22:00', (tester) async {
    await tester.pumpWidget(const NjiaPassengerApp(hour: 22));
    await tester.pumpAndSettle();
    expect(Theme.of(tester.element(find.byType(HomeScreen))).brightness, Brightness.dark);
    expect(Theme.of(tester.element(find.byType(HomeScreen))).colorScheme.surface, Wayline.colorSurfaceNight);
  });
}
