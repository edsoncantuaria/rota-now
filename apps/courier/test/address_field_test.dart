import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

import 'fakes.dart';
import 'widget_test.dart';

Map<String, dynamic> street(String number, double lat) => {
  'label': 'Rua Cleudes da Silva, $number, Rio de Janeiro',
  'lat': lat,
  'lng': -43.4054,
  'approximate': true,
};

/// Waits past the typing pause, so the suggestion request goes out and is answered.
Future<void> pause(WidgetTester tester) async {
  await tester.pump(const Duration(milliseconds: 700));
  await tester.pumpAndSettle();
}

Future<Harness> openPlanner(WidgetTester tester) async {
  final h = await pumpApp(tester);
  await tapKey(tester, const Key('navPlanner'));
  return h;
}

Future<void> typeStart(WidgetTester tester, String text) async {
  final field = find.byKey(const Key('place-start'));
  await reveal(tester, field);
  await tester.enterText(field, text);
}

void main() {
  testWidgets('typing with a number suggests by itself; editing the number suggests again', (
    tester,
  ) async {
    final h = await openPlanner(tester);
    h.backend.geocodeResults = [street('111', -22.8816)];
    await typeStart(tester, 'Rua Cleudes da Silva 111');
    expect(h.backend.geocodeRequests, isEmpty);
    await pause(tester);
    expect(h.backend.geocodeRequests.single.queryParameters['suggest'], '1');
    expect(h.backend.geocodeRequests.single.queryParameters['q'], 'Rua Cleudes da Silva 111');

    await tapKey(tester, const Key('suggestion-start-0'));
    expect(h.planner.draft.start.located, isTrue);
    expect(h.planner.draft.start.text, 'Rua Cleudes da Silva, 111, Rio de Janeiro');
    expect(find.byKey(const Key('approximate-start')), findsOneWidget);
    expect(find.byKey(const Key('suggestion-start-0')), findsNothing);

    h.backend.geocodeResults = [street('222', -22.8820)];
    await typeStart(tester, 'Rua Cleudes da Silva, 222, Rio de Janeiro');
    expect(h.planner.draft.start.located, isFalse);
    await pause(tester);
    await tapKey(tester, const Key('suggestion-start-0'));
    expect(h.planner.draft.start.lat, -22.8820);
    expect(h.planner.draft.start.text, contains('222'));
  });

  testWidgets('nothing found is said, and a failed search can be retried or left for the map', (
    tester,
  ) async {
    final h = await openPlanner(tester);
    h.backend.geocodeResults = [];
    await typeStart(tester, 'Rua que não existe 9');
    await pause(tester);
    expect(find.text('No address found.'), findsOneWidget);
    expect(find.byKey(const Key('mapExit-start')), findsOneWidget);

    h.backend.geocodeFail = true;
    await typeStart(tester, 'Rua Cleudes da Silva 111');
    await pause(tester);
    expect(find.text('Address search is unavailable right now.'), findsOneWidget);
    expect(h.planner.draft.start.text, 'Rua Cleudes da Silva 111');

    h.backend.geocodeFail = false;
    h.backend.geocodeResults = [street('111', -22.8816)];
    await tapKey(tester, const Key('retry-start'));
    expect(h.backend.geocodeRequests.last.queryParameters.containsKey('suggest'), isFalse);
    expect(find.byKey(const Key('suggestion-start-0')), findsOneWidget);

    h.backend.geocodeFail = true;
    await tapKey(tester, const Key('search-start'));
    await tapKey(tester, const Key('mapExit-start'));
    expect(find.byKey(const Key('pickingBanner')), findsOneWidget);
  });

  testWidgets('a sheet with a failed search leaves for the planner map', (tester) async {
    final h = await openPlanner(tester);
    h.backend.geocodeFail = true;
    await tapKey(tester, const Key('addSingleAddress'));
    await tester.enterText(find.byKey(const Key('place-sheet-single')), 'Rua Cleudes 111');
    await pause(tester);
    await tapKey(tester, const Key('mapExit-sheet-single'));
    // The stop type is asked next, then the map takes the point.
    await tapKey(tester, const Key('singleMapDropoff'));
    expect(find.byKey(const Key('pickingBanner')), findsOneWidget);
  });
}
