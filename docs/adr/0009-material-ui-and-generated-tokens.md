# ADR 0009 — Material comes from the `material_ui` package; tokens stay generated

**Status:** accepted · **Date:** 2026-12-29

## Context
Flutter 3.47 moved Material out of the SDK: `package:flutter/material.dart` is deprecated and in Flutter 3.50 is a *separate copy* of the library whose types (`ThemeData`, `ColorScheme`, …) do not mix with the official `package:material_ui`. The first Flutter CI run failed on that deprecation alone, because the analyzer runs with `--fatal-infos`.

The same run exposed a second drift: `dart format` rewrapped a line of the generated token file, so the shipped `wayline_tokens.dart` no longer equalled the generator's output and the tokens-in-sync check failed. And the token generator had typed every number as `int`, which Flutter's `double`-typed sizing APIs reject.

## Decision
1. Import `package:material_ui/material_ui.dart` everywhere (pinned `^1.14.0`, Flutter pinned to **3.50.4** in CI). Never import the deprecated SDK library. A deprecation is a build failure.
2. `packages/ui_kit/lib/src/wayline_tokens.dart` is **generated and untouchable**: regenerate with the design-tokens build and copy it over. The generator writes a `// dart format off` marker, and the packages declare `sdk: ^3.13.0` so the formatter runs in the tall style that honours the marker. Two tests compare the generator output with the shipped file.
3. The generator types numbers: lengths (space, radius, layout, type sizes, line heights) are `double`, counts (durations, weights) are `int`.
4. Colour comes from a mood (`paletteFor(mood)`, `waylineTheme(mood)`), and every colour role is asserted to equal its token; Dart tests repeat the WCAG AA check so a token or mapping change cannot make a mood unreadable.

## Consequence
Flutter work is tied to the `material_ui` release line and to the pinned Flutter version; upgrading Flutter is a deliberate act (change the pin, run `npm run test:flutter`, render every mood). Generated files must carry a format-off marker, and any hand or tool edit of them fails CI rather than slipping through. Every new widget test is expected to pin the mood and to survive a 360 dp surface at double text size.
