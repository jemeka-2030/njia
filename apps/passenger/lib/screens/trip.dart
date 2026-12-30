import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:njia_api_client/njia_api_client.dart';
import 'package:njia_ui_kit/njia_ui_kit.dart';

import 'rate_sheet.dart';

import '../session.dart';

/// The live trip: every state the server owns, and nothing it does not.
///
/// Updates arrive over the realtime channel; a poll backs it up so a dead
/// socket can never freeze the screen. The ribbon marks the journey: the
/// one visual Njia is built on.
class TripScreen extends StatefulWidget {
  const TripScreen({
    super.key,
    required this.session,
    required this.mood,
    required this.tripId,
    this.initialPin,
    this.channel,
    required this.onDone,
  });

  final AppSession session;
  final NjiaMood mood;
  final String tripId;
  final String? initialPin;

  /// Tests stub the socket; production builds a real channel.
  final TripEvents? channel;

  final void Function() onDone;

  @override
  State<TripScreen> createState() => _TripScreenState();
}

class _TripScreenState extends State<TripScreen> {
  Trip? _trip;
  String? _pin;
  bool _working = false;
  String? _error;
  Timer? _poll;
  TripEvents? _events;
  final _timeline = <String>[];
  bool _ratingChecked = false;
  bool _canRate = false;
  bool _rated = false;
  bool _paying = false;
  String? _payError;
  bool _sosArming = false;
  bool _sosSent = false;
  String? _sosNote;

