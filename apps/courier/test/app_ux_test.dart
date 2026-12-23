import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rotanow_courier/app.dart';
import 'package:rotanow_courier/data/credentials.dart';
import 'package:rotanow_courier/widgets/app_map.dart';
import 'package:rotanow_courier/widgets/truck_loader.dart';

import 'fakes.dart';

const _now = 1700000200000;
const _day = 24 * 60 * 60 * 1000;

Future<Harness> _pump(
  WidgetTester tester, {
  String? token = 'device-token',
  bool onboarded = true,
  String language = 'en',
  Size size = const Size(390, 844),
  double textScale = 1,
}) async {
  tester.view.physicalSize = size * 2;
  tester.view.devicePixelRatio = 2;
  tester.platformDispatcher.textScaleFactorTestValue = textScale;
  addTearDown(tester.view.reset);
  addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
  final harness = Harness(token: token);
  await harness.init(onboarded: onboarded, language: language);
  addTearDown(() async {
    await tester.pumpWidget(const SizedBox());
    await harness.dispose();
  });
  await tester.pumpWidget(
    RotaNowApp(
      controller: harness.controller,
      planner: harness.planner,
      settings: harness.settings,
      enableMapTiles: false,
      scannerEnabled: false,
    ),
  );
  await _settle(tester);
  return harness;
}

/// Loaders never stop, so time is advanced instead of waiting for stillness.
Future<void> _settle(WidgetTester tester, [int frames = 12]) async {
  for (var i = 0; i < frames; i += 1) {
    await tester.pump(const Duration(milliseconds: 100));
  }
}

Future<void> _tap(WidgetTester tester, String key) async {
  final finder = find.byKey(Key(key));
  await tester.ensureVisible(finder);
  await _settle(tester, 4);
  await tester.tap(finder);
  await _settle(tester);
}

/// Adds the second company to the phone, keeping the first one selected.
Future<void> _addSouth(Harness h) async {
  await h.controller.vault.put(
    const Credential(
      id: 'c2',
      token: 'south-token',
      serverUrl: 'http://test.local',
      business: 'Rota Sul',
      courierName: 'Rui Alves',
    ),
  );
  await h.controller.vault.select(h.controller.credentials.first.id);
}

List<Map<String, dynamic>> _sharingCalls(Harness h) => [
  for (final m in h.backend.mutations)
    if (m['path'] == '/api/courier/sharing') m,
];

Map<String, dynamic> _pickupBody(Harness h) =>
    h.backend.lastMutation('/pickup')['body'] as Map<String, dynamic>;

Future<Harness> _atPickupStage(WidgetTester tester) async {
  final h = await _pump(tester);
  h.backend.orders = [FakeBackend.sampleOrder(status: 'en_route_pickup')];
  await h.controller.refresh();
  await _settle(tester);
  return h;
}

