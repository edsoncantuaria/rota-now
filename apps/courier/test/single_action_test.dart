import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'fakes.dart';
import 'widget_test.dart' show pumpApp, tapKey;

void main() {
  testWidgets('one control per state: sharing and company live in one place', (tester) async {
    await pumpApp(tester);
    expect(find.byKey(const Key('sharingToggle')), findsOneWidget);

    await tapKey(tester, const Key('navAccount'));
    expect(find.byKey(const Key('accountSharingSwitch')), findsOneWidget);
    expect(find.byKey(const Key('sharingToggle')), findsNothing);
    expect(find.byKey(const Key('companySwitcher')), findsOneWidget);
    expect(find.byKey(const Key('openCompanies')), findsNothing);
  });

  testWidgets('the order sheet offers only the next step', (tester) async {
    final h = await pumpApp(tester);
    h.backend.orders[0] = {...h.backend.orders[0], 'status': 'assigned'};
    await h.controller.refresh();
    await tester.pumpAndSettle();
    await tapKey(tester, const Key('orderDetails'));

    expect(find.byKey(const Key('actionStartPickup')), findsOneWidget);
    expect(find.byKey(const Key('actionPickup')), findsNothing);
  });

  testWidgets('a new manifest shows the receipt before the first step', (tester) async {
    final h = await pumpApp(tester);
    h.backend.orders[0] = {...h.backend.orders[0], 'status': 'assigned'};
    h.backend.planJson = FakeBackend.assignedPlanJson();
    await h.controller.refresh();
    await tester.pumpAndSettle();

    expect(find.byKey(const Key('acceptRoute')), findsOneWidget);
    expect(find.text('Confirm receipt'), findsOneWidget);
    expect(find.byKey(const Key('nextAction')), findsNothing);

    await tapKey(tester, const Key('acceptRoute'));
    expect(find.byKey(const Key('newRouteCard')), findsNothing);
    expect(find.byKey(const Key('nextAction')), findsOneWidget);
  });
}
