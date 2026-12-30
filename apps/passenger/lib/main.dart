import 'package:http/http.dart' as http;
import 'package:material_ui/material_ui.dart';
import 'package:njia_api_client/njia_api_client.dart';
import 'package:njia_ui_kit/njia_ui_kit.dart';

import 'screens/home.dart';
import 'screens/sign_in.dart';
import 'screens/trip.dart';
import 'session.dart';

void main() => runApp(const NjiaPassengerApp());

/// The Njia passenger app. One mood for the whole run, chosen from the clock.
class NjiaPassengerApp extends StatelessWidget {
  const NjiaPassengerApp({super.key, this.hour, this.coreUrl, this.httpClient});

  /// Local hour used to choose the mood; defaults to the clock.
  final int? hour;

  /// Tests point the app at a scripted core through these.
  final String? coreUrl;
  final http.Client? httpClient;

  @override
  Widget build(BuildContext context) {
    final mood = moodForHour(hour ?? DateTime.now().hour);
    return MaterialApp(
      title: 'Njia',
      debugShowCheckedModeBanner: false,
      theme: waylineTheme(mood),
      home: _Root(mood: mood, coreUrl: coreUrl, httpClient: httpClient),
    );
  }
}

/// Sign-in → home → trip, with the live trip recovered on launch.
class _Root extends StatefulWidget {
  const _Root({required this.mood, this.coreUrl, this.httpClient});

  final NjiaMood mood;
  final String? coreUrl;
  final http.Client? httpClient;

  @override
  State<_Root> createState() => _RootState();
}

class _RootState extends State<_Root> {
  AppSession? _session;
  bool _loading = true;
  String? _activeTripId;
  String? _activePin;

  @override
  void initState() {
    super.initState();
    _boot();
  }

  Future<void> _boot() async {
    final session = await AppSession.load(
      coreUrlOverride: widget.coreUrl ?? '',
      httpClient: widget.httpClient,
    );
    if (!session.signedIn) {
      setState(() {
        _session = session;
        _loading = false;
      });
      return;
    }
    // A restart must never lose a live trip: ask the core for it.
    try {
      final active = await session.api.activeTrip();
      if (active != null) {
        _activeTripId = active.id;
        _activePin = active.pin;
      }
    } catch (_) {
      // Offline or signed out server-side: home will surface it.
    }
    if (mounted) {
      setState(() {
        _session = session;
        _loading = false;
      });
    }
  }

  void _openTrip(Trip trip, String? pin) {
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => TripScreen(
          session: _session!,
          mood: widget.mood,
          tripId: trip.id,
          initialPin: pin ?? trip.pin,
          onDone: () => Navigator.of(context).pop(),
        ),
      ),
    );
  }

  void _onSignedIn() {
    // After sign-in there cannot be a live trip yet.
    setState(() => _activeTripId = null);
  }

  @override
  Widget build(BuildContext context) {
    if (_loading) {
      return const Scaffold(body: Center(child: CircularProgressIndicator()));
    }
    final session = _session!;
    if (!session.signedIn) {
      return SignInScreen(
        session: session,
        mood: widget.mood,
        onSignedIn: _onSignedIn,
      );
    }
    if (_activeTripId != null) {
      return TripScreen(
        session: session,
        mood: widget.mood,
        tripId: _activeTripId!,
        initialPin: _activePin,
        onDone: () => setState(() => _activeTripId = null),
      );
    }
    return HomeScreen(
      session: session,
      mood: widget.mood,
      onOpenTrip: _openTrip,
    );
  }
}
