import 'package:http/http.dart' as http;
import 'package:material_ui/material_ui.dart';
import 'package:njia_ui_kit/njia_ui_kit.dart';

import 'location_source.dart';
import 'screens/dashboard.dart';
import 'screens/sign_in.dart';
import 'screens/trip.dart';
import 'session.dart';

void main() => runApp(const NjiaDriverApp());

/// The Njia driver app: glanceable, one mood, take-home first.
class NjiaDriverApp extends StatelessWidget {
  const NjiaDriverApp({super.key, this.hour, this.coreUrl, this.httpClient});

  /// Local hour used to choose the mood; defaults to the clock.
  final int? hour;

  /// Tests point the app at a scripted core through these.
  final String? coreUrl;
  final http.Client? httpClient;

  @override
  Widget build(BuildContext context) {
    final mood = moodForHour(hour ?? DateTime.now().hour);
    return MaterialApp(
      title: 'Njia Driver',
      debugShowCheckedModeBanner: false,
      theme: waylineTheme(mood),
      home: _Root(mood: mood, coreUrl: coreUrl, httpClient: httpClient),
    );
  }
}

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
  LocationSender? _sender;

  @override
  void initState() {
    super.initState();
    _boot();
  }

  @override
  void dispose() {
    _sender?.dispose();
    super.dispose();
  }

  Future<void> _boot() async {
    final session = await AppSession.load(
      coreUrlOverride: widget.coreUrl ?? '',
      httpClient: widget.httpClient,
    );
    if (!session.signedIn) {
      if (mounted) {
        setState(() {
          _session = session;
          _loading = false;
        });
      }
      return;
    }
    String? activeId;
    try {
      final active = await session.api.activeTrip();
      activeId = active?.id;
    } catch (_) {
      // Offline at boot: the dashboard will surface it and retry.
    }
    if (mounted) {
      setState(() {
        _session = session;
        _activeTripId = activeId;
        _loading = false;
      });
      _wireSender(session);
    }
  }

  /// Location flows only while the driver is online: 10 s idle, 5 s on a
  /// trip. A forced offline (rest lock) stops the sender.
  void _wireSender(AppSession session) {
    _sender = LocationSender(
      send: (points) => session.api.sendLocations(points),
      source: MockLocationSource(),
      onForcedOffline: (reason) {
        _sender?.stopIdle();
        _sender?.stopTrip();
        if (mounted) setState(() => _activeTripId = null);
      },
    );
  }

  void _onActiveTrip(String tripId) {
    if (!mounted) {
      return;
    }
    setState(() => _activeTripId = tripId);
    _sender?.stopIdle();
    _sender?.startTrip();
  }

  void _onTripFinished() {
    if (!mounted) {
      return;
    }
    setState(() => _activeTripId = null);
    _sender?.stopTrip();
    _sender?.startIdle();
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
        onSignedIn: () => setState(() {}),
      );
    }
    if (_activeTripId != null) {
      return DriverTripScreen(
        session: session,
        mood: widget.mood,
        tripId: _activeTripId!,
        onFinished: _onTripFinished,
      );
    }
    return DashboardScreen(
      session: session,
      mood: widget.mood,
      onActiveTrip: _onActiveTrip,
      onForcedOffline: (reason) => _onTripFinished(),
    );
  }
}
