import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rotanow_courier/app.dart';
import 'package:rotanow_courier/core/i18n.dart';
import 'package:rotanow_courier/core/label_code.dart';
import 'package:rotanow_courier/data/location.dart';
import 'package:rotanow_courier/models/models.dart';
import 'package:rotanow_courier/models/risk_models.dart';
import 'package:rotanow_courier/state/risk_compare.dart';
import 'package:rotanow_courier/widgets/app_map.dart';
import 'package:rotanow_courier/widgets/signature_pad.dart';

import 'fakes.dart';

const _fix = Fix(GeoPoint(-22.9012, -43.2171), 6, 1700000200000);

Future<Harness> _pump(
  WidgetTester tester, {
  String language = 'en',
  List<Map<String, dynamic>> riskLayer = const [],
}) async {
  tester.view.physicalSize = const Size(390 * 3, 844 * 3);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
  final harness = Harness();
  await harness.init(language: language);
  harness.location.currentFix = _fix;
  harness.backend.riskLayer = [...riskLayer];
  await tester.pumpWidget(
    RotaNowApp(
      controller: harness.controller,
      planner: harness.planner,
      settings: harness.settings,
      enableMapTiles: false,
      scannerEnabled: false,
    ),
  );
  await tester.pumpAndSettle();
  return harness;
}

