import 'package:flutter_test/flutter_test.dart';
import 'package:njia_ui_kit/njia_ui_kit.dart';

void main() {
  group('formatKes', () {
    test('formats whole shillings and cents from minor units', () {
      expect(formatKes(0), 'KSh 0');
      expect(formatKes(5), 'KSh 0.05');
      expect(formatKes(65000), 'KSh 650');
      expect(formatKes(234000), 'KSh 2,340');
      expect(formatKes(125050), 'KSh 1,250.50');
      expect(formatKes(125005), 'KSh 1,250.05');
      expect(formatKes(12345678900), 'KSh 123,456,789');
    });

    test('marks a negative balance with a true minus sign', () {
      expect(formatKes(-125075), '\u2212KSh 1,250.75');
      expect(formatKes(-100), '\u2212KSh 1');
    });

    test('never emits a float or loses a cent', () {
      for (final minor in [1, 99, 100, 101, 99999, 100000, 999999999]) {
        final parsed = formatKes(minor);
        expect(parsed, matches(RegExp(r'^KSh \d{1,3}(,\d{3})*(\.\d{2})?$')));
      }
    });
  });
}
