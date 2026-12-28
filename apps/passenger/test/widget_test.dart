import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:njia_passenger/main.dart';
import 'package:njia_ui_kit/njia_ui_kit.dart';

void main() {
  testWidgets('asks "Wapi?" and draws the ribbon in the mood of the hour', (
    tester,
  ) async {
    await tester.pumpWidget(const NjiaPassengerApp(hour: 14));
    await tester.pumpAndSettle();

    expect(find.text('Wapi?'), findsOneWidget);
    expect(find.text('Day'), findsOneWidget);
    expect(find.byType(Ribbon), findsOneWidget);
    expect(
      tester.widget<Ribbon>(find.byType(Ribbon)).color,
      Wayline.themeMochanaRibbon,
    );
    expect(
      Theme.of(tester.element(find.byType(HomeScreen))).brightness,
      Brightness.light,
    );
  });

  testWidgets('is in the night mood at 22:00', (tester) async {
    await tester.pumpWidget(const NjiaPassengerApp(hour: 22));
    await tester.pumpAndSettle();

    final context = tester.element(find.byType(HomeScreen));
    expect(Theme.of(context).brightness, Brightness.dark);
    expect(Theme.of(context).colorScheme.surface, Wayline.colorSurfaceNight);
    expect(
      tester.widget<Ribbon>(find.byType(Ribbon)).color,
      Wayline.themeUsikuRibbon,
    );
    expect(find.text('Night'), findsOneWidget);
  });

  testWidgets('follows the clock when no hour is given', (tester) async {
    await tester.pumpWidget(const NjiaPassengerApp());
    await tester.pumpAndSettle();

    final mood = moodForHour(DateTime.now().hour);
    final expected = switch (mood) {
      NjiaMood.sahabu || NjiaMood.mochana => Brightness.light,
      NjiaMood.jioni || NjiaMood.usiku => Brightness.dark,
    };
    expect(
      Theme.of(tester.element(find.byType(HomeScreen))).brightness,
      expected,
    );
  });

  testWidgets('keeps its layout on a phone at double text size', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(360, 640);
    tester.view.devicePixelRatio = 1;
    tester.platformDispatcher.textScaleFactorTestValue = 2;
    addTearDown(tester.view.reset);
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);

    await tester.pumpWidget(const NjiaPassengerApp(hour: 7));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(find.text('Dawn'), findsOneWidget);
    expect(find.text('Day'), findsNothing);

    // The brand scales down next to the chip instead of running off screen.
    final brand = tester.getRect(find.text('Njia'));
    expect(brand.left, Wayline.spaceLg);
    expect(brand.right, lessThanOrEqualTo(360 - Wayline.spaceLg));
    expect(brand.width, greaterThan(0));
  });
}
