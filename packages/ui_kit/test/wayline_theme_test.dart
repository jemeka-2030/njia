import 'dart:math' as math;

import 'package:flutter_test/flutter_test.dart';
import 'package:material_ui/material_ui.dart';
import 'package:njia_ui_kit/njia_ui_kit.dart';

/// WCAG relative luminance from the 0–1 colour channels.
double _luminance(Color color) {
  final lin = [color.r, color.g, color.b]
      .map(
        (v) => v <= 0.03928
            ? v / 12.92
            : math.pow((v + 0.055) / 1.055, 2.4).toDouble(),
      )
      .toList();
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

    test('any hour maps to a mood, even outside 0–23', () {
      for (var h = -48; h < 72; h++) {
        expect(NjiaMood.values.contains(moodForHour(h)), isTrue);
      }
      expect(moodForHour(26), moodForHour(2));
    });

    test('moods carry the label the tokens give them', () {
      expect(NjiaMood.sahabu.label, Wayline.themeSahabuLabel);
      expect(NjiaMood.mochana.label, Wayline.themeMochanaLabel);
      expect(NjiaMood.jioni.label, Wayline.themeJioniLabel);
      expect(NjiaMood.usiku.label, Wayline.themeUsikuLabel);
    });
  });

  group('the Dart palette is the token palette', () {
    test('colours match the generated constants', () {
      expect(paletteFor(NjiaMood.mochana).surface, Wayline.colorSurfacePaper);
      expect(paletteFor(NjiaMood.mochana).ribbon, Wayline.colorRibbonLake);
      expect(
        paletteFor(NjiaMood.mochana).borderStrong,
        Wayline.colorBorderStorm,
      );
      expect(
        paletteFor(NjiaMood.sahabu).surface,
        Wayline.colorSurfacePaperWarm,
      );
      expect(paletteFor(NjiaMood.jioni).surface, Wayline.colorSurfaceDuskWarm);
      expect(paletteFor(NjiaMood.usiku).surface, Wayline.colorSurfaceNight);
      expect(paletteFor(NjiaMood.usiku).ribbon, Wayline.colorRibbonGlow);
      expect(
        paletteFor(NjiaMood.usiku).emergency,
        Wayline.colorFeedbackCoralNight,
      );
      expect(paletteFor(NjiaMood.mochana).info, Wayline.colorFeedbackSkyDeep);
    });

    test('every mood meets WCAG AA for text on its surfaces', () {
      for (final mood in NjiaMood.values) {
        final p = paletteFor(mood);
        expect(
          _contrast(p.text, p.surface),
          greaterThanOrEqualTo(4.5),
          reason: '$mood text',
        );
        expect(
          _contrast(p.text, p.elevated),
          greaterThanOrEqualTo(4.5),
          reason: '$mood elevated text',
        );
        expect(
          _contrast(p.textSecondary, p.surface),
          greaterThanOrEqualTo(4.5),
          reason: '$mood secondary',
        );
        expect(
          _contrast(p.textSecondary, p.elevated),
          greaterThanOrEqualTo(4.5),
          reason: '$mood secondary on elevated',
        );
        expect(
          _contrast(p.onRibbon, p.ribbon),
          greaterThanOrEqualTo(4.5),
          reason: '$mood button label',
        );
        expect(
          _contrast(p.emergency, p.surface),
          greaterThanOrEqualTo(3),
          reason: '$mood emergency',
        );
        expect(
          _contrast(p.attention, p.surface),
          greaterThanOrEqualTo(3),
          reason: '$mood attention',
        );
        expect(
          _contrast(p.info, p.surface),
          greaterThanOrEqualTo(3),
          reason: '$mood info',
        );
      }
    });

    test('light/dark follows the mood', () {
      expect(paletteFor(NjiaMood.mochana).isDark, isFalse);
      expect(paletteFor(NjiaMood.sahabu).isDark, isFalse);
      expect(paletteFor(NjiaMood.usiku).isDark, isTrue);
      expect(paletteFor(NjiaMood.jioni).isDark, isTrue);
    });
  });

  group('themes', () {
    test('each mood builds a Material theme from tokens', () {
      for (final mood in NjiaMood.values) {
        final theme = waylineTheme(mood);
        final p = paletteFor(mood);
        expect(theme.colorScheme.primary, p.ribbon, reason: '$mood primary');
        expect(
          theme.colorScheme.onPrimary,
          p.onRibbon,
          reason: '$mood onPrimary',
        );
        expect(
          theme.colorScheme.secondary,
          p.ribbon,
          reason: '$mood secondary',
        );
        expect(
          theme.colorScheme.onSecondary,
          p.onRibbon,
          reason: '$mood onSecondary',
        );
        expect(theme.colorScheme.surface, p.surface, reason: '$mood surface');
        expect(theme.colorScheme.onSurface, p.text, reason: '$mood onSurface');
        expect(
          theme.colorScheme.onSurfaceVariant,
          p.textSecondary,
          reason: '$mood onSurfaceVariant',
        );
        expect(
          theme.colorScheme.outline,
          p.borderStrong,
          reason: '$mood outline',
        );
        expect(
          theme.colorScheme.outlineVariant,
          p.border,
          reason: '$mood decorative outlines follow the faint border',
        );
        expect(
          theme.colorScheme.surfaceContainerLow,
          p.elevated,
          reason: '$mood cards read as sheets',
        );
        expect(
          theme.colorScheme.surfaceContainerLowest,
          p.elevated,
          reason: '$mood lowest surface is the sheet',
        );
        expect(theme.colorScheme.error, p.emergency, reason: '$mood error');
        expect(
          theme.scaffoldBackgroundColor,
          p.surface,
          reason: '$mood scaffold',
        );
        expect(theme.dividerColor, p.border, reason: '$mood divider');
        expect(theme.useMaterial3, isTrue);
        expect(
          theme.textTheme.displayLarge?.fontSize,
          Wayline.typographySize2xl,
        );
        expect(theme.textTheme.displayLarge?.fontWeight, FontWeight.w600);
        expect(
          theme.textTheme.headlineMedium?.fontSize,
          Wayline.typographySizeXl,
        );
        expect(theme.textTheme.bodyLarge?.fontSize, Wayline.typographySizeMd);
        expect(theme.textTheme.labelLarge?.fontSize, Wayline.typographySizeSm);
        expect(theme.textTheme.bodyLarge?.color, p.text);
        expect(
          theme.filledButtonTheme.style?.minimumSize?.resolve({})?.height,
          Wayline.layoutMinTarget,
        );
        expect(theme.cardTheme.shape, isA<RoundedRectangleBorder>());
      }
      expect(waylineTheme(NjiaMood.usiku).brightness, Brightness.dark);
      expect(waylineTheme(NjiaMood.jioni).brightness, Brightness.dark);
      expect(waylineTheme(NjiaMood.mochana).brightness, Brightness.light);
      expect(waylineTheme(NjiaMood.sahabu).brightness, Brightness.light);
    });

    test('sizes come from the type scale', () {
      final sizes = WaylineThemeSizes.of();
      expect(sizes.display, Wayline.typographySize2xl);
      expect(sizes.title, Wayline.typographySizeXl);
      expect(sizes.body, Wayline.typographySizeMd);
      expect(sizes.label, Wayline.typographySizeSm);
    });
  });

  group('the ribbon', () {
    const lake = Color(0xFF0C7060);

    test('announces its progress', () {
      expect(
        const Ribbon(color: lake, progress: 0.25).percentLabel,
        '25 percent',
      );
      expect(const Ribbon(color: lake).percentLabel, '100 percent');
      expect(const Ribbon(color: lake, progress: 0).percentLabel, '0 percent');
      expect(
        const Ribbon(color: lake, progress: 0.996).percentLabel,
        '100 percent',
      );
    });

    test('refuses a progress outside 0..1', () {
      // A runtime value, not a literal: a failing assert in a const build is a compile error.
      double of(double value) => value;
      expect(
        () => Ribbon(color: lake, progress: of(1.5)),
        throwsAssertionError,
      );
      expect(
        () => Ribbon(color: lake, progress: of(-0.1)),
        throwsAssertionError,
      );
    });

    testWidgets('draws its progress and publishes it to screen readers', (
      tester,
    ) async {
      await tester.pumpWidget(
        const MaterialApp(
          home: Scaffold(body: Ribbon(color: lake, progress: 0.5, height: 4)),
        ),
      );
      await tester.pumpAndSettle();

      final progress = find.semantics.descendant(
        of: find.semantics.byLabel('Trip progress'),
        matching: find.semantics.byValue('50 percent'),
        matchRoot: true,
      );
      expect(progress, findsOne);
      expect(tester.getSize(find.byType(Ribbon)).height, 4);
    });

    testWidgets('honours padding in its height', (tester) async {
      await tester.pumpWidget(
        const MaterialApp(
          home: Scaffold(
            body: Ribbon(
              color: lake,
              progress: 0.5,
              height: 4,
              padding: EdgeInsets.symmetric(vertical: Wayline.spaceSm),
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(
        tester.getSize(find.byType(Ribbon)).height,
        4 + Wayline.spaceSm * 2,
      );
    });
  });
}
