import 'package:material_ui/material_ui.dart';
import 'package:njia_api_client/njia_api_client.dart';
import 'package:njia_ui_kit/njia_ui_kit.dart';

import '../session.dart';
import 'rate_sheet.dart';

/// "Ripoti" — the receipt drawer. Every finished trip, newest first, one page
/// at a time; a completed ride can still be rated right from its row.
class HistoryScreen extends StatefulWidget {
  const HistoryScreen({super.key, required this.session, required this.mood});

  final AppSession session;
  final NjiaMood mood;

  @override
  State<HistoryScreen> createState() => _HistoryScreenState();
}

class _HistoryScreenState extends State<HistoryScreen> {
  final _rows = <TripSummary>[];
  String? _nextBefore;
  bool _loading = true;
  bool _loadingMore = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    setState(() {
      _loading = true;
      _error = null;
    });
    try {
      final page = await widget.session.api.history();
      if (!mounted) {
        return;
      }
      setState(() {
        _rows
          ..clear()
          ..addAll(page.trips);
        _nextBefore = page.nextBefore;
        _loading = false;
      });
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _error = e.message;
          _loading = false;
        });
      }
    }
  }

  Future<void> _loadMore() async {
    final before = _nextBefore;
    if (before == null || _loadingMore) {
      return;
    }
    setState(() => _loadingMore = true);
    try {
      final page = await widget.session.api.history(before: before);
      if (!mounted) {
        return;
      }
      setState(() {
        _rows.addAll(page.trips);
        _nextBefore = page.nextBefore;
        _loadingMore = false;
      });
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _error = e.message;
          _loadingMore = false;
        });
      }
    }
  }

  Future<void> _rate(TripSummary row) async {
    await showRatingSheet(
      context: context,
      api: widget.session.api,
      mood: widget.mood,
      tripId: row.tripId,
      onRated: (stars) {
        final i = _rows.indexWhere((r) => r.tripId == row.tripId);
        if (i >= 0 && mounted) {
          // The server already has it; the drawer shows it without a refetch.
          setState(() => _rows[i] = _withStars(_rows[i], stars));
        }
      },
    );
  }

  static TripSummary _withStars(TripSummary r, int stars) => TripSummary(
    tripId: r.tripId,
    status: r.status,
    tripClass: r.tripClass,
    pickupName: r.pickupName,
    destinationName: r.destinationName,
    quotedMinor: r.quotedMinor,
    totalMinor: r.totalMinor,
    paymentMethod: r.paymentMethod,
    paymentState: r.paymentState,
    createdAt: r.createdAt,
    completedAt: r.completedAt,
    myRatingStars: stars,
  );

  @override
  Widget build(BuildContext context) {
    final p = paletteFor(widget.mood);
    final t = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(title: const Text('Your trips')),
      body: SafeArea(
        child: _loading
            ? const Center(child: CircularProgressIndicator())
            : RefreshIndicator(
                onRefresh: _load,
                child: ListView(
                  padding: const EdgeInsets.all(Wayline.spaceLg),
                  children: [
                    if (_error != null)
                      Padding(
                        padding: const EdgeInsets.only(bottom: Wayline.spaceMd),
                        child: Text(
                          _error!,
                          style: t.bodyMedium?.copyWith(color: p.emergency),
                        ),
                      ),
                    if (_rows.isEmpty && _error == null)
                      Padding(
                        padding: const EdgeInsets.only(top: Wayline.space3xl),
                        child: Column(
                          children: [
                            Icon(
                              Icons.receipt_long,
                              size: 48,
                              color: p.textSecondary,
                            ),
                            const SizedBox(height: Wayline.spaceMd),
                            Text(
                              'No trips yet. Your receipts will live here.',
                              style: t.bodyLarge?.copyWith(
                                color: p.textSecondary,
                              ),
                            ),
                          ],
                        ),
                      ),
                    for (final row in _rows) ...[
                      _receiptCard(context, row),
                      const SizedBox(height: Wayline.spaceSm),
                    ],
                    if (_nextBefore != null)
                      Padding(
                        padding: const EdgeInsets.only(top: Wayline.spaceSm),
                        child: OutlinedButton(
                          onPressed: _loadingMore ? null : _loadMore,
                          child: Text(
                            _loadingMore ? 'Loading…' : 'Show more',
                            style: t.labelLarge,
                          ),
                        ),
                      ),
                  ],
                ),
              ),
      ),
    );
  }

  Widget _receiptCard(BuildContext context, TripSummary row) {
    final p = paletteFor(widget.mood);
    final t = Theme.of(context).textTheme;
    final canRate = row.status == TripState.completed && !row.rated;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(Wayline.spaceLg),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    row.destinationName ?? 'Your destination',
                    style: t.titleMedium,
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                Text(
                  formatKes(row.totalMinor),
                  style: t.titleMedium?.copyWith(color: p.ribbon),
                ),
              ],
            ),
            const SizedBox(height: Wayline.spaceXs),
            Row(
              children: [
                Expanded(
                  child: Text(
                    '${_statusOf(row)} · ${_dayOf(row.createdAt)}',
                    style: t.bodySmall?.copyWith(color: p.textSecondary),
                  ),
                ),
                if (row.rated)
                  Text(
                    '★' * row.myRatingStars!,
                    style: t.bodyMedium?.copyWith(color: p.ribbon),
                  ),
              ],
            ),
            if (canRate)
              Padding(
                padding: const EdgeInsets.only(top: Wayline.spaceSm),
                child: Align(
                  alignment: Alignment.centerRight,
                  child: TextButton(
                    onPressed: () => _rate(row),
                    child: const Text('Rate this ride'),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }

  String _statusOf(TripSummary row) => switch (row.status) {
    TripState.completed => 'Completed',
    TripState.cancelledByPassenger => 'You cancelled',
    TripState.cancelledByDriver => 'Driver cancelled',
    _ => 'Ended',
  };

  static const _months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];

  String _dayOf(DateTime at) => '${at.day} ${_months[at.month - 1]}';
}
