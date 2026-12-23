import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rotanow_courier/widgets/appear.dart';

Widget host({required bool reduced}) => MaterialApp(
  home: MediaQuery(
    data: MediaQueryData(disableAnimations: reduced),
    child: const Appear(index: 3, child: Text('row')),
  ),
);

double opacity(WidgetTester tester) => tester
    .widget<FadeTransition>(
      find.descendant(of: find.byType(Appear), matching: find.byType(FadeTransition)),
    )
    .opacity
    .value;

void main() {
  testWidgets('a row fades in once and settles fully visible', (tester) async {
    await tester.pumpWidget(host(reduced: false));
    expect(opacity(tester), 0);
    await tester.pumpAndSettle();
    expect(opacity(tester), 1);
  });

  testWidgets('with animations off the row is there from the first frame', (tester) async {
    await tester.pumpWidget(host(reduced: true));
    expect(opacity(tester), 1);
    expect(tester.hasRunningAnimations, isFalse);
  });
}
