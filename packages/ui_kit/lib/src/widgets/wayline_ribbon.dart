import 'dart:math' as math;

import 'package:material_ui/material_ui.dart';

/// The journey line: a single unbroken stroke that shows a trip's progress.
/// It is the one visual Njia is built on — every screen uses it for the journey
/// and for nothing else.
class Ribbon extends StatelessWidget {
  const Ribbon({
    super.key,
    required this.color,
    this.progress = 1,
    this.height = 4,
    this.padding = EdgeInsets.zero,
  }) : assert(progress >= 0 && progress <= 1, 'progress is 0..1');

  final Color color;

  /// 0 (nothing travelled) to 1 (arrived).
  final double progress;
  final double height;
  final EdgeInsets padding;

  /// "50 percent" — what a screen reader announces as the value.
  String get percentLabel => '${(progress * 100).round()} percent';

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: padding,
      child: Semantics(
        label: 'Trip progress',
        value: percentLabel,
        child: SizedBox(
          height: height,
          width: double.infinity,
          child: CustomPaint(
            painter: _RibbonPainter(color: color, progress: progress),
          ),
        ),
      ),
    );
  }
}

class _RibbonPainter extends CustomPainter {
  const _RibbonPainter({required this.color, required this.progress});

  final Color color;
  final double progress;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color
      ..strokeWidth = size.height
      ..strokeCap = StrokeCap.round
      ..style = PaintingStyle.stroke;
    final y = size.height / 2;
    final reach = size.width * math.max(0.0, math.min(1.0, progress));
    canvas.drawLine(Offset(0, y), Offset(reach, y), paint);
  }

  @override
  bool shouldRepaint(_RibbonPainter old) =>
      old.color != color || old.progress != progress;
}
