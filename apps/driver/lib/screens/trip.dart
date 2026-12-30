import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:njia_api_client/njia_api_client.dart';
import 'package:njia_ui_kit/njia_ui_kit.dart';

import '../session.dart';

/// The driver's view of an active trip: at most three things on screen while
/// moving, controls no smaller than the driver minimum, and one action at a
/// time — the server's states decide which one.
class DriverTripScreen extends StatefulWidget {
  const DriverTripScreen({
    super.key,
    required this.session,
    required this.mood,
    required this.tripId,
    this.channel,
    required this.onFinished,
  });

  final AppSession session;
  final NjiaMood mood;
  final String tripId;

  /// Tests stub the socket; production subscribes for real.
  final TripEvents? channel;

  final void Function() onFinished;

  @override
  State<DriverTripScreen> createState() => _DriverTripScreenState();
}

class _DriverTripScreenState extends State<DriverTripScreen> {
  Trip? _trip;
  bool _working = false;
  String? _error;
  Timer? _poll;
  TripEvents? _events;
  String _pinEntered = '';

  @override
  void initState() {
    super.initState();
    _refresh();
    _openChannel();
    _poll = Timer.periodic(
      const Duration(seconds: 5),
      (_) => _refresh(quiet: true),
    );
  }

  Future<void> _openChannel() async {
    final channel =
        widget.channel ??
        TripChannel(
          baseUrl: widget.session.api.baseUrl,
          tokenProvider: () async => widget.session.api.tokens?.accessToken,
        );
    _events = channel;
    await channel.subscribe(widget.tripId);
    channel.events.listen((_) => _refresh(quiet: true));
  }

  /// Discreet by design: on failure nothing appears either — a visible
  /// error would defeat the point. The next poll keeps the trip going.
  Future<void> _silentSafetyAlert() async {
    try {
      await widget.session.api.driverSafety(widget.tripId);
    } catch (_) {
      // Silence is the feature; the response centre sees nothing only if
      // the network is truly gone, and the driver can call.
    }
  }

