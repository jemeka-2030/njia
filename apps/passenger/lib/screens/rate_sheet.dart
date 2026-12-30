import 'package:material_ui/material_ui.dart';
import 'package:njia_api_client/njia_api_client.dart';
import 'package:njia_ui_kit/njia_ui_kit.dart';

/// The rating sheet: whole stars, the fixed tag list, an optional note.
///
/// The vocabulary is the server's — a rider picks from it, never invents a
/// tag — so the passenger's verdict stays comparable across every driver.
Future<void> showRatingSheet({
  required BuildContext context,
  required NjiaApi api,
  required NjiaMood mood,
  required String tripId,
  void Function(int stars)? onRated,
}) {
  return showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    builder: (_) =>
        _RatingSheet(api: api, mood: mood, tripId: tripId, onRated: onRated),
  );
}

/// 'safe_driving' → 'Safe driving' — the tag list is machine vocabulary; the
/// sheet shows human words.
String _labelOf(String tag) {
  final words = tag.split('_');
  return [
    for (final w in words)
      switch (w) {
        '' => '',
        'ac' => 'AC',
        _ => '${w[0].toUpperCase()}${w.substring(1)}',
      },
  ].join(' ');
}

class _RatingSheet extends StatefulWidget {
  const _RatingSheet({
    required this.api,
    required this.mood,
    required this.tripId,
    this.onRated,
  });

  final NjiaApi api;
  final NjiaMood mood;
  final String tripId;
  final void Function(int stars)? onRated;

  @override
  State<_RatingSheet> createState() => _RatingSheetState();
}

class _RatingSheetState extends State<_RatingSheet> {
  int? _stars;
  final _tags = <String>{};
  final _comment = TextEditingController();
  bool _sending = false;
  String? _error;

  @override
  void dispose() {
    _comment.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    if (_stars == null) {
      return;
    }
    setState(() {
      _sending = true;
      _error = null;
    });
    try {
      await widget.api.rateTrip(
        widget.tripId,
        stars: _stars!,
        tags: _tags.isEmpty ? null : _tags.toList(),
        comment: _comment.text,
      );
      if (!mounted) {
        return;
      }
      widget.onRated?.call(_stars!);
      Navigator.of(context).pop();
    } on ApiException catch (e) {
      if (mounted) {
        setState(() {
          _error = e.message;
          _sending = false;
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final p = paletteFor(widget.mood);
    final t = Theme.of(context).textTheme;
    return SafeArea(
      child: Padding(
        padding: EdgeInsets.only(
          left: Wayline.spaceLg,
          right: Wayline.spaceLg,
          top: Wayline.spaceLg,
          bottom: MediaQuery.viewInsetsOf(context).bottom + Wayline.spaceLg,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text('How was your driver?', style: t.titleLarge),
            const SizedBox(height: Wayline.spaceSm),
            Text(
              'Your rating steers who gets the next ride.',
              style: t.bodyMedium?.copyWith(color: p.textSecondary),
            ),
            const SizedBox(height: Wayline.spaceLg),
            Row(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                for (var star = 1; star <= 5; star++)
                  IconButton(
                    tooltip: '$star star${star == 1 ? '' : 's'}',
                    onPressed: _sending
                        ? null
                        : () => setState(() => _stars = star),
                    icon: Icon(
                      Icons.star,
                      size: 40,
                      color: star <= (_stars ?? 0) ? p.ribbon : p.textSecondary,
                    ),
                  ),
              ],
            ),
            const SizedBox(height: Wayline.spaceMd),
            Wrap(
              spacing: Wayline.spaceSm,
              runSpacing: Wayline.spaceSm,
              children: [
                for (final tag in kDriverRatingTags)
                  FilterChip(
                    label: Text(_labelOf(tag)),
                    selected: _tags.contains(tag),
                    onSelected: _sending
                        ? null
                        : (on) => setState(() {
                            if (on) {
                              _tags.add(tag);
                            } else {
                              _tags.remove(tag);
                            }
                          }),
                  ),
              ],
            ),
            const SizedBox(height: Wayline.spaceMd),
            TextField(
              controller: _comment,
              enabled: !_sending,
              maxLines: 2,
              maxLength: 500,
              decoration: const InputDecoration(
                labelText: 'Anything to add? (optional)',
                alignLabelWithHint: true,
              ),
            ),
            if (_error != null) ...[
              const SizedBox(height: Wayline.spaceSm),
              Text(_error!, style: t.bodyMedium?.copyWith(color: p.emergency)),
            ],
            const SizedBox(height: Wayline.spaceMd),
            FilledButton(
              style: FilledButton.styleFrom(
                minimumSize: const Size.fromHeight(Wayline.layoutMinTarget),
              ),
              onPressed: _stars == null || _sending ? null : _submit,
              child: Text(
                _sending ? 'Sending…' : 'Send rating',
                style: t.labelLarge,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
