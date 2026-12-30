import 'package:material_ui/material_ui.dart';
import 'package:njia_api_client/njia_api_client.dart';
import 'package:njia_ui_kit/njia_ui_kit.dart';

import '../session.dart';

/// "Wapi?" — pick where you are going, see the price before you ride.
///
/// The pickup in this phase is the CBD reference point; the destination comes
/// from the seeded Stages. Phase 6 replaces the pickup with GPS and adds
/// search, saved places and recent trips.
class HomeScreen extends StatefulWidget {
  const HomeScreen({
    super.key,
    required this.session,
    required this.mood,
    required this.onOpenTrip,
  });

  final AppSession session;
  final NjiaMood mood;
  final void Function(Trip trip, String? pin) onOpenTrip;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends State<HomeScreen> {
  static const _pickup = Place(lat: -1.2921, lng: 36.8219, name: 'CBD');

  List<Stage> _stages = [];
  Stage? _destination;
  String _tripClass = 'tatu';
  Quote? _quote;
  bool _loading = true;
  bool _working = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    try {
      final stages = await widget.session.api.stages();
      if (!mounted) {
        return;
      }
      setState(() {
        _stages = stages;
        _loading = false;
      });
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _error = e.message;
          _loading = false;
        });
      }
    } on NetworkException catch (e) {
      if (mounted) {
        setState(() {
          _error = 'Cannot reach Njia: ${e.message}';
          _loading = false;
        });
      }
    }
  }

  Future<void> _quoteFor(Stage destination, String tripClass) async {
    setState(() {
      _working = true;
      _error = null;
      _quote = null;
      _destination = destination;
      _tripClass = tripClass;
    });
    try {
      final q = await widget.session.api.quote(
        origin: _pickup,
        destination: Place(
          lat: destination.lat,
          lng: destination.lng,
          name: destination.name,
          stageId: destination.id,
        ),
        tripClass: tripClass,
      );
      if (mounted) {
        setState(() => _quote = q);
      }
    } on ApiException catch (e) {
      if (mounted) {
        setState(() => _error = e.message);
      }
    } on NetworkException catch (e) {
      if (mounted) {
        setState(() => _error = 'Cannot reach Njia: ${e.message}');
      }
    } finally {
      if (mounted) {
        setState(() => _working = false);
      }
    }
  }

  Future<void> _book() async {
    final q = _quote;
    if (q == null) {
      return;
    }
    setState(() => _working = true);
    try {
      final trip = await widget.session.api.book(
        quoteId: q.id,
        paymentMethod: 'cash',
      );
      if (!mounted) {
        return;
      }
      widget.onOpenTrip(trip, trip.pin);
    } on ApiException catch (e) {
      // An expired quote is not an error to show — it is a price to fetch again.
      if (e.code == 'QUOTE_EXPIRED' || e.code == 'QUOTE_OUTDATED') {
        await _quoteFor(_destination!, _tripClass);
        return;
      }
      setState(() => _error = e.message);
    } on NetworkException catch (e) {
      setState(() => _error = 'Cannot reach Njia: ${e.message}');
    } finally {
      if (mounted) {
        setState(() => _working = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = paletteFor(widget.mood);
    final t = Theme.of(context).textTheme;
    return Scaffold(
      appBar: AppBar(
        title: const Text('Wapi?'),
        actions: [
          IconButton(
            tooltip: 'Sign out',
            icon: const Icon(Icons.logout),
            onPressed: () async {
              await widget.session.signOut();
            },
          ),
        ],
      ),
      body: SafeArea(
        child: _loading
            ? const Center(child: CircularProgressIndicator())
            : RefreshIndicator(
                onRefresh: _load,
                child: ListView(
                  padding: const EdgeInsets.all(Wayline.spaceLg),
                  children: [
                    Text('Where are you going?', style: t.headlineMedium),
                    const SizedBox(height: Wayline.spaceMd),
                    if (_stages.isEmpty)
                      Card(
                        child: Padding(
                          padding: const EdgeInsets.all(Wayline.spaceLg),
                          child: Text(
                            'No stages are configured yet. Run the seed and try again.',
                            style: t.bodyLarge?.copyWith(
                              color: p.textSecondary,
                            ),
                          ),
                        ),
                      )
                    else
                      Wrap(
                        spacing: Wayline.spaceSm,
                        runSpacing: Wayline.spaceSm,
                        children: [
                          for (final s in _stages)
                            ChoiceChip(
                              label: Text(s.name),
                              selected: _destination?.id == s.id,
                              onSelected: (_) => _quoteFor(s, _tripClass),
                            ),
                        ],
                      ),
                    if (_destination != null) ...[
                      const SizedBox(height: Wayline.spaceLg),
                      SegmentedButton<String>(
                        segments: const [
                          ButtonSegment(value: 'tatu', label: Text('Tatu')),
                          ButtonSegment(value: 'jamaa', label: Text('Jamaa')),
                          ButtonSegment(value: 'bora', label: Text('Bora')),
                        ],
                        selected: {_tripClass},
                        onSelectionChanged: (sel) =>
                            _quoteFor(_destination!, sel.first),
                      ),
                    ],
                    if (_working) ...[
                      const SizedBox(height: Wayline.spaceLg),
                      const Center(child: CircularProgressIndicator()),
                    ],
                    if (_error != null) ...[
                      const SizedBox(height: Wayline.spaceLg),
                      Text(
                        _error!,
                        style: t.bodyMedium?.copyWith(color: p.emergency),
                      ),
                    ],
                    if (_quote != null) _quoteCard(context, _quote!),
                  ],
                ),
              ),
      ),
      bottomSheet: _quote == null || _working ? null : _bookBar(context),
    );
  }

  Widget _quoteCard(BuildContext context, Quote q) {
    final p = paletteFor(widget.mood);
    final t = Theme.of(context).textTheme;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(Wayline.spaceLg),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text(_destination!.name, style: t.titleLarge),
                Text(
                  formatKes(q.totalMinor),
                  style: t.headlineMedium?.copyWith(color: p.ribbon),
                ),
              ],
            ),
            const SizedBox(height: Wayline.spaceMd),
            Ribbon(color: p.ribbon, progress: 0.1, height: 3),
            const SizedBox(height: Wayline.spaceMd),
            for (final line in q.lines)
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
                      formatKes(line.amountMinor),
                      style: t.bodyMedium?.copyWith(color: p.textSecondary),
                    ),
                  ],
                ),
              ),
            const SizedBox(height: Wayline.spaceSm),
            Text(
              q.expired
                  ? 'This price expired — tap it again for a fresh one.'
                  : 'Fixed until ${TimeOfDay.fromDateTime(q.expiresAt).format(context)}. No surge.',
              style: t.bodySmall?.copyWith(color: p.textSecondary),
            ),
          ],
        ),
      ),
    );
  }

  Widget _bookBar(BuildContext context) {
    final t = Theme.of(context).textTheme;
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(
          Wayline.spaceLg,
          0,
          Wayline.spaceLg,
          Wayline.spaceLg,
        ),
        child: FilledButton(
          style: FilledButton.styleFrom(
            minimumSize: const Size.fromHeight(Wayline.layoutMinTarget),
          ),
          onPressed: _working ? null : _book,
          child: Text(
            'Book $_tripClass · ${formatKes(_quote!.totalMinor)}',
            style: t.labelLarge,
          ),
        ),
      ),
    );
  }
}
