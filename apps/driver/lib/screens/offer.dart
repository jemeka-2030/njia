import 'dart:async';

import 'package:material_ui/material_ui.dart';
import 'package:njia_api_client/njia_api_client.dart';
import 'package:njia_ui_kit/njia_ui_kit.dart';

/// The offer: take-home first, the destination as an area (not an address),
/// and a countdown the driver can trust. Accept races; decline is free.
Future<bool?> showOfferSheet(
  BuildContext context,
  NjiaMood mood,
  DriverOffer offer,
) {
  return showModalBottomSheet<bool>(
    context: context,
    isDismissible: false,
    enableDrag: false,
    isScrollControlled: true,
    builder: (_) => _OfferSheet(mood: mood, offer: offer),
  );
}

class _OfferSheet extends StatefulWidget {
  const _OfferSheet({required this.mood, required this.offer});

  final NjiaMood mood;
  final DriverOffer offer;

  @override
  State<_OfferSheet> createState() => _OfferSheetState();
}

class _OfferSheetState extends State<_OfferSheet> {
  late int _left;
  Timer? _tick;

  @override
  void initState() {
    super.initState();
    _left = widget.offer.secondsLeft;
    _tick = Timer.periodic(const Duration(seconds: 1), (_) {
      if (!mounted) {
        return;
      }
      setState(() => _left -= 1);
      if (_left <= 0) {
        Navigator.of(context).pop(false);
      }
    });
  }

  @override
  void dispose() {
    _tick?.cancel();
    super.dispose();
  }

  String get _eta {
    final seconds =
        widget.offer.pickupEtaSeconds ??
        (widget.offer.pickupDistanceMeters != null
            ? (widget.offer.pickupDistanceMeters! / 8).round()
            : null);
    if (seconds == null) {
      return 'nearby';
    }
    if (seconds < 60) {
      return '$seconds s away';
    }
    return '${(seconds / 60).round()} min away';
  }

  @override
  Widget build(BuildContext context) {
    final p = paletteFor(widget.mood);
    final t = Theme.of(context).textTheme;
    final o = widget.offer;
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.all(Wayline.spaceXl),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceBetween,
              children: [
                Text('New trip', style: t.titleLarge),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: Wayline.spaceMd,
                    vertical: Wayline.spaceXs,
                  ),
                  decoration: BoxDecoration(
                    color: _left <= 5 ? p.emergency : p.elevated,
                    borderRadius: BorderRadius.circular(Wayline.radiusPill),
                  ),
                  child: Text(
                    '${_left.clamp(0, 99)} s',
                    style: t.labelLarge?.copyWith(
                      color: _left <= 5 ? p.onRibbon : p.text,
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: Wayline.spaceLg),
            FittedBox(
              fit: BoxFit.scaleDown,
              alignment: AlignmentDirectional.centerStart,
              child: Text(
                formatKes(o.driverNetMinor),
                style: t.displayLarge?.copyWith(color: p.ribbon),
              ),
            ),
            Text(
              'your take-home',
              style: t.bodyMedium?.copyWith(color: p.textSecondary),
            ),
            const SizedBox(height: Wayline.spaceLg),
            Ribbon(
              color: p.ribbon,
              progress: (_left / 12).clamp(0.0, 1.0),
              height: 3,
            ),
            const SizedBox(height: Wayline.spaceLg),
            _row(t, 'Pick up', '${o.pickup.name ?? 'pinned point'} · $_eta'),
            _row(t, 'Destination', o.destinationZone),
            if (o.reasons.isNotEmpty)
              _row(t, 'Why you', _humanizeReasons(o.reasons)),
            _row(
              t,
              'Class',
              o.tripClass == 'tatu'
                  ? 'Tatu · 3 seats'
                  : o.tripClass == 'jamaa'
                  ? 'Jamaa · family'
                  : 'Bora · premium',
            ),
            _row(
              t,
              'Payment',
              o.paymentMethod == 'cash' ? 'Cash to you' : 'M-Pesa',
            ),
            const SizedBox(height: Wayline.spaceXl),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton(
                    style: OutlinedButton.styleFrom(
                      minimumSize: const Size.fromHeight(
                        Wayline.layoutDriverButton,
                      ),
                    ),
                    onPressed: () => Navigator.of(context).pop(false),
                    child: const Text('Decline'),
                  ),
                ),
                const SizedBox(width: Wayline.spaceMd),
                Expanded(
                  flex: 2,
                  child: FilledButton(
                    style: FilledButton.styleFrom(
                      minimumSize: const Size.fromHeight(
                        Wayline.layoutDriverButton,
                      ),
                      textStyle: t.labelLarge?.copyWith(
                        fontSize: Wayline.typographyDriverMinBody,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                    onPressed: () => Navigator.of(context).pop(true),
                    child: const Text('Accept'),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }

  /// Server reasons are machine words; the card shows the driver's own
  /// language.
  String _humanizeReasons(List<String> reasons) => [
    for (final r in reasons)
      switch (r) {
        'closest' => 'closest',
        'waited_longest' => 'waited longest',
        'high_acceptance' => 'reliable acceptance',
        'quality_tags' => 'good ratings',
        _ => r,
      },
  ].join(' · ');

  Widget _row(TextTheme t, String label, String value) => Padding(
    padding: const EdgeInsets.symmetric(vertical: Wayline.spaceXs + 2),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        SizedBox(
          width: 96,
          child: Text(
            label,
            style: t.bodyLarge?.copyWith(
              color: paletteFor(widget.mood).textSecondary,
            ),
          ),
        ),
        Expanded(child: Text(value, style: t.bodyLarge)),
      ],
    ),
  );
}
