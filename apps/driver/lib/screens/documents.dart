import 'package:material_ui/material_ui.dart';
import 'package:njia_api_client/njia_api_client.dart';
import 'package:njia_ui_kit/njia_ui_kit.dart';

import '../session.dart';

/// "Kabila la nyaraka" — the documents shelf. Every document with its badge,
/// and the required ones still missing, so nothing expires by surprise.
class DocumentsScreen extends StatefulWidget {
  const DocumentsScreen({super.key, required this.session, required this.mood});

  final AppSession session;
  final NjiaMood mood;

  @override
  State<DocumentsScreen> createState() => _DocumentsScreenState();
}

class _DocumentsScreenState extends State<DocumentsScreen> {
  DriverDocuments? _shelf;
  bool _loading = true;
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
      final shelf = await widget.session.api.documents();
      if (!mounted) {
        return;
      }
      setState(() {
        _shelf = shelf;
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

  @override
  Widget build(BuildContext context) {
    final p = paletteFor(widget.mood);
    final t = Theme.of(context).textTheme;
    final shelf = _shelf;
    return Scaffold(
      appBar: AppBar(title: const Text('Your documents')),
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
                    if (shelf != null && shelf.missing.isNotEmpty) ...[
                      Card(
                        child: Padding(
                          padding: const EdgeInsets.all(Wayline.spaceLg),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text('Still needed', style: t.titleMedium),
                              const SizedBox(height: Wayline.spaceXs),
                              Text(
                                'To go online you need: ${shelf.missing.join(', ').replaceAll('_', ' ')}.',
                                style: t.bodyMedium?.copyWith(
                                  color: p.textSecondary,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                      const SizedBox(height: Wayline.spaceMd),
                    ],
                    for (final doc
                        in shelf?.documents ?? const <DriverShelfItem>[])
                      Padding(
                        padding: const EdgeInsets.only(bottom: Wayline.spaceSm),
                        child: _documentCard(context, doc),
                      ),
                  ],
                ),
              ),
      ),
    );
  }

  Widget _documentCard(BuildContext context, DriverShelfItem doc) {
    final p = paletteFor(widget.mood);
    final t = Theme.of(context).textTheme;
    final (badge, badgeColor) = switch (doc.state) {
      'expired' => ('EXPIRED', p.emergency),
      'expiring_soon' => ('EXPIRES SOON', p.emergency),
      _ => (doc.status == 'verified' ? 'VERIFIED' : 'PENDING', p.textSecondary),
    };
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(Wayline.spaceLg),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    doc.type.replaceAll('_', ' '),
                    style: t.titleMedium?.copyWith(fontWeight: FontWeight.w600),
                  ),
                  if (doc.expiresAt != null)
                    Text(
                      'Valid until ${_dayOf(doc.expiresAt!)}',
                      style: t.bodySmall?.copyWith(color: p.textSecondary),
                    ),
                ],
              ),
            ),
            Container(
              padding: const EdgeInsets.symmetric(
                horizontal: Wayline.spaceSm,
                vertical: Wayline.spaceXs,
              ),
              decoration: BoxDecoration(
                color: badgeColor.withValues(alpha: 0.12),
                borderRadius: BorderRadius.circular(Wayline.radiusPill),
              ),
              child: Text(
                badge,
                style: t.labelSmall?.copyWith(color: badgeColor),
              ),
            ),
          ],
        ),
      ),
    );
  }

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

  String _dayOf(DateTime at) => '${at.day} ${_months[at.month - 1]} ${at.year}';
}
