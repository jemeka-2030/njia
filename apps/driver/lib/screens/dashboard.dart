import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:njia_api_client/njia_api_client.dart';
import 'package:njia_ui_kit/njia_ui_kit.dart';

import '../session.dart';
import 'documents.dart';
import 'offer.dart';

/// "Unachukua" — what you take home today, and one big switch.
///
/// While online with no active trip, the app polls for an offer every two
/// seconds; an offer takes over the screen with its countdown.
class DashboardScreen extends StatefulWidget {
  const DashboardScreen({
    super.key,
    required this.session,
    required this.mood,
    required this.onActiveTrip,
    required this.onForcedOffline,
  });

  final AppSession session;
  final NjiaMood mood;
  final void Function(String tripId) onActiveTrip;
  final void Function(String reason) onForcedOffline;

  @override
  State<DashboardScreen> createState() => _DashboardScreenState();
}

class _DashboardScreenState extends State<DashboardScreen> {
  DriverSummary? _me;
  DriverEarnings? _week;
  bool _requestingPayout = false;
  String? _payoutNote;
  bool _working = false;
  String? _error;
  Timer? _offerPoll;

  @override
  void initState() {
    super.initState();
    _refresh();
  }

  @override
  void dispose() {
    _offerPoll?.cancel();
    super.dispose();
  }

  Future<void> _refresh() async {
    try {
      final me = await widget.session.api.driverSummary();
      // The week's take-home is one extra read; a failure there must not
      // block the dashboard.
      DriverEarnings? week;
      try {
        week = await widget.session.api.earnings();
      } catch (_) {
        // Keep the previous week's numbers; the poll refreshes them too.
      }
      if (!mounted) {
        return;
      }
      setState(() {
        _me = me;
        _week = week;
        _error = null;
      });
      _syncPolling(me);
      if (me.activeTripId != null) {
        widget.onActiveTrip(me.activeTripId!);
      }
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
    } on NetworkException catch (e) {
      if (mounted) setState(() => _error = 'Cannot reach Njia: ${e.message}');
    }
  }

  /// Offer polling runs only while online and free — the phone earns its
  /// battery the rest of the time.
  void _syncPolling(DriverSummary me) {
    if (me.online && me.activeTripId == null) {
      _offerPoll ??= Timer.periodic(
        const Duration(seconds: 2),
        (_) => _checkOffer(),
      );
    } else {
      _offerPoll?.cancel();
      _offerPoll = null;
    }
  }

  Future<void> _checkOffer() async {
    try {
      final offer = await widget.session.api.currentOffer();
      if (offer == null || !mounted) {
        return;
      }
      _offerPoll?.cancel();
      _offerPoll = null;
      final accepted = await showOfferSheet(context, widget.mood, offer);
      if (accepted != null) {
        setState(() => _working = true);
        try {
          final trip = await widget.session.api.acceptOffer(offer.offerId);
          if (!mounted) {
            return;
          }
          widget.onActiveTrip(trip.id);
        } on ApiException catch (e) {
          // The atomic claim lost the race, or the offer expired: back to work.
          setState(() => _error = e.message);
        } finally {
          if (mounted) setState(() => _working = false);
        }
      } else {
        _refresh();
      }
    } on ApiException catch (_) {
      // A failed poll is a lost tick, not a lost app.
    } on NetworkException {
      // Offline ticks are skipped; the next poll tries again.
    }
  }

  /// The driver asks the money desk for what they are owed. Staff approve;
  /// the provider pays; the wallet settles when the callback says so.
  Future<void> _requestPayout() async {
    setState(() {
      _requestingPayout = true;
      _payoutNote = null;
    });
    try {
      final request = await widget.session.api.requestPayout();
      if (!mounted) {
        return;
      }
      setState(
        () => _payoutNote =
            'Requested ${formatKes(request.amountMinor)}. The money desk approves it, then M-Pesa sends it.',
      );
    } on ApiException catch (e) {
      if (mounted) {
        setState(() => _payoutNote = e.message);
      }
    } on NetworkException catch (e) {
      if (mounted) {
        setState(() => _payoutNote = 'Cannot reach Njia: ${e.message}');
      }
    } finally {
      if (mounted) {
        setState(() => _requestingPayout = false);
      }
    }
  }

