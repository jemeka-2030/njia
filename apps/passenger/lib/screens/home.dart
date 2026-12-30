import 'package:material_ui/material_ui.dart';
import 'package:njia_api_client/njia_api_client.dart';
import 'package:njia_ui_kit/njia_ui_kit.dart';

import '../session.dart';
import 'history.dart';

/// "Wapi?" — pick where you are going, see the price before you ride.
///
/// Destinations come from the seeded Stages and from the passenger's saved
/// places; a saved place keeps its Stage pin so the driver gets the same
/// named pickup point the rider chose.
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
  List<SavedPlace> _places = [];
  Place? _destination;
  String _tripClass = 'tatu';
  String _paymentMethod = 'cash';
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
      // Saved places are a convenience — a failure there must not block booking.
      List<SavedPlace> places = [];
      try {
        places = await widget.session.api.places();
      } catch (_) {
        // Keep the drawer empty; refresh will try again.
      }
      if (!mounted) {
        return;
      }
      setState(() {
        _stages = stages;
        _places = places;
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

  Future<void> _quoteFor(Place destination, String tripClass) async {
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
        destination: destination,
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
        paymentMethod: _paymentMethod,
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
      if (mounted) {
        setState(() => _error = 'Cannot reach Njia: ${e.message}');
      }
    } finally {
      if (mounted) {
        setState(() => _working = false);
      }
    }
  }

  /// Saves the selected destination under a name the rider chooses.
  Future<void> _savePlace() async {
    final destination = _destination;
    if (destination == null) {
      return;
    }
    final name = await _askForPlaceName();
    if (name == null || name.trim().isEmpty) {
      return;
    }
    try {
      await widget.session.api.savePlace(
        name: name.trim(),
        lat: destination.lat,
        lng: destination.lng,
        stageId: destination.stageId,
      );
      await _loadPlaces();
    } on ApiException catch (e) {
      if (mounted) {
        setState(() => _error = e.message);
      }
    }
  }

  Future<void> _loadPlaces() async {
    try {
      final places = await widget.session.api.places();
      if (mounted) {
        setState(() => _places = places);
      }
    } catch (_) {
      // Best effort — the chips stay as they are.
    }
  }

  Future<void> _removePlace(SavedPlace place) async {
    try {
      await widget.session.api.deletePlace(place.id);
      await _loadPlaces();
    } on ApiException catch (e) {
      if (mounted) {
        setState(() => _error = e.message);
      }
    }
  }

  Future<String?> _askForPlaceName() async {
    final controller = TextEditingController();
    final name = await _askForPlaceNameWith(controller);
    // The dialog's exit animation still reads the controller for a moment —
    // releasing it immediately would throw "used after being disposed".
    await Future<void>.delayed(const Duration(milliseconds: 400));
    controller.dispose();
    return name;
  }

  Future<String?> _askForPlaceNameWith(TextEditingController controller) {
    return showDialog<String>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Save this place'),
        content: TextField(
          controller: controller,
          autofocus: true,
          maxLength: 40,
          decoration: const InputDecoration(labelText: 'Name, like “Home”'),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(dialogContext).pop(controller.text),
            child: const Text('Save'),
          ),
        ],
      ),
    );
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
            tooltip: 'Your trips',
            icon: const Icon(Icons.receipt_long),
            onPressed: () => Navigator.of(context).push(
              MaterialPageRoute<void>(
                builder: (_) =>
                    HistoryScreen(session: widget.session, mood: widget.mood),
              ),
            ),
          ),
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
                              selected: _destination?.stageId == s.id,
                              onSelected: (_) => _quoteFor(
                                Place(
                                  lat: s.lat,
                                  lng: s.lng,
                                  name: s.name,
                                  stageId: s.id,
                                ),
                                _tripClass,
                              ),
                            ),
                        ],
                      ),
                    if (_places.isNotEmpty) ...[
                      const SizedBox(height: Wayline.spaceLg),
                      Text(
                        'Saved places',
                        style: t.labelLarge?.copyWith(color: p.textSecondary),
                      ),
                      const SizedBox(height: Wayline.spaceSm),
                      Wrap(
                        spacing: Wayline.spaceSm,
                        runSpacing: Wayline.spaceSm,
                        children: [
                          for (final place in _places)
                            InputChip(
                              avatar: const Icon(Icons.bookmark, size: 18),
                              label: Text(place.name),
                              onPressed: () => _quoteFor(
                                Place(
                                  lat: place.lat,
                                  lng: place.lng,
                                  name: place.name,
                                  stageId: place.stageId,
                                ),
                                _tripClass,
                              ),
                              onDeleted: () => _removePlace(place),
                            ),
                        ],
                      ),
                    ],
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
                      const SizedBox(height: Wayline.spaceMd),
                      SegmentedButton<String>(
                        segments: const [
                          ButtonSegment(value: 'cash', label: Text('Cash')),
                          ButtonSegment(value: 'mpesa', label: Text('M-Pesa')),
                        ],
                        selected: {_paymentMethod},
                        onSelectionChanged: (sel) =>
                            setState(() => _paymentMethod = sel.first),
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
                Text(
                  _destination!.name ?? 'Your destination',
                  style: t.titleLarge,
                ),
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
            const SizedBox(height: Wayline.spaceXs),
            Text(
              _paymentMethod == 'cash'
                  ? 'Cash to your driver when you arrive.'
                  : 'M-Pesa after the ride — you will confirm it in the app.',
              style: t.bodySmall?.copyWith(color: p.textSecondary),
            ),
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(
                onPressed: _savePlace,
                icon: const Icon(Icons.bookmark_add, size: 18),
                label: const Text('Save as place'),
              ),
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
