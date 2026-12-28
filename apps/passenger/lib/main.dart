import 'package:material_ui/material_ui.dart';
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
    return MaterialApp(
      title: 'Njia',
      debugShowCheckedModeBanner: false,
      theme: waylineTheme(mood),
      home: HomeScreen(mood: mood),
    );
  }
}

/// "Wapi?" — the map-first home. The ribbon marks the journey; booking comes in Phase 6.
class HomeScreen extends StatelessWidget {
  const HomeScreen({super.key, required this.mood});

  final NjiaMood mood;

  @override
  Widget build(BuildContext context) {
    final p = paletteFor(mood);
    final t = Theme.of(context).textTheme;
    return Scaffold(
      body: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(
                Wayline.spaceLg,
                Wayline.spaceLg,
                Wayline.spaceLg,
                0,
              ),
              child: Row(
                children: [
                  // Shrinks only when the chip leaves no room; the brand is never cut off.
                  Expanded(
                    child: FittedBox(
                      fit: BoxFit.scaleDown,
                      alignment: AlignmentDirectional.centerStart,
                      child: Text('Njia', style: t.headlineMedium),
                    ),
                  ),
                  const SizedBox(width: Wayline.spaceSm),
                  Chip(
                    label: Text(
                      mood.label,
                      style: t.labelLarge?.copyWith(color: p.textSecondary),
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: Wayline.spaceXl),
            Expanded(
              child: Padding(
                padding: const EdgeInsets.all(Wayline.spaceLg),
                child: DecoratedBox(
                  decoration: BoxDecoration(
                    color: p.elevated,
                    borderRadius: BorderRadius.circular(Wayline.radiusCard),
                  ),
                  child: const Center(child: Text('Map')),
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(
                Wayline.spaceLg,
                Wayline.spaceXl,
                Wayline.spaceLg,
                Wayline.spaceLg,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Text(
                    'Wapi?',
                    style: t.displayLarge?.copyWith(color: p.ribbon),
                  ),
                  const SizedBox(height: Wayline.spaceSm),
                  Text(
                    "Know the way. Know the price. Know who's driving.",
                    style: t.bodyLarge?.copyWith(color: p.textSecondary),
                  ),
                  const SizedBox(height: Wayline.spaceLg),
                  Ribbon(color: p.ribbon, progress: 0.25, height: 6),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