  Future<void> _refresh({bool quiet = false}) async {
    if (!quiet && mounted) {
      setState(() => _working = true);
    }
    try {
      final trip = await widget.session.api.trip(widget.tripId);
      if (!mounted) {
        return;
      }
      setState(() {
        _trip = trip;
        _working = false;
        _error = null;
      });
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _error = e.message;
          _working = false;
        });
      }
    } on NetworkException catch (e) {
      if (mounted) {
        setState(() {
          _error = 'Cannot reach Njia: ${e.message}';
          _working = false;
        });
      }
    }
  }

  /// Applies a server action and adopts its answer as the current truth; the
  /// 5 s poll reconciles drift.
  Future<void> _do(Future<Trip> Function() action) async {
    setState(() => _working = true);
    try {
      final trip = await action();
      if (mounted) {
        setState(() => _trip = trip);
      }
    } on ApiException catch (e) {
      if (mounted) {
        setState(() => _error = e.message);
        _working = false;
      }
    } on NetworkException catch (e) {
      if (mounted) {
        setState(() => _error = 'Cannot reach Njia: ${e.message}');
        _working = false;
      }
    }
  }

  @override
  void dispose() {
    _poll?.cancel();
    _events?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final trip = _trip;
    final p = paletteFor(widget.mood);
    final t = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(
        // A long-press here is the driver's "I feel unsafe": it alerts the
        // response centre with no visible change on this screen. Staff
        // explain it in training; the runbook documents it.
        title: GestureDetector(
          onLongPress: () => _silentSafetyAlert(),
          child: const Text('Trip'),
        ),
        leading: trip != null && trip.live
            ? null
            : BackButton(onPressed: widget.onFinished),
      ),
      body: SafeArea(
        child: trip == null
            ? Center(
                child: _working
                    ? const CircularProgressIndicator()
                    : const Text('Loading…'),
              )
            : Column(
                children: [
                  Padding(
                    padding: const EdgeInsets.all(Wayline.spaceLg),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Text(
                          _headline(trip),
                          style: t.headlineMedium?.copyWith(color: p.ribbon),
                        ),
                        const SizedBox(height: Wayline.spaceSm),
                        Text(
                          trip.destinationMasked
                              ? 'Destination revealed with the PIN'
                              : (trip.destination.name ?? 'Destination'),
                          style: t.bodyLarge?.copyWith(color: p.textSecondary),
                        ),
                        const SizedBox(height: Wayline.spaceLg),
                        Ribbon(
                          color: p.ribbon,
                          progress: _progress(trip),
                          height: 6,
                        ),
                        if (_error != null) ...[
                          const SizedBox(height: Wayline.spaceMd),
                          Text(
                            _error!,
                            style: t.bodyMedium?.copyWith(color: p.emergency),
                          ),
                        ],
                      ],
                    ),
                  ),
                  Expanded(child: _body(context, trip)),
                ],
              ),
      ),
      bottomSheet: trip == null ? null : _action(context, trip),
    );
  }

  Widget _body(BuildContext context, Trip trip) {
    final t = Theme.of(context).textTheme;
    return ListView(
      padding: const EdgeInsets.all(Wayline.spaceLg),
      children: [
        Card(
          child: Padding(
            padding: const EdgeInsets.all(Wayline.spaceLg),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                _row(t, 'Pick up', trip.pickup.name ?? 'pinned point'),
                _row(
                  t,
                  'Drop at',
                  trip.destinationMasked
                      ? 'Revealed when you start the trip'
                      : (trip.destination.name ?? 'destination area'),
                ),
                if (trip.status == TripState.inProgress ||
                    trip.status == TripState.completed)
                  _row(
                    t,
                    'Collect',
                    trip.paymentMethod == 'cash'
                        ? formatKes(trip.finalTotalMinor ?? trip.quotedMinor)
                        : 'already paid',
                  ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  Widget _row(TextTheme t, String label, String value) {
    final p = paletteFor(widget.mood);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: Wayline.spaceXs + 2),
      child: Row(
        children: [
          SizedBox(
            width: 88,
            child: Text(
              label,
              style: t.bodyLarge?.copyWith(color: p.textSecondary),
            ),
          ),
          Expanded(child: Text(value, style: t.bodyLarge)),
        ],
      ),
    );
  }

  String _headline(Trip trip) {
    return switch (trip.status) {
      TripState.driverAssigned ||
      TripState.driverEnRoute => 'Drive to the pickup',
      TripState.driverArrived => 'You are here — collect the PIN',
      TripState.inProgress => 'Trip in progress',
      TripState.completed => 'Trip complete. Asante!',
      TripState.cancelledByPassenger => 'The passenger cancelled',
      TripState.cancelledByDriver => 'Trip cancelled',
      _ => 'Your trip',
    };
  }

  double _progress(Trip trip) {
    return switch (trip.status) {
      TripState.driverAssigned || TripState.driverEnRoute => 0.3,
      TripState.driverArrived => 0.5,
      TripState.inProgress => 0.75,
      TripState.completed => 1,
      _ => 0.1,
    };
  }

  Widget _action(BuildContext context, Trip trip) {
    final t = Theme.of(context).textTheme;
    Widget filled(String label, VoidCallback onPressed) => FilledButton(
      style: FilledButton.styleFrom(
        minimumSize: const Size.fromHeight(Wayline.layoutDriverButton),
        textStyle: t.labelLarge?.copyWith(
          fontSize: Wayline.typographyDriverMinBody,
          fontWeight: FontWeight.w600,
        ),
      ),
      onPressed: _working ? null : onPressed,
      child: Text(label),
    );
    Widget quiet(String label, VoidCallback onPressed) => OutlinedButton(
      style: OutlinedButton.styleFrom(
        minimumSize: const Size.fromHeight(Wayline.layoutDriverButton),
      ),
      onPressed: _working ? null : onPressed,
      child: Text(label),
    );

    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(
          Wayline.spaceLg,
          0,
          Wayline.spaceLg,
          Wayline.spaceLg,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (trip.status == TripState.driverAssigned ||
                trip.status == TripState.driverEnRoute) ...[
              filled(
                'I have arrived',
                () => _do(() => widget.session.api.arrive(trip.id)),
              ),
              const SizedBox(height: Wayline.spaceMd),
              quiet(
                'Cannot make it',
                () => _do(() => widget.session.api.driverCancel(trip.id)),
              ),
            ],
            if (trip.status == TripState.driverArrived)
              PinPad(
                mood: widget.mood,
                entered: _pinEntered,
                onDigit: (d) {
                  setState(() {
                    final next = _pinEntered + d;
                    if (next.length <= 4) {
                      _pinEntered = next;
                    }
                  });
                },
                onBackspace: () => setState(
                  () => _pinEntered = _pinEntered.substring(
                    0,
                    _pinEntered.length - 1,
                  ),
                ),
                onSubmit: () async {
                  final pin = _pinEntered;
                  setState(() => _working = true);
                  try {
                    final next = await widget.session.api.startTrip(
                      trip.id,
                      pin,
                    );
                    if (mounted) {
                      setState(() {
                        _trip = next;
                        _pinEntered = '';
                        _working = false;
                      });
                    }
                  } on ApiException catch (e) {
                    if (mounted) {
                      setState(() {
                        _error = e.code == 'PIN_LOCKED'
                            ? 'Too many attempts — support is on it.'
                            : e.message;
                        _pinEntered = '';
                        _working = false;
                      });
                    }
                  }
                },
              ),
            if (trip.status == TripState.inProgress)
              filled(
                'Complete trip',
                () => _do(() => widget.session.api.completeTrip(trip.id)),
              ),
            if (trip.status.isTerminal) filled('Done', widget.onFinished),
            if (trip.status == TripState.offered ||
                trip.status == TripState.searching ||
                trip.status == TripState.requested ||
                trip.status == TripState.noDriver)
              Text(
                'Waiting for the platform…',
                style: t.bodyMedium?.copyWith(
                  color: paletteFor(widget.mood).textSecondary,
                ),
              ),
          ],
        ),
      ),
    );
  }
}

