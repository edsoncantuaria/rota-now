import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'widget_test.dart' show pumpApp, tapKey;

void main() {
  testWidgets('adds a second company, switches and removes one from the app', (tester) async {
    final h = await pumpApp(tester);
    expect(find.text('Ciclo Centro'), findsWidgets);

    await tapKey(tester, const Key('companySwitcher'));
    await tapKey(tester, const Key('addCompany'));
    await tester.enterText(find.byKey(const Key('pairCode')), 'SUL20261');
    await tester.pumpAndSettle();
    await tapKey(tester, const Key('consentCheckbox'));
    await tapKey(tester, const Key('pairButton'));
    expect(h.controller.credentials, hasLength(2));
    expect(h.controller.businessName, 'Rota Sul');

    await tapKey(tester, const Key('companySwitcher'));
    await tapKey(tester, const Key('company-legacy'));
    expect(h.controller.businessName, 'Ciclo Centro');

    await tapKey(tester, const Key('companySwitcher'));
    await tapKey(tester, const Key('remove-c2'));
    await tester.tap(find.widgetWithText(FilledButton, 'Remove'));
    await tester.pumpAndSettle();
    expect(h.controller.credentials.single.id, 'legacy');
  });

  testWidgets('a suspended driver sees why and no route', (tester) async {
    final h = await pumpApp(tester);
    h.backend.standing['device-token'] = 'suspended';
    await h.controller.refresh();
    await tester.pumpAndSettle();
    expect(find.text('Access suspended'), findsOneWidget);
    expect(find.byKey(const Key('navRoute')), findsNothing);
    h.backend.standing.clear();
    await tapKey(tester, const Key('accessCheck'));
    expect(find.byKey(const Key('navRoute')), findsOneWidget);
  });

  testWidgets('a revoked credential returns to activation with the reason', (tester) async {
    final h = await pumpApp(tester);
    h.backend.standing['device-token'] = 'revoked';
    await h.controller.refresh();
    await tester.pumpAndSettle();
    expect(find.text('Access revoked by the company.'), findsOneWidget);
    expect(find.byKey(const Key('pairCode')), findsOneWidget);
  });
}
