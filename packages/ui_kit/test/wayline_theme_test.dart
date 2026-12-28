import 'dart:math' as math;

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:njia_ui_kit/njia_ui_kit.dart';

double _luminance(Color color) {
  final lin = [color.r, color.g, color.b].map((v) => v <= 0.03928 ? v / 12.92 : math.pow((v + 0.055) / 1.055, 2.4).toDouble()).toList();
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

double _contrast(Color a, Color b) {
  final la = _luminance(a);
  final lb = _luminance(b);
  return (math.max(la, lb) + 0.05) / (math.min(la, lb) + 0.05);
}

void main() {
  group('moods follow the Nairobi clock', () {
    test('05–08 dawn, 08–17 day, 17–20 dusk, 20–05 night', () {
      expect(moodForHour(5), NjiaMood.sahabu);
      expect(moodForHour(7), NjiaMood.sahabu);
      expect(moodForHour(8), NjiaMood.mochana);
      expect(moodForHour(16), NjiaMood.mochana);
      expect(moodForHour(17), NjiaMood.jioni);
      expect(moodForHour(19), NjiaMood.jioni);
      expect(moodForHour(20), NjiaMood.usiku);
      expect(moodForHour(23), NjiaMood.usiku);
      expect(moodForHour(0), NjiaMood.usiku);
      expect(moodForHour(4), NjiaMood.usiku);
    });
  });

  group('the Dart palette is the token palette', () {
    test('colours match the generated constants', () {
      expect(paletteFor(NjiaMood.mochana).surface, Wayline.colorSurfacePaper);
      expect(paletteFor(NjiaMood.mochana).ribbon, Wayline.colorRibbonLake);
      expect(paletteFor(NjiaMood.sahabu).surface, Wayline.colorSurfacePaperWarm);
      expect(paletteFor(NjiaMood.jioni).surface, Wayline.colorSurfaceDuskWarm);
      expect(paletteFor(NjiaMood.usiku).surface, Wayline.colorSurfaceNight);
      expect(paletteFor(NjiaMood.usiku).ribbon, Wayline.colorRibbonGlow);
    });

    test('every mood meets WCAG AA for text on its surfaces', () {
      for (final mood in NjiaMood.values) {
        final p = paletteFor(mood);
        expect(_contrast(p.text, p.surface), greaterThanOrEqualTo(4.5), reason: '$mood text');
        expect(_contrast(p.text, p.elevated), greaterThanOrEqualTo(4.5), reason: '$mood elevated text');
        expect(_contrast(p.textSecondary, p.surface), greaterThanOrEqualTo(4.5), reason: '$mood secondary');
        expect(_contrast(p.onRibbon, p.ribbon), greaterThanOrEqualTo(4.5), reason: '$mood button label');
        expect(_contrast(p.emergency, p.surface), greaterThanOrEqualTo(3), reason: '$mood emergency');
      }
    });

    test('light/dark follows the mood', () {
      expect(paletteFor(NjiaMood.mochana).isDark, isFalse);
      expect(paletteFor(NjiaMood.usiku).isDark, isTrue);
      expect(paletteFor(NjiaMood.jioni).isDark, isTrue);
    });
  });

  group('themes', () {
    test('each mood builds a Material theme from tokens', () {
      for (final mood in NjiaMood.values) {
        final theme = waylineTheme(mood);
        expect(theme.colorScheme.primary, paletteFor(mood).ribbon);
        expect(theme.colorScheme.surface, paletteFor(mood).surface);
        expect(theme.scaffoldBackgroundColor, paletteFor(mood).surface);
        expect(theme.useMaterial3, isTrue);
        expect(theme.textTheme.displayLarge?.fontSize, Wayline.typographySize2xl);
        expect(theme.filledButtonTheme.style?.minimumSize?.resolve({}).height, Wayline.layoutMinTarget);
      }
      expect(waylineTheme(NjiaMood.usiku).brightness, Brightness.dark);
      expect(waylineTheme(NjiaMood.mochana).brightness, Brightness.light);
    });

    testWidgets('the ribbon paints its progress and announces it', (tester) async {
      await tester.pumpWidget(
        const MaterialApp(home: Scaffold(body: Ribbon(color: Wayline.colorRibbonLake, progress: 0.5, height: 4))),
      );
      await tester.pumpAndSettle();
      expect(find.bySemanticsLabel(RegExp('50 percent')), findsOneWidget);
      expect(tester.getSize(find.byType(Ribbon)).height, 4);
    });
  });
}