/// Four digits, big buttons, no keyboard popping up over the map.
class PinPad extends StatelessWidget {
  const PinPad({
    super.key,
    required this.mood,
    required this.entered,
    required this.onDigit,
    required this.onBackspace,
    required this.onSubmit,
  });

  final NjiaMood mood;
  final String entered;
  final ValueChanged<String> onDigit;
  final VoidCallback onBackspace;
  final VoidCallback onSubmit;

  @override
  Widget build(BuildContext context) {
    final p = paletteFor(mood);
    final t = Theme.of(context).textTheme;
    final ready = entered.length == 4;
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Text(
          "Enter the passenger's PIN",
          style: t.bodyLarge?.copyWith(color: p.textSecondary),
        ),
        const SizedBox(height: Wayline.spaceMd),
        Row(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            for (var i = 0; i < 4; i++)
              Container(
                width: Wayline.space3xl,
                height: Wayline.space3xl,
                margin: const EdgeInsets.all(Wayline.spaceXs),
                decoration: BoxDecoration(
                  shape: BoxShape.circle,
                  color: i < entered.length ? p.ribbon : p.elevated,
                  border: Border.fromBorderSide(BorderSide(color: p.border)),
                ),
                child: i < entered.length
                    ? Icon(Icons.check, color: p.onRibbon)
                    : null,
              ),
          ],
        ),
        const SizedBox(height: Wayline.spaceLg),
        for (final row in [
          ['1', '2', '3'],
          ['4', '5', '6'],
          ['7', '8', '9'],
          ['', '0', '⌫'],
        ])
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceEvenly,
            children: [
              for (final key in row)
                if (key.isEmpty)
                  const SizedBox(
                    width: Wayline.layoutDriverButton,
                    height: Wayline.layoutDriverButton,
                  )
                else if (key == '⌫')
                  IconButton(
                    iconSize: Wayline.typographySize4xl,
                    icon: const Icon(Icons.backspace_outlined),
                    onPressed: onBackspace,
                  )
                else
                  IconButton(
                    iconSize: Wayline.typographySize4xl,
                    icon: Text(key, style: t.headlineMedium),
                    onPressed: () => onDigit(key),
                  ),
            ],
          ),
        const SizedBox(height: Wayline.spaceLg),
        FilledButton(
          style: FilledButton.styleFrom(
            minimumSize: const Size.fromHeight(Wayline.layoutDriverButton),
          ),
          onPressed: ready ? onSubmit : null,
          child: const Text('Start trip'),
        ),
      ],
    );
  }
}
