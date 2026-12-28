import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:njia_driver/main.dart';
import 'package:njia_ui_kit/njia_ui_kit.dart';

void main() {
  testWidgets('shows take-home first and a big control', (tester) async {
    await tester.pumpWidget(const NjiaDriverApp(hour: 9));
    await tester.pumpAndSettle();

    expect(find.text('Unachukua'), findsOneWidget);
    expect(find.text('KSh 2,340'), findsOneWidget);
    expect(find.byType(FilledButton), findsOneWidget);
    final size = tester.getSize(find.byType(FilledButton));
    expect(size.height, greaterThanOrEqualTo(Wayline.layoutDriverButton));
    // Glanceable: the label respects the driver minimum text size.
    final label = DefaultTextStyle.of(tester.element(find.text('Go offline')))
        .style;
    expect(
      label.fontSize,
      greaterThanOrEqualTo(Wayline.typographyDriverMinBody),
    );
  });

  testWidgets('the net figure and the ribbon follow the mood', (tester) async {
    await tester.pumpWidget(const NjiaDriverApp(hour: 21));
    await tester.pumpAndSettle();

    final context = tester.element(find.byType(DashboardScreen));
    expect(Theme.of(context).brightness, Brightness.dark);
    expect(Theme.of(context).colorScheme.surface, Wayline.colorSurfaceNight);
    expect(
      tester.widget<Text>(find.text('KSh 2,340')).style?.color,
      Wayline.themeUsikuRibbon,
    );
    expect(
      tester.widget<Ribbon>(find.byType(Ribbon)).color,
      Wayline.themeUsikuRibbon,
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

    await tester.pumpWidget(const NjiaDriverApp(hour: 18));
    await tester.pumpAndSettle();
    expect(tester.takeException(), isNull);
    expect(find.text('KSh 2,340'), findsOneWidget);

    // The figure shrinks to fit instead of being clipped or wrapped. It is
    // scaled by a transform, so measure the painted rect, not the layout box.
    final figure = tester.getRect(find.text('KSh 2,340'));
    expect(figure.width, lessThanOrEqualTo(360 - Wayline.spaceLg * 2));
    expect(figure.width, greaterThan(0));
    final button = tester.getSize(find.byType(FilledButton));
    expect(button.height, greaterThanOrEqualTo(Wayline.layoutDriverButton));
  });
}
