/// "KSh 650" / "KSh 2,340" / "KSh 1,250.50" from integer minor units.
///
/// Mirrors `formatMoney` in `packages/domain`. Money is integer minor units
/// everywhere; this is presentation only and never a floating-point input.
String formatKes(int minor) {
  if (minor == 0) return 'KSh 0';
  final sign = minor < 0 ? '−' : '';
  final abs = minor.abs();
  final whole = _group((abs ~/ 100).toString());
  final cents = abs % 100;
  return cents == 0
      ? '${sign}KSh $whole'
      : '${sign}KSh $whole.${cents.toString().padLeft(2, '0')}';
}

/// "2340" → "2,340" — thousands separated by commas, as Kenya writes them.
String _group(String digits) =>
    digits.replaceAllMapped(RegExp(r'(\d)(?=(\d{3})+$)'), (m) => '${m[1]},');