  Future<void> _toggle() async {
    final me = _me;
    if (me == null) {
      return;
    }
    final online = me.online;
    if (!online && !me.canGoOnline) {
      setState(
        () => _error = me.restLockedUntil != null
            ? 'You need to rest before going online. Rest until ${_clockOf(me.restLockedUntil!)}.'
            : (me.restReason ?? 'You need to rest before going online.'),
      );
      return;
    }
    setState(() => _working = true);
    try {
      final next = await widget.session.api.setAvailability(!online);
      if (!mounted) {
        return;
      }
      setState(() => _me = next);
      _syncPolling(next);
    } on ApiException catch (e) {
      if (mounted) setState(() => _error = e.message);
      if (e.code == 'REST_LOCKED') {
        widget.onForcedOffline(e.message);
      }
    } on NetworkException catch (e) {
      if (mounted) setState(() => _error = 'Cannot reach Njia: ${e.message}');
    } finally {
      if (mounted) setState(() => _working = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = paletteFor(widget.mood);
    final t = Theme.of(context).textTheme;
    final me = _me;
    final week = _week;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Njia Driver'),
        actions: [
          IconButton(
            tooltip: 'Your documents',
            icon: const Icon(Icons.badge_outlined),
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute<void>(
                builder: (_) =>
                    DocumentsScreen(session: widget.session, mood: widget.mood),
              ),
            ),
          ),
          IconButton(
            tooltip: 'How offers work',
            icon: const Icon(Icons.help_outline),
            onPressed: () => _showHowOffersWork(context),
          ),
          IconButton(
            tooltip: 'Sign out',
            icon: const Icon(Icons.logout),
            onPressed: () async => widget.session.signOut(),
          ),
        ],
      ),
      body: SafeArea(
        child: me == null
            ? Center(
                child: _working
                    ? const CircularProgressIndicator()
                    : const Text('Loading…'),
              )
            : ListView(
                padding: const EdgeInsets.all(Wayline.spaceLg),
                children: [
                  // Take-home first: the net number is the hero.
                  Text(
                    'Unachukua',
                    style: t.titleLarge?.copyWith(color: p.textSecondary),
                  ),
                  const SizedBox(height: Wayline.spaceXs),
                  FittedBox(
                    fit: BoxFit.scaleDown,
                    alignment: AlignmentDirectional.centerStart,
                    child: Text(
                      formatKes(me.todayNetMinor),
                      style: t.displayLarge?.copyWith(color: p.ribbon),
                    ),
                  ),
                  const SizedBox(height: Wayline.spaceLg),
                  if (me.restLockedUntil != null) ...[
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(Wayline.spaceLg),
                        child: Row(
                          children: [
                            Icon(Icons.hotel, color: p.emergency),
                            const SizedBox(width: Wayline.spaceMd),
                            Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    'Rest until ${_clockOf(me.restLockedUntil!)}',
                                    style: t.titleMedium,
                                  ),
                                  const SizedBox(height: Wayline.spaceXs),
                                  Text(
                                    'You have reached the 8-hour driving limit. Rest well — the road is here after.',
                                    style: t.bodySmall?.copyWith(
                                      color: p.textSecondary,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: Wayline.spaceLg),
                  ],
                  if (week != null) ...[
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(Wayline.spaceLg),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    'This week',
                                    style: t.bodyLarge?.copyWith(
                                      color: p.textSecondary,
                                    ),
                                  ),
                                ),
                                Text(
                                  formatKes(week.weekNetMinor),
                                  style: t.titleLarge?.copyWith(
                                    color: p.ribbon,
                                  ),
                                ),
                              ],
                            ),
                            if (week.trips.isNotEmpty) ...[
                              const SizedBox(height: Wayline.spaceMd),
                              for (final trip in week.trips.take(5))
                                Padding(
                                  padding: const EdgeInsets.symmetric(
                                    vertical: 2,
                                  ),
                                  child: Row(
                                    children: [
                                      Expanded(
                                        child: Text(
                                          trip.destinationName ??
                                              'Completed trip',
                                          style: t.bodyMedium,
                                          overflow: TextOverflow.ellipsis,
                                        ),
                                      ),
                                      Text(
                                        formatKes(trip.netMinor),
                                        style: t.bodyMedium?.copyWith(
                                          color: p.textSecondary,
                                        ),
                                      ),
                                    ],
                                  ),
                                ),
                            ],
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: Wayline.spaceLg),
                  ],
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(Wayline.spaceLg),
                      child: Column(
                        children: [
                          _walletRow(t, 'Payout due', me.wallet.payoutDueMinor),
                          _walletRow(
                            t,
                            'Cash you hold',
                            me.wallet.cashHeldMinor,
                          ),
                          _walletRow(t, 'Verified', me.status),
                          if (me.wallet.payoutDueMinor > 0)
                            Align(
                              alignment: AlignmentDirectional.centerEnd,
                              child: TextButton(
                                onPressed: _requestingPayout
                                    ? null
                                    : _requestPayout,
                                child: Text(
                                  _requestingPayout
                                      ? 'Requesting…'
                                      : 'Request payout',
                                ),
                              ),
                            ),
                          if (_payoutNote != null)
                            Padding(
                              padding: const EdgeInsets.only(
                                top: Wayline.spaceSm,
                              ),
                              child: Text(
                                _payoutNote!,
                                style: t.bodySmall?.copyWith(
                                  color: p.textSecondary,
                                ),
                              ),
                            ),
                        ],
                      ),
                    ),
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
      bottomSheet: me == null
          ? null
          : SafeArea(
              child: Padding(
                padding: const EdgeInsets.fromLTRB(
                  Wayline.spaceLg,
                  0,
                  Wayline.spaceLg,
                  Wayline.spaceLg,
                ),
                child: SizedBox(
                  width: double.infinity,
                  child: FilledButton.icon(
                    style: FilledButton.styleFrom(
                      minimumSize: const Size.fromHeight(
                        Wayline.layoutDriverButton,
                      ),
                      textStyle: t.labelLarge?.copyWith(
                        fontSize: Wayline.typographyDriverMinBody,
                        fontWeight: FontWeight.w600,
                      ),
                      backgroundColor: me.online ? p.elevated : null,
                    ),
                    onPressed: _working ? null : _toggle,
                    icon: Icon(
                      me.online
                          ? Icons.stop_circle_outlined
                          : Icons.play_circle_fill,
                    ),
                    label: Text(me.online ? 'Go offline' : 'Go online'),
                  ),
                ),
              ),
            ),
    );
  }

  Widget _walletRow(TextTheme t, String label, Object value) => Padding(
    padding: const EdgeInsets.symmetric(vertical: Wayline.spaceXs + 2),
    child: Row(
      children: [
        Expanded(child: Text(label, style: t.bodyLarge)),
        Text(
          value is int ? formatKes(value) : value.toString(),
          style: t.bodyLarge?.copyWith(color: p.textSecondary),
        ),
      ],
    ),
  );

  WaylinePalette get p => paletteFor(widget.mood);

  String _clockOf(DateTime at) =>
      '${at.hour.toString().padLeft(2, '0')}:${at.minute.toString().padLeft(2, '0')}';

  /// The fair queue, in the words the platform promises drivers.
  void _showHowOffersWork(BuildContext context) {
    final p = paletteFor(widget.mood);
    final t = Theme.of(context).textTheme;
    showModalBottomSheet<void>(
      context: context,
      builder: (sheetContext) => SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(Wayline.spaceLg),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text('How offers work', style: t.titleLarge),
              const SizedBox(height: Wayline.spaceMd),
              Text(
                'Offers go out one driver at a time. The line-up ranks by four '
                'things, in order:',
                style: t.bodyMedium?.copyWith(color: p.textSecondary),
              ),
              const SizedBox(height: Wayline.spaceMd),
              _howRow(
                t,
                p,
                'Closest',
                'The shortest road distance to your pickup point.',
              ),
              _howRow(
                t,
                p,
                'Waited longest',
                'Time since your last completed trip or since you came online.',
              ),
              _howRow(
                t,
                p,
                'Acceptance',
                'How often you accept offers over the last 7 days.',
              ),
              _howRow(
                t,
                p,
                'Ratings',
                "Your riders' stars over the last 30 days — new drivers "
                    'start neutral, never punished.',
              ),
              const SizedBox(height: Wayline.spaceMd),
              Text(
                'Declining is free and never moves you to the back of the line.',
                style: t.bodyMedium?.copyWith(color: p.textSecondary),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _howRow(TextTheme t, WaylinePalette p, String title, String body) =>
      Padding(
        padding: const EdgeInsets.symmetric(vertical: Wayline.spaceXs),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            SizedBox(width: 128, child: Text(title, style: t.bodyLarge)),
            Expanded(
              child: Text(
                body,
                style: t.bodyMedium?.copyWith(color: p.textSecondary),
              ),
            ),
          ],
        ),
      );
}