  @override
  void initState() {
    super.initState();
    _pin = widget.initialPin;
    _refresh();
    _openChannel();
    // The poll backs the socket up: a dead socket can never freeze the screen.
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
    channel.events.listen((e) {
      if (!mounted) {
        return;
      }
      _timeline.insert(0, e.type);
      _refresh(quiet: true);
    });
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
        _pin = trip.pin ?? _pin;
        _working = false;
        _error = null;
      });
      await _checkRateable(trip);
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

  /// Once the trip is over, ask the core whether this rider may still rate —
  /// exactly once, however many refreshes follow.
  Future<void> _checkRateable(Trip trip) async {
    if (_ratingChecked || trip.status != TripState.completed) {
      return;
    }
    _ratingChecked = true;
    try {
      final pair = await widget.session.api.ratingFor(widget.tripId);
      if (!mounted) {
        return;
      }
      setState(() {
        _canRate = pair.rateable && pair.passengerToDriver == null;
        _rated = pair.passengerToDriver != null;
      });
    } on ApiException {
      // Rating is a courtesy, not a requirement — silence is fine here.
    }
  }

  Future<void> _rate() async {
    await showRatingSheet(
      context: context,
      api: widget.session.api,
      mood: widget.mood,
      tripId: widget.tripId,
      onRated: (_) {
        if (mounted) {
          setState(() {
            _rated = true;
            _canRate = false;
          });
        }
      },
    );
  }

  /// The discreet SOS: armed by holding, never by a tap. The response centre
  /// receives the frozen trip; repeated holds join the open alert.
  Future<void> _armSos() async {
    // Always send: the core joins repeated alerts into one incident, so the
    // client never second-guesses a person who is holding on for help.
    try {
      await widget.session.api.sos(widget.tripId);
      if (!mounted) {
        return;
      }
      setState(() => _sosSent = true);
    } on ApiException catch (e) {
      if (mounted) {
        setState(() => _sosNote = e.message);
      }
    } on NetworkException {
      if (mounted) {
        setState(
          () => _sosNote = 'Could not reach Njia. Try again or call for help.',
        );
      }
    }
  }

  /// Starts the M-Pesa payment. The trip goes to `pending` — the honest
  /// state — and the poll brings the confirmed result.
  Future<void> _pay() async {
    setState(() {
      _paying = true;
      _payError = null;
    });
    try {
      await widget.session.api.payTrip(widget.tripId);
      if (!mounted) {
        return;
      }
      setState(() => _paying = false);
      await _refresh();
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _payError = e.message;
          _paying = false;
        });
      }
    }
  }

  Future<void> _cancel() async {
    setState(() => _working = true);
    try {
      await widget.session.api.cancelTrip(
        widget.tripId,
        reason: 'changed plans',
      );
      await _refresh();
    } on ApiException catch (e) {
      if (mounted) {
        setState(() => _error = e.message);
        _working = false;
      }
    }
  }

  Future<void> _retry() async {
    setState(() => _working = true);
    try {
      await widget.session.api.retryTrip(widget.tripId);
      await _refresh();
    } on ApiException catch (e) {
      if (mounted) {
        setState(() => _error = e.message);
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
    return Scaffold(
      appBar: AppBar(
        title: const Text('Your trip'),
        leading: trip != null && trip.live
            ? null
            : CloseButton(onPressed: widget.onDone),
      ),
      body: SafeArea(
        child: trip == null
            ? Center(
                child: _working
                    ? const CircularProgressIndicator()
                    : const Text('Loading your trip…'),
              )
            : _body(context, trip),
      ),
    );
  }

  Widget _body(BuildContext context, Trip trip) {
    final p = paletteFor(widget.mood);
    final t = Theme.of(context).textTheme;
    final view = _viewModel(trip);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Padding(
          padding: const EdgeInsets.all(Wayline.spaceLg),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                view.headline,
                style: t.headlineMedium?.copyWith(color: p.ribbon),
              ),
              const SizedBox(height: Wayline.spaceSm),
              Text(
                view.subline,
                style: t.bodyLarge?.copyWith(color: p.textSecondary),
              ),
              const SizedBox(height: Wayline.spaceLg),
              Ribbon(color: p.ribbon, progress: view.progress, height: 6),
            ],
          ),
        ),
        Expanded(
          child: ListView(
            padding: const EdgeInsets.all(Wayline.spaceLg),
            children: [
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(Wayline.spaceLg),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      _row(t, 'From', trip.pickup.name ?? 'Pinned location'),
                      _row(
                        t,
                        'To',
                        trip.destination.name ?? 'Your destination',
                      ),
                      _row(
                        t,
                        'Ride',
                        trip.tripClass == 'tatu'
                            ? 'Tatu · 3 seats'
                            : trip.tripClass == 'jamaa'
                            ? 'Jamaa · family'
                            : 'Bora · premium',
                      ),
                      _row(
                        t,
                        'Pay',
                        trip.paymentMethod == 'cash'
                            ? 'Cash to the driver'
                            : 'M-Pesa',
                      ),
                      if (trip.finalTotalMinor != null)
                        _row(t, 'Total', formatKes(trip.finalTotalMinor!)),
                      _row(t, 'Payment', switch (trip.paymentState) {
                        'paid' => 'Paid ✓',
                        'pending' => 'Waiting for M-Pesa…',
                        'failed' => 'M-Pesa failed',
                        _ =>
                          trip.paymentMethod == 'mpesa'
                              ? 'M-Pesa after the ride'
                              : 'Cash to the driver',
                      }),
                    ],
                  ),
                ),
              ),
              if (trip.fareChange != null &&
                  trip.fareChange!.requiresExplanation) ...[
                const SizedBox(height: Wayline.spaceLg),
                _fareChangeCard(context, trip.fareChange!),
              ],
              if (view.showPin) ...[
                const SizedBox(height: Wayline.spaceLg),
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(Wayline.spaceLg),
                    child: Column(
                      children: [
                        Text(
                          'Show this PIN to your driver',
                          style: t.bodyMedium?.copyWith(color: p.textSecondary),
                        ),
                        const SizedBox(height: Wayline.spaceSm),
                        Text(
                          _pin ?? '····',
                          style: t.displayLarge?.copyWith(
                            color: p.ribbon,
                            letterSpacing: 12,
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ],
              if (_error != null) ...[
                const SizedBox(height: Wayline.spaceLg),
                Text(
                  _error!,
                  style: t.bodyMedium?.copyWith(color: p.emergency),
                ),
              ],
              if (_payError != null) ...[
                const SizedBox(height: Wayline.spaceLg),
                Text(
                  _payError!,
                  style: t.bodyMedium?.copyWith(color: p.emergency),
                ),
              ],
              if (_timeline.isNotEmpty) ...[
                const SizedBox(height: Wayline.spaceLg),
                for (final line in _timeline.take(4))
                  Text(
                    line,
                    style: t.bodySmall?.copyWith(color: p.textSecondary),
                  ),
              ],
            ],
          ),
        ),
        if (trip.live) ...[
          Padding(
            padding: const EdgeInsets.fromLTRB(
              Wayline.spaceLg,
              0,
              Wayline.spaceLg,
              Wayline.spaceSm,
            ),
            child: _SosHold(
              mood: widget.mood,
              arming: _sosArming,
              armed: _sosSent,
              note: _sosNote,
              onHoldStart: () => setState(() => _sosArming = true),
              onHoldEnd: () => setState(() => _sosArming = false),
              onArmed: _armSos,
            ),
          ),
        ],
        _actions(context, trip),
      ],
    );
  }

  Widget _row(TextTheme t, String label, String value) {
    final p = paletteFor(widget.mood);
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: Wayline.spaceXs + 2),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 64,
            child: Text(
              label,
              style: t.bodyMedium?.copyWith(color: p.textSecondary),
            ),
          ),
          Expanded(child: Text(value, style: t.bodyMedium)),
        ],
      ),
    );
  }

  Widget _actions(BuildContext context, Trip trip) {
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(
          Wayline.spaceLg,
          0,
          Wayline.spaceLg,
          Wayline.spaceLg,
        ),
        child: Row(
          children: [
            if (trip.status.cancellable)
              Expanded(
                child: OutlinedButton(
                  onPressed: _working ? null : _cancel,
                  child: const Text('Cancel'),
                ),
              ),
            if (trip.status == TripState.noDriver) ...[
              Expanded(
                child: OutlinedButton(
                  onPressed: _working ? null : widget.onDone,
                  child: const Text('Leave'),
                ),
              ),
              const SizedBox(width: Wayline.spaceMd),
              Expanded(
                flex: 2,
                child: FilledButton(
                  onPressed: _working ? null : _retry,
                  child: const Text('Try again'),
                ),
              ),
            ],
            if (trip.status.isTerminal) ...[
              if (_canRate && !_rated) ...[
                Expanded(
                  child: OutlinedButton(
                    onPressed: _working ? null : _rate,
                    child: const Text('Rate your driver'),
                  ),
                ),
                const SizedBox(width: Wayline.spaceMd),
              ],
              if (_needsMpesa(trip)) ...[
                Expanded(
                  child: OutlinedButton(
                    onPressed: _working || _paying ? null : _pay,
                    child: Text(
                      _paying
                          ? 'Sending…'
                          : trip.paymentState == 'failed'
                          ? 'Try again'
                          : 'Pay with M-Pesa',
                    ),
                  ),
                ),
                const SizedBox(width: Wayline.spaceMd),
              ],
              Expanded(
                child: FilledButton(
                  onPressed: widget.onDone,
                  child: const Text('Done'),
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }

  /// The fare-lock promise, kept after the ride: any change, line by line.
  Widget _fareChangeCard(BuildContext context, FareChange change) {
    final p = paletteFor(widget.mood);
    final t = Theme.of(context).textTheme;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(Wayline.spaceLg),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text('Why your fare changed', style: t.titleMedium),
            const SizedBox(height: Wayline.spaceXs),
            Text(
              'You were quoted ${formatKes(change.quotedMinor)}; the ride came to '
              '${formatKes(change.actualMinor)}.',
              style: t.bodySmall?.copyWith(color: p.textSecondary),
            ),
            const SizedBox(height: Wayline.spaceMd),
            for (final line in change.lines.where((l) => l.deltaMinor != 0))
              Padding(
                padding: const EdgeInsets.symmetric(vertical: 2),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        line.label.isEmpty ? line.code : line.label,
                        style: t.bodyMedium,
                      ),
                    ),
                    Text(
                      line.deltaMinor > 0
                          ? '+${formatKes(line.deltaMinor)}'
                          : formatKes(line.deltaMinor),
                      style: t.bodyMedium?.copyWith(
                        color: line.deltaMinor > 0 ? p.emergency : p.ribbon,
                      ),
                    ),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }

  /// M-Pesa trips that have not been paid or are stuck get a pay button.
  bool _needsMpesa(Trip trip) =>
      trip.paymentMethod == 'mpesa' &&
      (trip.paymentState == 'unpaid' || trip.paymentState == 'failed');

  ({String headline, String subline, double progress, bool showPin}) _viewModel(
    Trip trip,
  ) {
    return switch (trip.status) {
      TripState.requested || TripState.searching || TripState.offered => (
        headline: 'Looking for your driver',
        subline: 'We are asking the closest drivers. You can still cancel.',
        progress: 0.08,
        showPin: false,
      ),
      TripState.driverAssigned => (
        headline: 'Driver found',
        subline: 'They are on their way to pick you up.',
        progress: 0.3,
        showPin: true,
      ),
      TripState.driverEnRoute => (
        headline: 'On the way',
        subline: 'Your driver is heading to your pickup point.',
        progress: 0.4,
        showPin: true,
      ),
      TripState.driverArrived => (
        headline: 'Your driver is here',
        subline: 'Check the plate, share the PIN, and board.',
        progress: 0.55,
        showPin: true,
      ),
      TripState.inProgress => (
        headline: 'In progress',
        subline: 'Sit back — the fare you saw is the fare you pay.',
        progress: 0.75,
        showPin: false,
      ),
      TripState.completed => (
        headline: 'Arrived. Asante!',
        subline: switch (trip.paymentMethod == 'mpesa'
            ? trip.paymentState
            : 'cash') {
          'cash' =>
            'Pay ${formatKes(trip.finalTotalMinor ?? trip.quotedMinor)} in cash to the driver.',
          'pending' =>
            'M-Pesa sent — waiting for confirmation. Keep the app open.',
          'paid' => 'Paid by M-Pesa. Asante!',
          'failed' => 'M-Pesa did not go through. Try paying again.',
          _ =>
            'Pay ${formatKes(trip.finalTotalMinor ?? trip.quotedMinor)} by M-Pesa when you are ready.',
        },
        progress: 1,
        showPin: false,
      ),
      TripState.noDriver => (
        headline: 'No driver nearby',
        subline: 'You can try again right away.',
        progress: 0.08,
        showPin: false,
      ),
      TripState.cancelledByPassenger => (
        headline: 'Trip cancelled',
        subline: trip.cancelReason ?? '',
        progress: 0.08,
        showPin: false,
      ),
      TripState.cancelledByDriver => (
        headline: 'Your driver had to cancel',
        subline: 'We can look for another driver right away.',
        progress: 0.08,
        showPin: false,
      ),
      TripState.unknown => (
        headline: 'Updating…',
        subline: '',
        progress: 0.08,
        showPin: false,
      ),
    };
  }
}

/// The SOS cap: hold for three seconds to arm — a tap never sends it, so a
/// bump in the car never summons the response centre by accident.
class _SosHold extends StatefulWidget {
  const _SosHold({
    required this.mood,
    required this.arming,
    required this.armed,
    required this.note,
    required this.onHoldStart,
    required this.onHoldEnd,
    required this.onArmed,
  });

  final NjiaMood mood;
  final bool arming;
  final bool armed;
  final String? note;
  final void Function() onHoldStart;
  final void Function() onHoldEnd;
  final Future<void> Function() onArmed;

  @override
  State<_SosHold> createState() => _SosHoldState();
}

class _SosHoldState extends State<_SosHold> {
  static const _armFor = Duration(seconds: 3);
  Timer? _timer;

  void _start() {
    widget.onHoldStart();
    _timer?.cancel();
    _timer = Timer(_armFor, () => widget.onArmed());
  }

  void _cancel() {
    widget.onHoldEnd();
    _timer?.cancel();
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final p = paletteFor(widget.mood);
    final t = Theme.of(context).textTheme;
    final note =
        widget.note ??
        (widget.armed
            ? 'The response centre has your trip details.'
            : 'Hold 3 seconds to alert the response centre');
    return GestureDetector(
      onLongPressStart: (_) => _start(),
      onLongPressEnd: (_) => _cancel(),
      onLongPressCancel: _cancel,
      child: Container(
        padding: const EdgeInsets.symmetric(
          horizontal: Wayline.spaceMd,
          vertical: Wayline.spaceSm,
        ),
        decoration: BoxDecoration(
          border: Border.all(color: p.emergency),
          borderRadius: BorderRadius.circular(Wayline.radiusPill),
        ),
        child: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(
              widget.armed
                  ? Icons.shield_outlined
                  : Icons.warning_amber_rounded,
              size: 18,
              color: p.emergency,
            ),
            const SizedBox(width: Wayline.spaceSm),
            Expanded(
              child: Text(
                note,
                style: t.bodySmall?.copyWith(color: p.emergency),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
