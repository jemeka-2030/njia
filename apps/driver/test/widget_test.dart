import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:njia_driver/main.dart';

void main() {
  testWidgets('shows take-home first and a big control', (tester) async {
    await tester.pumpWidget(const NjiaDriverApp(hour: 9));
    await tester.pumpAndSettle();
    expect(find.text('Unachukua'), findsOneWidget);
    expect(find.text('KSh 2340'), findsOneWidget);
    expect(find.byType(FilledButton), findsOneWidget);
    final size = tester.getSize(find.byType(FilledButton));
    expect(size.height, greaterThanOrEqualTo(Wayline.layoutDriverButton));
  });
}
