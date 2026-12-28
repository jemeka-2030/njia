import 'package:flutter/material.dart';

import 'wayline_tokens.dart';

/// The four moods of the city, chosen by the local hour.
enum NjiaMood {
  /// Dawn (05–08): warm paper.
  sahabu,

  /// Day (08–17): paper.
  mochana,

  /// Dusk (17–20): warm dark.
  jioni,

  /// Night (20–05): night.
  usiku,
}

/// Picks the mood for a local 24-hour clock. Usiku wraps around midnight.
NjiaMood moodForHour(int hour) {
  final h = ((hour % 24) + 24) % 24;
  if (h >= 5 && h < 8) return NjiaMood.sahabu;
  if (h >= 8 && h < 17) return NjiaMood.mochana;
  if (h >= 17 && h < 20) return NjiaMood.jioni;
  return NjiaMood.usiku;
}

/// The resolved palette of one mood: every role a screen needs, nothing more.
class WaylinePalette {
  const WaylinePalette({
    required this.surface,
    required this.elevated,
    required this.text,
    required this.textSecondary,
    required this.border,
    required this.borderStrong,
    required this.ribbon,
    required this.attention,
    required this.emergency,
    required this.info,
    required this.onRibbon,
  });

  final Color surface;
  final Color elevated;
  final Color text;
  final Color textSecondary;
  final Color border;
  final Color borderStrong;
  final Color ribbon;
  final Color attention;
  final Color emergency;
  final Color info;
  final Color onRibbon;

  bool get isDark =>
      surface == Wayline.themeUsikuSurfacePrimary ||
      surface == Wayline.themeJioniSurfacePrimary;
}

/// Looks up the generated colours for a mood.
WaylinePalette paletteFor(NjiaMood mood) => switch (mood) {
  NjiaMood.sahabu => const WaylinePalette(
    surface: Wayline.themeSahabuSurfacePrimary,
    elevated: Wayline.themeSahabuSurfaceElevated,
    text: Wayline.themeSahabuTextPrimary,
    textSecondary: Wayline.themeSahabuTextSecondary,
    border: Wayline.themeSahabuBorder,
    borderStrong: Wayline.colorBorderStorm,
    ribbon: Wayline.themeSahabuRibbon,
    attention: Wayline.themeSahabuAttention,
    emergency: Wayline.themeSahabuEmergency,
    info: Wayline.themeSahabuInfo,
    onRibbon: Wayline.themeSahabuOnRibbon,
  ),
  NjiaMood.mochana => const WaylinePalette(
    surface: Wayline.themeMochanaSurfacePrimary,
    elevated: Wayline.themeMochanaSurfaceElevated,
    text: Wayline.themeMochanaTextPrimary,
    textSecondary: Wayline.themeMochanaTextSecondary,
    border: Wayline.themeMochanaBorder,
    borderStrong: Wayline.colorBorderStorm,
    ribbon: Wayline.themeMochanaRibbon,
    attention: Wayline.themeMochanaAttention,
    emergency: Wayline.themeMochanaEmergency,
    info: Wayline.themeMochanaInfo,
    onRibbon: Wayline.themeMochanaOnRibbon,
  ),
  NjiaMood.jioni => const WaylinePalette(
    surface: Wayline.themeJioniSurfacePrimary,
    elevated: Wayline.themeJioniSurfaceElevated,
    text: Wayline.themeJioniTextPrimary,
    textSecondary: Wayline.themeJioniTextSecondary,
    border: Wayline.themeJioniBorder,
    borderStrong: Wayline.colorBorderStorm,
    ribbon: Wayline.themeJioniRibbon,
    attention: Wayline.themeJioniAttention,
    emergency: Wayline.themeJioniEmergency,
    info: Wayline.themeJioniInfo,
    onRibbon: Wayline.themeJioniOnRibbon,
  ),
  NjiaMood.usiku => const WaylinePalette(
    surface: Wayline.themeUsikuSurfacePrimary,
    elevated: Wayline.themeUsikuSurfaceElevated,
    text: Wayline.themeUsikuTextPrimary,
    textSecondary: Wayline.themeUsikuTextSecondary,
    border: Wayline.themeUsikuBorder,
    borderStrong: Wayline.colorBorderStorm,
    ribbon: Wayline.themeUsikuRibbon,
    attention: Wayline.themeUsikuAttention,
    emergency: Wayline.themeUsikuEmergency,
    info: Wayline.themeUsikuInfo,
    onRibbon: Wayline.themeUsikuOnRibbon,
  ),
};

/// Builds a Material theme purely from Wayline tokens.
ThemeData waylineTheme(NjiaMood mood) {
  final p = paletteFor(mood);
  final dark = p.isDark;
  final scheme = ColorScheme(
    brightness: dark ? Brightness.dark : Brightness.light,
    primary: p.ribbon,
    onPrimary: p.onRibbon,
    surface: p.surface,
    onSurface: p.text,
    onSurfaceVariant: p.textSecondary,
    outline: p.borderStrong,
    error: p.emergency,
    onError: Colors.white,
    tertiary: p.attention,
    tertiaryContainer: p.info,
  );
  final base = ThemeData(
    useMaterial3: true,
    colorScheme: scheme,
    scaffoldBackgroundColor: p.surface,
    splashFactory: InkSparkle.splashFactory,
  );
  final sizes = WaylineThemeSizes.of();
  return base.copyWith(
    textTheme: base.textTheme
        .apply(bodyColor: p.text, displayColor: p.text)
        .copyWith(
          displayLarge: base.textTheme.displayLarge?.copyWith(
            fontSize: sizes.display,
            fontWeight: FontWeight.w600,
          ),
          headlineMedium: base.textTheme.headlineMedium?.copyWith(
            fontSize: sizes.title,
            fontWeight: FontWeight.w600,
          ),
          bodyLarge: base.textTheme.bodyLarge?.copyWith(
            fontSize: sizes.body,
          ),
          labelLarge: base.textTheme.labelLarge?.copyWith(
            fontSize: sizes.label,
          ),
        ),
    cardTheme: CardThemeData(
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(Wayline.radiusCard),
      ),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        minimumSize: const Size(64, Wayline.layoutMinTarget),
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(Wayline.radiusPill),
        ),
      ),
    ),
    bottomSheetTheme: const BottomSheetThemeData(
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(
          top: Radius.circular(Wayline.radiusSheet),
        ),
      ),
    ),
    dividerColor: p.border,
  );
}

/// Text sizes on the Wayline type scale.
class WaylineThemeSizes {
  const WaylineThemeSizes({
    required this.display,
    required this.title,
    required this.body,
    required this.label,
  });

  factory WaylineThemeSizes.of() => const WaylineThemeSizes(
    display: Wayline.typographySize2xl,
    title: Wayline.typographySizeXl,
    body: Wayline.typographySizeMd,
    label: Wayline.typographySizeSm,
  );

  final double display;
  final double title;
  final double body;
  final double label;
}
