import 'package:material_ui/material_ui.dart';
import 'package:njia_ui_kit/njia_ui_kit.dart';

/// Njia driver app. Designed to be glanced at, not read: at most three things on
/// screen while moving, and controls no smaller than [Wayline.layoutDriverTarget].
void main() => runApp(const NjiaDriverApp());

class NjiaDriverApp extends StatelessWidget {
  const NjiaDriverApp({super.key, this.hour});

  /// Local hour used to choose the mood; defaults to the clock.
  final int? hour;

  @override
  Widget build(BuildContext context) {
    final mood = moodForHour(hour ?? DateTime.now().hour);
    return MaterialApp(
      title: 'Njia Driver',
      debugShowCheckedModeBanner: false,
      theme: waylineTheme(mood),
      home: DashboardScreen(mood: mood),
    );
  }
}

/// Take-home first: the net number is the hero, the gross is the footnote.
class DashboardScreen extends StatelessWidget {
  const DashboardScreen({super.key, required this.mood});

  final NjiaMood mood;

  /// Illustrative today-earnings figure in minor units, until the ledger API is wired.
  static const netMinor = 234000;

  @override
  Widget build(BuildContext context) {
    final p = paletteFor(mood);
    final t = Theme.of(context).textTheme;
    return Scaffold(
      body: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            // Stacked, never side by side: the figure owns the full width.
            Padding(
              padding: const EdgeInsets.all(Wayline.spaceLg),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    'Unachukua',
                    style: t.titleLarge?.copyWith(color: p.textSecondary),
                  ),
                  // Shrinks to fit at large text sizes; a money figure is never cut off.
                  FittedBox(
                    fit: BoxFit.scaleDown,
                    alignment: AlignmentDirectional.centerStart,
                    child: Text(
                      formatKes(netMinor),
                      style: t.displayLarge?.copyWith(color: p.ribbon),
                    ),
                  ),
                ],
              ),
            ),
            Ribbon(color: p.ribbon, progress: 1, height: 3),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.all(Wayline.spaceLg),
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    color: p.elevated,
                    borderRadius: BorderRadius.circular(Wayline.radiusCard),
                  ),
                  child: const Center(child: Text('Live map')),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.all(Wayline.spaceLg),
              child: FilledButton(
                // Glanceable: a driver never reads a label below the driver minimum.
                // Derived from the theme's label style so the typeface is inherited.
                style: FilledButton.styleFrom(
                  minimumSize: const Size.fromHeight(
                    Wayline.layoutDriverButton,
                  ),
                  textStyle: t.labelLarge?.copyWith(
                    fontSize: Wayline.typographyDriverMinBody,
                    fontWeight: FontWeight.w600,
                  ),
                ),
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
