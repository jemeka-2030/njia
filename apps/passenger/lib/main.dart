import 'package:flutter/material.dart';
import 'package:njia_ui_kit/njia_ui_kit.dart';

/// Njia passenger app. Android-first; iOS follows.
void main() => runApp(const NjiaPassengerApp());

class NjiaPassengerApp extends StatelessWidget {
  const NjiaPassengerApp({super.key, this.hour});

  /// Local hour used to choose the mood; defaults to the clock.
  final int? hour;

  @override
  Widget build(BuildContext context) {
    final mood = moodForHour(hour ?? DateTime.now().hour);
    final p = paletteFor(mood);
    return MaterialApp(
      title: 'Njia',
      debugShowCheckedModeBanner: false,
      theme: waylineTheme(mood),
      home: HomeScreen(mood: mood, palette: p),
    );
  }
}

/// "Wapi?" — the map-first home. The ribbon marks the journey; booking comes in Phase 6.
class HomeScreen extends StatelessWidget {
  const HomeScreen({super.key, required this.mood, required this.palette});

  final NjiaMood mood;
  final WaylinePalette palette;

  @override
  Widget build(BuildContext context) {
    final t = Theme.of(context).textTheme;
    return Scaffold(
      body: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(Wayline.spaceLg, Wayline.spaceLg, Wayline.spaceLg, 0),
              child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                Text('Njia', style: t.headlineMedium),
                Chip(label: Text(mood.label, style: t.labelLarge?.copyWith(color: palette.textSecondary))),
              ]),
            ),
            const SizedBox(height: Wayline.spaceXl),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.all(Wayline.spaceLg),
                child: DecoratedBox(
                  decoration: BoxDecoration(color: palette.elevated, borderRadius: BorderRadius.circular(Wayline.radiusCard)),
                  child: const Center(child: Text('Map')),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(Wayline.spaceLg, Wayline.spaceXl, Wayline.spaceLg, Wayline.spaceLg),
              child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: [
                Text('Wapi?', style: t.displayLarge?.copyWith(color: palette.ribbon)),
                const SizedBox(height: Wayline.spaceSm),
                Text('Know the way. Know the price. Know who\'s driving.', style: t.bodyLarge?.copyWith(color: palette.textSecondary)),
                const SizedBox(height: Wayline.spaceLg),
                const Ribbon(color: Wayline.colorRibbonLake, progress: 0.25, height: 6),
              ]),
            ),
          ],
        ),
      ),
    );
  }
}

extension on NjiaMood {
  String get label => switch (this) {
    NjiaMood.sahabu => 'Sahabu',
    NjiaMood.mochana => 'Mochana',
    NjiaMood.jioni => 'Jioni',
    NjiaMood.usiku => 'Usiku',
  };
}
