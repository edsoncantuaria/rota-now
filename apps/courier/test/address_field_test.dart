import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rotanow_courier/models/planner_models.dart';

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

Future<void> enter(WidgetTester tester, String key, String text) async {
  final field = find.byKey(Key(key));
  await reveal(tester, field);
  await tester.enterText(field, text);
  await tester.pump();
}

Future<void> typeStart(WidgetTester tester, String text) => enter(tester, 'place-start', text);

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
    expect(h.planner.draft.start.parts.houseNumber, '111');
    expect(find.byKey(const Key('approximate-start')), findsOneWidget);
    expect(find.byKey(const Key('suggestion-start-0')), findsNothing);

    // Another number keeps the street-level pin; another street drops it.
    await enter(tester, 'houseNumber-start', '222');
    expect(h.planner.draft.start.located, isTrue);
    expect(h.planner.draft.start.text, contains('222'));
    h.backend.geocodeResults = [];
    await typeStart(tester, 'Rua Outra');
    expect(h.planner.draft.start.located, isFalse);
    await pause(tester);
  });

  testWidgets('a street off the map asks for a nearby point; a failure can be retried', (
    tester,
  ) async {
    final h = await openPlanner(tester);
    h.backend.geocodeResults = [];
    await typeStart(tester, 'Rua que não existe');
    await enter(tester, 'city-start', 'Rio de Janeiro');
    await tapKey(tester, const Key('search-start'));
    expect(
      find.text('This address is not on the map. Mark a nearby point to continue.'),
      findsOneWidget,
    );
    await tapKey(tester, const Key('mapExit-start'));
    expect(find.byKey(const Key('pickingBanner')), findsOneWidget);
    expect(h.planner.draft.start.parts.street, 'Rua que não existe');

    await tapKey(tester, const Key('type-start'));
    h.backend.geocodeFail = true;
    await typeStart(tester, 'Rua Cleudes da Silva');
    await pause(tester);
    expect(find.text('Address search is unavailable right now.'), findsOneWidget);
    expect(h.planner.draft.start.parts.street, 'Rua Cleudes da Silva');
    h.backend.geocodeFail = false;
    h.backend.geocodeResults = [street('111', -22.8816)];
    await tapKey(tester, const Key('retry-start'));
    expect(h.backend.geocodeRequests.last.queryParameters.containsKey('suggest'), isFalse);
    expect(h.planner.draft.start.located, isTrue);
  });

  testWidgets('the postal code fills the fields and keeps number and notes', (tester) async {
    final h = await openPlanner(tester);
    h.backend.geocodeResults = [street('111', -22.8816)];
    await enter(tester, 'houseNumber-start', '111');
    await enter(tester, 'reference-start', 'Portão azul');
    await enter(tester, 'cep-start', '21745680');
    await tester.pumpAndSettle();
    final parts = h.planner.draft.start.parts;
    expect(parts.cep, '21745680');
    expect(parts.street, 'Rua Cleudes da Silva');
    expect(parts.district, 'Jardim Sulacap');
    expect(parts.city, 'Rio de Janeiro');
    expect(parts.uf, 'RJ');
    expect(parts.houseNumber, '111');
    expect(parts.reference, 'Portão azul');
    expect(find.text('21745-680'), findsOneWidget);

    await tapKey(tester, const Key('search-start'));
    expect(h.planner.draft.start.located, isTrue);
    expect(find.byKey(const Key('placeValue-start')), findsOneWidget);
    final body = toPlanRequest(
      h.planner.draft.copyWith(
        singles: const [
          SingleDraft(id: 's1', type: 'dropoff', place: PlaceDraft(lat: -22.9, lng: -43.2)),
        ],
      ),
      0,
    ).body!;
    expect(body['start'], containsPair('reference', 'Portão azul'));
    expect(body['start'], containsPair('houseNumber', '111'));
  });

  testWidgets('an unknown postal code leaves every field free', (tester) async {
    final h = await openPlanner(tester);
    await enter(tester, 'cep-start', '99999999');
    await tester.pumpAndSettle();
    expect(find.text('Postal code not found. Fill in the fields below.'), findsOneWidget);
    await typeStart(tester, 'Travessa Sem Mapa');
    expect(h.planner.draft.start.parts.street, 'Travessa Sem Mapa');
    await tester.pump(const Duration(seconds: 1));
    await tester.pumpAndSettle();
  });

  testWidgets('a sheet with a failed search leaves for the planner map', (tester) async {
    final h = await openPlanner(tester);
    h.backend.geocodeFail = true;
    await tapKey(tester, const Key('addSingleAddress'));
    await tester.enterText(find.byKey(const Key('place-sheet-single')), 'Rua Cleudes 111');
    await pause(tester);
    await tapKey(tester, const Key('mapExit-sheet-single'));
    // What was typed comes along, and the map takes the point.
    expect(find.byKey(const Key('pickingBanner')), findsOneWidget);
    expect(h.planner.draft.singles.single.place.parts.street, 'Rua Cleudes 111');
  });
}