Future<void> _tap(WidgetTester tester, String key) async {
  final finder = find.byKey(Key(key));
  await tester.ensureVisible(finder);
  await tester.pumpAndSettle();
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

Future<void> _close(WidgetTester tester, Harness harness) async {
  await tester.pumpWidget(const SizedBox());
  await harness.dispose();
}

void main() {
  test('detour ids follow the server contract', () {
    expect(
      {for (final c in DetourCategory.values) c.name: c.reasons},
      {
        'traffic': ['congestion', 'accident', 'roadwork_closure', 'flooding'],
        'danger': [
          'barricade',
          'shooting_police',
          'robbery_risk',
          'isolated_unlit',
        ],
        'restricted': [
          'height_weight_limit',
          'narrow_dead_end',
          'gate_hours',
          'private_area',
        ],
        'other': ['free_note'],
      },
    );
    for (final language in ['en', 'pt', 'es']) {
      final map = dictionaryFor(language);
      for (final category in DetourCategory.values) {
        expect(map, contains('detour.category.${category.name}'));
        for (final reason in category.reasons) {
          expect(map, contains('detour.reason.$reason'));
        }
      }
    }
  });

  testWidgets('two taps send a detour with the GPS position and the load', (
    tester,
  ) async {
    final harness = await _pump(tester);
    await _tap(tester, 'detourButton');
    await _tap(tester, 'detourCategory-danger');
    await _tap(tester, 'detourReason-barricade');

    expect(find.byKey(const Key('detourDone')), findsOneWidget);
    expect(find.text('Report sent'), findsOneWidget);
    final sent = harness.backend.detours.single;
    expect(sent['category'], 'danger');
    expect(sent['reason'], 'barricade');
    expect(sent['lat'], _fix.point.lat);
    expect(sent['lng'], _fix.point.lng);
    expect(sent['at'], 1700000200000);
    expect((sent['clientId'] as String).length, greaterThanOrEqualTo(8));
    await _close(tester, harness);
  });

  testWidgets(
    'offline detour stays queued and is sent once with the same clientId',
    (tester) async {
      final harness = await _pump(tester, language: 'pt');
      harness.backend.offline = true;
      await _tap(tester, 'detourButton');
      await _tap(tester, 'detourCategory-traffic');
      await _tap(tester, 'detourReason-flooding');

      expect(find.text('Relato salvo no celular'), findsOneWidget);
      expect(harness.backend.detours, isEmpty);
      final queued = harness.controller.pendingActions.single;
      expect(queued.kind, 'detour');

      harness.backend.offline = false;
      await harness.controller.syncNow();
      await harness.controller.syncNow();
      await tester.pumpAndSettle();
      expect(
        harness.backend.detours.single['clientId'],
        queued.body!['clientId'],
      );
      expect(harness.controller.pendingActions, isEmpty);
      await _close(tester, harness);
    },
  );

  testWidgets('no GPS position means a warning and no report', (tester) async {
    final harness = await _pump(tester);
    harness.location.currentFix = null;
    await _tap(tester, 'detourButton');
    await _tap(tester, 'detourCategory-restricted');
    await _tap(tester, 'detourReason-gate_hours');

    expect(find.byKey(const Key('detourNoGps')), findsOneWidget);
    expect(harness.backend.detours, isEmpty);
    expect(harness.controller.pendingActions, isEmpty);

    harness.location.currentFix = _fix;
    await _tap(tester, 'detourRetry');
    expect(harness.backend.detours.single['reason'], 'gate_hours');
    await _close(tester, harness);
  });

  testWidgets('the other category requires a short note', (tester) async {
    final harness = await _pump(tester);
    await _tap(tester, 'detourButton');
    await _tap(tester, 'detourCategory-other');
    await _tap(tester, 'detourReason-free_note');
    expect(find.text('Write a short note.'), findsOneWidget);
    expect(harness.backend.detours, isEmpty);

    await tester.enterText(find.byKey(const Key('detourNote')), 'Fallen tree');
    await _tap(tester, 'detourReason-free_note');
    expect(harness.backend.detours.single['note'], 'Fallen tree');
    await _close(tester, harness);
  });

  testWidgets(
    'compares safe and fastest routes and warns about a critical destination',
    (tester) async {
      final harness = await _pump(tester);
      harness.backend.riskJson = FakeBackend.sampleRisk(critical: true);
      await _tap(tester, 'openRiskRoutes');

      expect(find.byKey(const Key('riskSafe')), findsOneWidget);
      expect(find.byKey(const Key('riskFast')), findsOneWidget);
      expect(find.byKey(const Key('riskCritical')), findsOneWidget);
      expect(find.text('18 min'), findsOneWidget);
      expect(find.text('14 min'), findsOneWidget);
      expect(find.byKey(const Key('riskCached')), findsNothing);
      final stops =
          harness.backend.riskRequests.single['stops'] as List<dynamic>;
      expect(stops.first, {'lat': _fix.point.lat, 'lng': _fix.point.lng});
      await _close(tester, harness);
    },
  );

  testWidgets('draws the districts of the state under the compared zones', (
    tester,
  ) async {
    final harness = await _pump(tester);
    harness.backend.riskLayer = [
      {
        'id': 'quiet',
        'band': 'free',
        'score': 0.2,
        'geometry': {
          'coordinates': [
            [
              [
                [-43.5, -22.8],
                [-43.4, -22.8],
                [-43.4, -22.7],
                [-43.5, -22.8],
              ],
            ],
          ],
        },
      },
    ];
    await _tap(tester, 'openRiskRoutes');
    final zones = tester.widget<CourierMap>(find.byType(CourierMap).last).zones;
    expect(zones.first.id, 'quiet');
    expect(zones.length, greaterThan(1));
    await tester.scrollUntilVisible(
      find.byKey(const Key('riskLayerQuiet')),
      120,
      scrollable: find.byType(Scrollable).last,
    );
    await _close(tester, harness);
  });

  testWidgets('draws the districts of the state on the route map', (
    tester,
  ) async {
    final harness = await _pump(
      tester,
      riskLayer: [
        {
          'id': 'quiet',
          'band': 'free',
          'score': 0.2,
          'geometry': {
            'coordinates': [
              [
                [
                  [-43.5, -22.8],
                  [-43.4, -22.8],
                  [-43.4, -22.7],
                  [-43.5, -22.8],
                ],
              ],
            ],
          },
        },
      ],
    );
    final zones = tester.widget<CourierMap>(find.byType(CourierMap).first).zones;
    expect(zones.map((zone) => zone.id), ['quiet']);
    await _close(tester, harness);
  });

  testWidgets('keeps routing jargon off the screen until it is asked for', (
    tester,
  ) async {
    final harness = await _pump(tester);
    harness.backend.riskJson = {
      ...FakeBackend.sampleRisk(),
      'engine': 'osrm',
      'degraded': true,
      'warnings': ['engine_alternatives_only', 'no_safer_alternative'],
    };
    await _tap(tester, 'openRiskRoutes');
    await tester.scrollUntilVisible(find.byKey(const Key('riskInfo')), 120);
    expect(find.text('Estimated traffic'), findsOneWidget);
    expect(find.textContaining('osrm'), findsNothing);
    expect(find.textContaining('ra_'), findsNothing);
    // What changes the decision stays on screen.
    expect(
      find.text('No option is less exposed than the fastest route.'),
      findsOneWidget,
    );

    await _tap(tester, 'riskInfo');
    expect(find.byKey(const Key('riskInfoSheet')), findsOneWidget);
    expect(find.textContaining('no live traffic'), findsOneWidget);
    expect(find.textContaining('as for a car'), findsOneWidget);
    expect(find.text('Routing engine: osrm'), findsOneWidget);
    await _close(tester, harness);
  });

  testWidgets('offline comparison shows the last result with its time', (
    tester,
  ) async {
    final harness = await _pump(tester);
    await _tap(tester, 'openRiskRoutes');
    await tester.pageBack();
    await tester.pumpAndSettle();

    harness.backend.offline = true;
    await _tap(tester, 'openRiskRoutes');
    expect(find.byKey(const Key('riskCached')), findsOneWidget);
    expect(find.textContaining('Stored result from'), findsOneWidget);
    expect(find.byKey(const Key('riskSafe')), findsOneWidget);
    await _close(tester, harness);
  });

  test(
    'comparison without a server answer or cache reports the failure',
    () async {
      final harness = Harness();
      await harness.init();
      harness.api.token = 'device-token';
      harness.backend.riskFail = true;
      final compare = RiskCompareController(
        api: harness.api,
        store: harness.store,
      );
      await compare.load(const [
        GeoPoint(-22.90, -43.21),
        GeoPoint(-22.91, -43.20),
      ], 'moto');
      expect(compare.result, isNull);
      expect(compare.error, 'routing_unavailable');
      compare.dispose();
      await harness.dispose();
    },
  );

  testWidgets('a route without data is never titled safe', (tester) async {
    final harness = await _pump(tester, language: 'pt');
    harness.backend.riskJson = {
      ...FakeBackend.sampleRisk(),
      'coverage': 'none',
      'label': 'no_data',
    };
    await _tap(tester, 'openRiskRoutes');
    expect(find.byKey(const Key('riskAlert')), findsOneWidget);
    expect(find.text('Sem dados de risco para esta região'), findsOneWidget);
    expect(find.text('Rota segura'), findsNothing);
    final heuristic = find.byKey(const Key('riskHeuristic'));
    await tester.scrollUntilVisible(
      heuristic,
      120,
      scrollable: find.byType(Scrollable).last,
    );
    expect(find.textContaining('não é garantia de segurança'), findsOneWidget);
    await _close(tester, harness);
  });

  test('label check tells the right load from the wrong one', () {
    final mine = CourierOrder.fromJson(FakeBackend.sampleOrder());
    final other = CourierOrder.fromJson(
      FakeBackend.sampleOrder(
        id: 'o2',
        label: 'R-2050',
        labelCode: 'RN1-2050-FFEE0011',
      ),
    );
    LabelVerdict verdict(String raw) =>
        checkLabel(raw, mine, [mine, other]).verdict;
    expect(verdict('  rn1-2044-0a1b2c3d\n'), LabelVerdict.match);
    expect(verdict('RN1-2050-FFEE0011'), LabelVerdict.otherLoad);
    expect(verdict('RN1-9999-00000000'), LabelVerdict.unassigned);
    expect(verdict('7891234567895'), LabelVerdict.notRotaNow);
  });

  testWidgets(
    'scanning at pickup rejects the wrong parcel and confirms the right one',
    (tester) async {
      final harness = await _pump(tester);
      harness.backend.orders = [
        FakeBackend.sampleOrder(),
        FakeBackend.sampleOrder(
          id: 'o2',
          label: 'R-2050',
          labelCode: 'RN1-2050-FFEE0011',
        ),
      ];
      await harness.controller.refresh();
      await tester.pumpAndSettle();
      await _tap(tester, 'scanLabel');

      await tester.enterText(
        find.byKey(const Key('scanManual')),
        'RN1-2050-FFEE0011',
      );
      await _tap(tester, 'scanCheck');
      expect(find.byKey(const Key('scanResult-otherLoad')), findsOneWidget);
      expect(find.text('Wrong load'), findsOneWidget);
      expect(find.byKey(const Key('scanConfirmPickup')), findsNothing);

      await _tap(tester, 'scanAgain');
      await tester.enterText(
        find.byKey(const Key('scanManual')),
        'RN1-2044-0A1B2C3D',
      );
      await _tap(tester, 'scanCheck');
      expect(find.text('Right load'), findsOneWidget);
      await _tap(tester, 'scanConfirmPickup');
      expect(harness.backend.lastMutation('/o1/pickup'), isNotNull);
      expect(find.byKey(const Key('scanManual')), findsNothing);
      await _close(tester, harness);
    },
  );

  testWidgets(
    'signature hint disappears with the first stroke and the page stays still',
    (tester) async {
      final signature = SignatureController();
      final scroll = ScrollController();
      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: ListView(
              controller: scroll,
              children: [
                const SizedBox(height: 200),
                SignaturePad(controller: signature, placeholder: 'Sign here'),
                const SizedBox(height: 900),
              ],
            ),
          ),
        ),
      );
      await tester.tap(find.byKey(const Key('signaturePad')));
      await tester.pump();
      expect(signature.isEmpty, isTrue);

      final gesture = await tester.startGesture(
        tester.getCenter(find.byKey(const Key('signaturePad'))),
      );
      await gesture.moveBy(const Offset(0, -40));
      await gesture.moveBy(const Offset(30, -30));
      await tester.pump();
      expect(find.text('Sign here'), findsNothing);
      await gesture.up();
      await tester.pumpAndSettle();
      expect(signature.pointCount, greaterThan(1));
      expect(scroll.offset, 0);

      signature.clear();
      await tester.pump();
      expect(find.text('Sign here'), findsOneWidget);
      signature.dispose();
      scroll.dispose();
    },
  );
}
