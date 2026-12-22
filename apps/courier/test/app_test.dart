import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:ronda_courier/main.dart';

import 'fakes.dart';

void main() {
  testWidgets('consent, pickup, door, wrong code, hold to confirm, receipt', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(390 * 3, 844 * 3);
    tester.view.devicePixelRatio = 3;
    addTearDown(tester.view.reset);
    final server = FakeServer();
    final app = controllerFor(server);
    await tester.pumpWidget(
      RodekApp(
        app,
        locale: const Locale('en'),
        pollEvery: const Duration(days: 1),
      ),
    );
    await tester.pumpAndSettle();

    Future<void> tapOn(String key) async {
      await tester.ensureVisible(find.byKey(Key(key)));
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(Key(key)));
      await tester.pumpAndSettle();
    }

    expect(
      tester.widget<FilledButton>(find.byKey(const Key('start'))).onPressed,
      isNull,
    );
    await tester.enterText(find.byKey(const Key('invite')), 'ROTA2026');
    await tapOn('consent');
    await tapOn('start');
    await tapOn('picked');
    await tapOn('arrived');

    Future<void> hold() async {
      await tester.ensureVisible(find.byKey(const Key('hold')));
      await tester.pumpAndSettle();
      final gesture = await tester.startGesture(
        tester.getCenter(find.byKey(const Key('hold'))),
      );
      await tester.pump(const Duration(milliseconds: 100));
      await tester.pump(const Duration(milliseconds: 1100));
      await gesture.up();
      await tester.pumpAndSettle();
    }

    for (final digit in ['0', '0', '0', '0']) {
      await tapOn('key-$digit');
    }
    await hold();
    expect(find.textContaining('does not match'), findsOneWidget);

    for (final digit in ['4', '2', '7', '1']) {
      await tapOn('key-$digit');
    }
    await hold();
    expect(find.byKey(const Key('next')), findsOneWidget);
    expect(server.status, 'delivered');

    await tapOn('next');
    expect(find.text('No order right now'), findsOneWidget);
    await app.tracker.stop();
    await tester.pumpWidget(const SizedBox());
  });

  testWidgets(
    'pausing sharing asks first; releasing the hold early does nothing',
    (tester) async {
      tester.view.physicalSize = const Size(390 * 3, 844 * 3);
      tester.view.devicePixelRatio = 3;
      addTearDown(tester.view.reset);
      final server = FakeServer()..status = 'picked_up';
      final app = controllerFor(
        server,
        tokens: MemoryTokens()..token = 'device',
      );
      await tester.pumpWidget(
        RodekApp(
          app,
          locale: const Locale('pt'),
          pollEvery: const Duration(days: 1),
        ),
      );
      await tester.pumpAndSettle();

      await tester.tap(find.byKey(const Key('sharing')));
      await tester.pumpAndSettle();
      expect(find.byType(AlertDialog), findsOneWidget);
      expect(server.sharing, isTrue);
      await tester.tap(find.byType(TextButton).last);
      await tester.pumpAndSettle();
      expect(server.sharing, isTrue);

      app.arrive();
      for (final d in ['4', '2', '7', '1']) {
        app.type(d);
      }
      await tester.pumpAndSettle();
      await tester.ensureVisible(find.byKey(const Key('hold')));
      await tester.pumpAndSettle();
      final gesture = await tester.startGesture(
        tester.getCenter(find.byKey(const Key('hold'))),
      );
      await tester.pump(const Duration(milliseconds: 300));
      await gesture.up();
      await tester.pumpAndSettle();
      expect(server.status, 'picked_up');
      await app.tracker.stop();
      await tester.pumpWidget(const SizedBox());
    },
  );
}
