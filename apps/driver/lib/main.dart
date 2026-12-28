import 'package:flutter/material.dart';
import 'package:njia_ui_kit/njia_ui_kit.dart';

/// Njia driver app. Designed to be glanced at, not read: at most three things on
/// screen while moving, and controls no smaller than [Wayline.layoutDriverTarget].
void main() => runApp(const NjiaDriverApp());

class NjiaDriverApp extends StatelessWidget {
  const NjiaDriverApp({super.key, this.hour});

  final int? hour;

  @override
  Widget build(BuildContext context) {
    final mood = moodForHour(hour ?? DateTime.now().hour);
    return MaterialApp(
      title: 'Njia Driver',
      debugShowCheckedModeBanner: false,
      theme: waylineTheme(mood),
      home: const DashboardScreen(),
    );
  }
}

/// Take-home first: the net number is the hero, the gross is the footnote.
class DashboardScreen extends StatelessWidget {
  const DashboardScreen({super.key});

  static const netMinor = 234000;

  @override
  Widget build(BuildContext context) {
    final p = paletteFor(moodForHour(DateTime.now().hour));
    final t = Theme.of(context).textTheme;
    final net = (netMinor / 100).toStringAsFixed(0);
    return Scaffold(
      body: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.all(Wayline.spaceLg),
              child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                Text('Unachukua', style: t.titleLarge?.copyWith(color: p.textSecondary)),
                Text('KSh $net', style: t.displayLarge?.copyWith(color: p.ribbon)),
              ]),
            ),
            const Ribbon(color: Wayline.colorRibbonGlow, progress: 1, height: 3),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.all(Wayline.spaceLg),
                child: DecoratedBox(
                  decoration: BoxDecoration(color: p.elevated, borderRadius: BorderRadius.circular(Wayline.radiusCard)),
                  child: const Center(child: Text('Live map')),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.all(Wayline.spaceLg),
              child: FilledButton(
                style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(Wayline.layoutDriverButton)),
                onPressed: () {},
                child: const Text('Go offline'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
