import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:njia_api_client/njia_api_client.dart';
import 'package:njia_ui_kit/njia_ui_kit.dart';

import '../session.dart';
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
      if (!mounted) {
        return;
      }
      setState(() {
        _me = me;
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

  Future<void> _toggle() async {
    final me = _me;
    if (me == null) {
      return;
    }
    final online = me.online;
    if (!online && !me.canGoOnline) {
      setState(
        () => _error = me.restReason ?? 'You need to rest before going online.',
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
    return Scaffold(
      appBar: AppBar(
        title: const Text('Njia Driver'),
        actions: [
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
}