void main() {
  group('pickup away from the store', () {
    testWidgets('inside the radius there is no question', (tester) async {
      final h = await _atPickupStage(tester);
      // About 120 m away: inside the radius, outside the arrival geofence.
      h.location.emit(-22.9021, -43.218, accuracy: 8, at: _now);
      await _settle(tester);
      await _tap(tester, 'nextAction');
      expect(find.byType(AlertDialog), findsNothing);
      expect(_pickupBody(h).containsKey('offSite'), isFalse);
      expect(_pickupBody(h).containsKey('locationUnavailable'), isFalse);
    });

    testWidgets('outside asks, and going back sends nothing', (tester) async {
      final h = await _atPickupStage(tester);
      h.location.emit(-22.9031, -43.2131, accuracy: 8, at: _now);
      await _settle(tester);
      // The arrival banner is not shown this far from the store.
      await _tap(tester, 'nextAction');
      expect(find.textContaining('Confirm that you are collecting away'), findsOneWidget);
      await tester.tap(find.text('Back'));
      await _settle(tester);
      expect(h.backend.mutations.where((m) => '${m['path']}'.endsWith('/pickup')), isEmpty);
    });

    testWidgets('confirming anyway sends the flag and the distance', (tester) async {
      final h = await _atPickupStage(tester);
      h.location.emit(-22.9031, -43.2131, accuracy: 8, at: _now);
      await _settle(tester);
      await _tap(tester, 'nextAction');
      await tester.tap(find.text('Confirm anyway'));
      await _settle(tester);
      expect(_pickupBody(h)['offSite'], isTrue);
      expect(_pickupBody(h)['distanceM'], greaterThan(150));
    });

    testWidgets('without a reliable position it asks and says so', (tester) async {
      final h = await _atPickupStage(tester);
      h.location.emit(-22.9021, -43.218, accuracy: 500, at: _now);
      await _settle(tester);
      await _tap(tester, 'nextAction');
      expect(find.textContaining('could not be confirmed'), findsOneWidget);
      await tester.tap(find.text('Confirm anyway'));
      await _settle(tester);
      expect(_pickupBody(h)['locationUnavailable'], isTrue);
    });

    testWidgets('the order sheet asks too, and the offline queue keeps the flag', (tester) async {
      final h = await _atPickupStage(tester);
      h.location.emit(-22.9031, -43.2131, accuracy: 8, at: _now);
      await _settle(tester);
      await _tap(tester, 'orderDetails');
      h.backend.offline = true;
      await _tap(tester, 'actionPickup');
      await tester.tap(find.text('Confirm anyway'));
      await _settle(tester);
      expect(h.controller.pendingActions.single.body?['offSite'], isTrue);
      h.backend.offline = false;
      await h.controller.syncNow();
      await _settle(tester);
      expect(_pickupBody(h)['offSite'], isTrue);
    });
  });

  group('welcome', () {
    testWidgets('shows once, keeps the language and leads to pairing', (tester) async {
      final h = await _pump(tester, token: null, onboarded: false);
      expect(find.byKey(const Key('onboardingContinue')), findsOneWidget);
      expect(find.text('Olá'), findsOneWidget);
      await tester.pump(const Duration(milliseconds: 2300));
      await _settle(tester);
      expect(find.text('Hello'), findsOneWidget);
      await _tap(tester, 'onboarding-lang-es');
      expect(find.text('Continuar'), findsOneWidget);
      await _tap(tester, 'onboardingContinue');
      expect(find.byKey(const Key('pairCode')), findsOneWidget);
      expect(h.prefs.onboarded, isTrue);
      expect(h.prefs.language, 'es');
    });

    testWidgets('does not show again, nor to who is already paired', (tester) async {
      await _pump(tester, onboarded: false);
      expect(find.byKey(const Key('onboardingContinue')), findsNothing);
      expect(find.byKey(const Key('companySwitcher')), findsOneWidget);
    });

    testWidgets('respects reduced motion', (tester) async {
      tester.platformDispatcher.accessibilityFeaturesTestValue = const FakeAccessibilityFeatures(
        disableAnimations: true,
      );
      addTearDown(tester.platformDispatcher.clearAccessibilityFeaturesTestValue);
      await _pump(tester, token: null, onboarded: false);
      await tester.pumpAndSettle(const Duration(milliseconds: 2300));
      expect(find.text('Olá'), findsOneWidget);
    });
  });

  group('changing company', () {
    testWidgets('goes offline on the one left, then online on the other', (tester) async {
      final h = await _pump(tester);
      await _addSouth(h);
      await _tap(tester, 'companySwitcher');
      expect(find.byKey(const Key('status-c2')), findsOneWidget);
      h.backend.mutations.clear();
      await _tap(tester, 'company-c2');
      final calls = _sharingCalls(h);
      expect(calls.map((c) => (c['body'] as Map)['sharing']), [false, true]);
      expect(calls.first['authorization'], 'Bearer device-token');
      expect(calls.last['authorization'], 'Bearer south-token');
      expect(h.controller.businessName, 'Rota Sul');
      expect(h.controller.credentials, hasLength(2));
      expect(h.backend.sharing, isFalse);
      expect(h.backend.southSharing, isTrue);
      expect(find.text('You went offline at Ciclo Centro and online at Rota Sul.'), findsOneWidget);
    });

    testWidgets('keeps the offline for later when the old company cannot be reached', (
      tester,
    ) async {
      final h = await _pump(tester);
      await _addSouth(h);
      h.backend.unreachable.add('device-token');
      await h.controller.switchCredential('c2');
      await _settle(tester);
      expect(h.prefs.pendingOffline, hasLength(1));
      expect(find.textContaining('when the network returns'), findsOneWidget);
      h.backend.unreachable.clear();
      await h.controller.flushPendingOffline();
      await _settle(tester);
      expect(h.prefs.pendingOffline, isEmpty);
      expect(h.backend.sharing, isFalse);
    });

    testWidgets('offers to try again when the new company does not answer', (tester) async {
      final h = await _pump(tester);
      await _addSouth(h);
      h.backend.unreachable.add('south-token');
      await h.controller.switchCredential('c2');
      await _settle(tester);
      expect(find.text('Try again'), findsWidgets);
      h.backend.unreachable.clear();
      await h.controller.retrySwitchOnline();
      await _settle(tester);
      expect(h.backend.southSharing, isTrue);
      expect(h.controller.switchNotice?.onlineFailed, isFalse);
    });
  });

  group('chat', () {
    Future<Harness> openChat(WidgetTester tester, [List<Map<String, dynamic>>? messages]) async {
      final h = await _pump(tester);
      h.backend.shiftMessages.addAll(messages ?? const []);
      await _tap(tester, 'navChat');
      return h;
    }

    Map<String, dynamic> message(String id, String body, int at) => {
      'id': id,
      'orderId': null,
      'courierId': 'c1',
      'sender': 'dispatch',
      'body': body,
      'at': at,
    };

    testWidgets('separates the days and drops what is older than seven', (tester) async {
      await openChat(tester, [
        message('old', 'Expired', _now - 8 * _day),
        message('a', 'Earlier', _now - 3 * _day),
        message('b', 'Last night', _now - _day),
        message('c', 'This morning', _now),
      ]);
      expect(find.text('Expired'), findsNothing);
      expect(find.text('Today'), findsOneWidget);
      expect(find.text('Yesterday'), findsOneWidget);
      expect(find.textContaining('/2023'), findsOneWidget);
    });

    testWidgets('records, shows the timer and sends the voice message', (tester) async {
      final h = await openChat(tester);
      await _tap(tester, 'chatMic');
      expect(find.byKey(const Key('voiceTimer')), findsOneWidget);
      await tester.pump(const Duration(seconds: 2));
      expect(tester.widget<Text>(find.byKey(const Key('voiceTimer'))).data, isNot('0:00'));
      await _tap(tester, 'voiceSend');
      final body = h.backend.lastMutation('/api/courier/messages')['body'] as Map<String, dynamic>;
      expect(body['audio'], startsWith('data:audio/mp4;base64,'));
      expect(body['durationMs'], 4200);
      expect(find.byKey(const Key('voice-m1')), findsOneWidget);
    });

    testWidgets('cancelling sends nothing, by button or by swipe', (tester) async {
      final h = await openChat(tester);
      await _tap(tester, 'chatMic');
      await _tap(tester, 'voiceCancel');
      await _tap(tester, 'chatMic');
      await tester.fling(find.byKey(const Key('recordingBar')), const Offset(-200, 0), 800);
      await _settle(tester);
      expect(h.recorder.cancels, 2);
      expect(find.byKey(const Key('chatInput')), findsOneWidget);
      expect(h.backend.shiftMessages, isEmpty);
    });

    testWidgets('explains a denied microphone', (tester) async {
      final h = await openChat(tester);
      h.recorder.permitted = false;
      await _tap(tester, 'chatMic');
      expect(find.byKey(const Key('micDenied')), findsOneWidget);
      expect(h.recorder.starts, 0);
    });

    testWidgets('queues the voice message offline and plays it from the queue', (tester) async {
      final h = await openChat(tester);
      h.backend.offline = true;
      await _tap(tester, 'chatMic');
      await _tap(tester, 'voiceSend');
      final pending = h.controller.pendingActions.single;
      expect(pending.body?['audio'], startsWith('data:audio/mp4'));
      final key = 'voice-${pending.clientMutationId}';
      await _tap(tester, key);
      expect(h.player.calls, ['play:${pending.clientMutationId}']);
      h.player.positionEvents.add(const Duration(milliseconds: 2100));
      await _settle(tester, 2);
      final bar = tester.widget<FractionallySizedBox>(
        find.byKey(Key('voiceProgress-${pending.clientMutationId}')),
      );
      expect(bar.widthFactor, closeTo(0.5, 0.01));
      await _tap(tester, key);
      expect(h.player.calls.last, 'pause');
    });
  });

  group('history', () {
    List<Map<String, dynamic>> items() => [
      FakeBackend.historyItem('1', 'delivered', _now - 1000),
      FakeBackend.historyItem('2', 'failed', _now - 2000),
      FakeBackend.historyItem('3', 'pickup', _now - 2 * _day, offSite: true),
      FakeBackend.historyItem('4', 'delivered', _now - 20 * _day),
    ];

    testWidgets('counts, filters by period and status', (tester) async {
      final h = await _pump(tester);
      h.backend.historyItems = {'device-token': items()};
      await _tap(tester, 'navHistory');
      expect(find.byKey(const Key('historyItem-1')), findsOneWidget);
      expect(find.byKey(const Key('historyItem-3')), findsOneWidget);
      expect(find.byKey(const Key('historyItem-4')), findsNothing);
      expect(find.text('Pickup confirmed away from the point'), findsOneWidget);
      expect(find.textContaining('Whole company · pickups: 1'), findsOneWidget);
      await tester.tap(find.text('30 days'));
      await _settle(tester);
      expect(find.byKey(const Key('historyItem-4')), findsOneWidget);
      await _tap(tester, 'history-failed');
      expect(find.byKey(const Key('historyItem-2')), findsOneWidget);
      expect(find.byKey(const Key('historyItem-1')), findsNothing);
      expect(h.backend.historyRequests.last.queryParameters['status'], 'failed');
    });

    testWidgets('consolidates the companies, each asked with its own token', (tester) async {
      final h = await _pump(tester);
      await _addSouth(h);
      h.backend.historyItems = {
        'device-token': items(),
        'south-token': [FakeBackend.historyItem('9', 'delivered', _now - 500)],
      };
      await _tap(tester, 'navHistory');
      expect(find.byKey(const Key('historyItem-9')), findsNothing);
      await tester.tap(find.text('All'));
      await _settle(tester);
      expect(find.byKey(const Key('historyItem-9')), findsOneWidget);
      expect(find.byKey(const Key('historyItem-1')), findsOneWidget);
    });

    testWidgets('says when it is empty and when it cannot load', (tester) async {
      final h = await _pump(tester);
      await _tap(tester, 'navHistory');
      expect(find.byKey(const Key('historyEmpty')), findsOneWidget);
      h.backend.offline = true;
      await tester.tap(find.text('30 days'));
      await _settle(tester);
      expect(find.byKey(const Key('historyError')), findsOneWidget);
    });
  });

  testWidgets('each delivery step blocks until it is complete', (tester) async {
    final h = await _pump(tester);
    h.backend.orders = [FakeBackend.sampleOrder(status: 'arrived')];
    await h.controller.refresh();
    h.location.emit(-22.9031, -43.2131, accuracy: 5, at: _now);
    await _settle(tester);
    await _tap(tester, 'nextAction');
    expect(find.textContaining('Step 1 of 4'), findsOneWidget);
    expect(find.byKey(const Key('podPrev')), findsNothing);
    await _tap(tester, 'podNext');
    expect(find.text('Enter the 4-digit PIN.'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('podPin')), '4271');
    await _tap(tester, 'podNext');
    await _tap(tester, 'podNext');
    expect(find.textContaining('Step 2 of 4'), findsOneWidget);
    expect(find.byKey(const Key('podError')), findsOneWidget);
    await _tap(tester, 'podPrev');
    expect(find.text('4271'), findsOneWidget);
  });

  group('loader', () {
    Widget host(Widget child) => RepaintBoundary(
      child: MaterialApp(
        home: Scaffold(body: Center(child: child)),
      ),
    );

    testWidgets('moves, and stands still with reduced motion', (tester) async {
      await tester.pumpWidget(host(const TruckLoader(semanticsLabel: 'Loading')));
      expect(tester.hasRunningAnimations, isTrue);
      await tester.pumpWidget(
        MediaQuery(
          data: const MediaQueryData(disableAnimations: true),
          child: const Directionality(
            textDirection: TextDirection.ltr,
            child: TruckLoader(semanticsLabel: 'Loading'),
          ),
        ),
      );
      await tester.pumpAndSettle();
      expect(tester.hasRunningAnimations, isFalse);
    });

    testWidgets('matches the drawing', (tester) async {
      await tester.pumpWidget(host(const TruckLoader(width: 200, semanticsLabel: 'Loading')));
      await tester.pump(const Duration(milliseconds: 225));
      await expectLater(find.byType(TruckLoader), matchesGoldenFile('goldens/truck_loader.png'));
    });
  });

  test('no tile address belongs to a service that asks for a key', () {
    final url = Uri.parse(AppTiles.url);
    expect(url.host, 'tile.openstreetmap.org');
    expect(url.query, isEmpty);
    expect(utf8.decode(utf8.encode(AppTiles.url)), isNot(contains('cartocdn')));
    expect(AppTiles.userAgentPackageName, 'br.com.edsondev.rotanow_courier');
  });

  for (final language in ['pt', 'es']) {
    testWidgets('fits 360×780 with large text in $language', (tester) async {
      final h = await _pump(tester, language: language, size: const Size(360, 780), textScale: 1.3);
      await _addSouth(h);
      h.backend.historyItems = {
        'device-token': [FakeBackend.historyItem('1', 'pickup', _now - 1000, offSite: true)],
      };
      for (final tab in ['navPlanner', 'navChat', 'navHistory', 'navAccount', 'navRoute']) {
        await _tap(tester, tab);
      }
      await _tap(tester, 'companySwitcher');
      await tester.tapAt(const Offset(10, 10));
      await _settle(tester);
      await _tap(tester, 'orderDetails');
      await tester.tapAt(const Offset(10, 10));
      await _settle(tester);
      h.backend.orders = [FakeBackend.sampleOrder(status: 'arrived')];
      await h.controller.refresh();
      h.location.emit(-22.9031, -43.2131, accuracy: 5, at: _now);
      await _settle(tester);
      await _tap(tester, 'nextAction');
      await tester.enterText(find.byKey(const Key('podPin')), '4271');
      await _tap(tester, 'podNext');
      expect(tester.takeException(), isNull);
    });

    testWidgets('welcome and pairing fit 360×780 with large text in $language', (tester) async {
      await _pump(
        tester,
        token: null,
        onboarded: false,
        language: language,
        size: const Size(360, 780),
        textScale: 1.3,
      );
      await _tap(tester, 'onboardingContinue');
      expect(tester.takeException(), isNull);
    });
  }
}
