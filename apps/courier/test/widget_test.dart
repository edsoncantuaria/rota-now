import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as img;
import 'package:rotanow_courier/app.dart';
import 'package:rotanow_courier/data/photo_source.dart';
import 'package:rotanow_courier/models/models.dart';
import 'package:rotanow_courier/realtime/live_channel.dart';
import 'package:rotanow_courier/widgets/app_map.dart';

import 'fakes.dart';

Future<Harness> pumpApp(
  WidgetTester tester, {
  String? token = 'device-token',
  bool online = true,
  bool permittedLocation = true,
  String language = 'en',
}) async {
  tester.view.physicalSize = const Size(390 * 3, 844 * 3);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
  final harness = Harness(
    token: token,
    online: online,
    permittedLocation: permittedLocation,
  );
  await harness.init(language: language);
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
  await tester.pump();
  await tester.pumpAndSettle();
  return harness;
}

Future<void> reveal(WidgetTester tester, Finder finder) async {
  final scrollables = find.ancestor(of: finder, matching: find.byType(Scrollable));
  if (scrollables.evaluate().isNotEmpty) {
    await tester.scrollUntilVisible(finder, 120, scrollable: scrollables.first);
  }
  await tester.ensureVisible(finder);
  await tester.pumpAndSettle();
  final view = tester.view.physicalSize / tester.view.devicePixelRatio;
  for (var attempt = 0; attempt < 3; attempt += 1) {
    final rect = tester.getRect(finder);
    if (rect.bottom <= view.height - 8 && rect.top >= 8) break;
    if (scrollables.evaluate().isEmpty) break;
    final delta = rect.bottom > view.height - 8
        ? -(rect.bottom - view.height + 140)
        : (8 - rect.top + 40);
    await tester.drag(scrollables.first, Offset(0, delta));
    await tester.pumpAndSettle();
  }
}

Future<void> tapKey(WidgetTester tester, Key key) async {
  final finder = find.byKey(key);
  expect(finder, findsOneWidget);
  await reveal(tester, finder);
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

Future<void> waitFor(WidgetTester tester, Finder finder, {int attempts = 60}) async {
  for (var i = 0; i < attempts; i += 1) {
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 80)));
    await tester.pump();
    if (finder.evaluate().isNotEmpty) {
      await tester.pumpAndSettle();
      return;
    }
  }
  expect(finder, findsOneWidget);
}


PickedPhoto coloredPhoto(int r, int g, int b) {
  final image = img.Image(width: 16, height: 16);
  for (var y = 0; y < image.height; y += 1) {
    for (var x = 0; x < image.width; x += 1) {
      image.setPixelRgb(x, y, r, g, b);
    }
  }
  return PickedPhoto(img.encodePng(image));
}

Future<Map<String, dynamic>> runPodWithPhoto(
  WidgetTester tester,
  Harness h, {
  required Key photoKey,
}) async {
  h.backend.orders = [FakeBackend.sampleOrder(status: 'arrived')];
  await h.controller.refresh();
  await tester.pumpAndSettle();
  h.location.emit(-22.9031, -43.2131, accuracy: 5, at: 1700000210000);
  await tester.pumpAndSettle();
  await tapKey(tester, const Key('nextAction'));
  expect(find.text('Proof of delivery'), findsOneWidget);
  await tester.enterText(find.byKey(const Key('podPin')), '4271');
  await tapKey(tester, const Key('podNext'));
  await tapKey(tester, photoKey);
  expect(find.byType(Image), findsWidgets);
  await tapKey(tester, const Key('podNext'));
  await tester.enterText(find.byKey(const Key('podReceiver')), 'Maria Souza');
  final pad = find.byKey(const Key('signaturePad'));
  await tester.ensureVisible(pad);
  await tester.pumpAndSettle();
  final gesture = await tester.startGesture(tester.getCenter(pad));
  await gesture.moveBy(const Offset(40, 10));
  await gesture.moveBy(const Offset(50, -20));
  await gesture.up();
  await tester.pump();
  await tapKey(tester, const Key('podNext'));
  final submit = find.byKey(const Key('podSubmit'));
  await reveal(tester, submit);
  await tester.tap(submit);
  await tester.pump();
  await waitFor(tester, find.text('Delivery complete'));
  return h.backend.lastMutation('/pod')['body'] as Map<String, dynamic>;
}

img.Pixel decodePodPhoto(Map<String, dynamic> body) {
  final photo = body['photo'] as String;
  expect(photo.startsWith('data:image/jpeg;base64,'), isTrue);
  final bytes = base64Decode(photo.split(',').last);
  expect(bytes.length, lessThanOrEqualTo(photoMaxBytes));
  expect(bytes[0], 0xFF);
  expect(bytes[1], 0xD8);
  final decoded = img.decodeJpg(bytes);
  expect(decoded, isNotNull);
  return decoded!.getPixel(8, 8);
}

void main() {
  testWidgets('pairing validates code, accepts consent and opens the route map', (tester) async {
    final h = await pumpApp(tester, token: null);
    expect(find.text('Pair this device'), findsOneWidget);
    expect(find.textContaining('Camera preview unavailable'), findsOneWidget);
    final pairButton = find.byKey(const Key('pairButton'));
    expect(tester.widget<FilledButton>(pairButton).onPressed, isNull);

    await tester.enterText(find.byKey(const Key('pairCode')), 'BADCODE1');
    await tapKey(tester, const Key('validateCode'));
    expect(find.byKey(const Key('pairError')), findsOneWidget);
    expect(find.textContaining('Invalid pairing code'), findsOneWidget);

    await tester.enterText(find.byKey(const Key('pairCode')), 'ROTA2026');
    await tapKey(tester, const Key('validateCode'));
    expect(find.byKey(const Key('pairInfo')), findsOneWidget);
    expect(find.textContaining('Ciclo Centro'), findsOneWidget);
    expect(find.textContaining('Rui Alves'), findsOneWidget);

    await tapKey(tester, const Key('consentCheckbox'));
    await tapKey(tester, const Key('pairButton'));
    expect(h.secrets.token, 'device-token');
    expect(h.controller.consentVersion, '1');
    // The header names the company the driver is working for.
    expect(
      find.descendant(of: find.byKey(const Key('companySwitcher')), matching: find.text('Ciclo Centro')),
      findsOneWidget,
    );
    expect(find.byKey(const Key('mapAttribution')), findsOneWidget);
    expect(find.text('© OpenStreetMap contributors'), findsWidgets);
    expect(find.text('CD Botafogo'), findsOneWidget);
    final enroll = h.backend.mutations.firstWhere((m) => m['path'] == '/api/courier/enroll');
    expect((enroll['body'] as Map<String, dynamic>)['invite'], 'ROTA2026');
    expect((enroll['body'] as Map<String, dynamic>)['consent'], isTrue);
  });

  testWidgets('route map shows dispatch plan, accepts live assignment, geofence and navigation', (
    tester,
  ) async {
    final h = await pumpApp(tester);
    h.backend.planJson = FakeBackend.assignedPlanJson();
    await h.controller.refresh();
    await tester.pumpAndSettle();

    expect(find.byType(CourierMap), findsOneWidget);
    expect(find.byKey(const Key('mapAttribution')), findsOneWidget);
    expect(find.byKey(const Key('newRouteCard')), findsOneWidget);
    expect(find.textContaining('Rota Centro'), findsWidgets);

    await tapKey(tester, const Key('acceptRoute'));
    final ack = h.backend.lastMutation('/route/ack');
    expect((ack['body'] as Map<String, dynamic>)['planId'], 'plan-1');
    expect(ack['mutationId'], isNotNull);
    expect(find.byKey(const Key('newRouteCard')), findsNothing);

    expect(find.byKey(const Key('stop-plan:s-pickup')), findsOneWidget);
    expect(find.byKey(const Key('stop-plan:s-dropoff')), findsOneWidget);

    await tapKey(tester, const Key('navigate-plan:s-pickup'));
    await tapKey(tester, const Key('navGoogle'));
    expect(h.launcher.calls, contains('google:-22.901,-43.218'));

    // Live assignment event refreshes the assigned route and shows the new route card again.
    h.backend.planJson = FakeBackend.assignedPlanJson(
      id: 'plan-2',
      name: 'Rota Zona Sul',
      status: 'assigned',
    );
    h.live.setConnected(true);
    h.live.emit(const LiveEvent('assignment', {'planId': 'plan-2'}));
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('newRouteCard')), findsOneWidget);
    expect(find.textContaining('Rota Zona Sul'), findsWidgets);

    // GPS fix near the pickup triggers the local geofence banner, event and offline-queued upload.
    h.location.emit(-22.9015, -43.218, accuracy: 6, at: 1700000200000);
    await tester.pump();
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('geofenceBanner')), findsOneWidget);
    expect(find.text('At the pickup point'), findsOneWidget);
    expect(h.controller.events.any((e) => e.kind == 'geofence'), isTrue);
    expect(h.backend.positionBatches, isNotEmpty);
    expect(
      (h.backend.positionBatches.last['points'] as List<dynamic>).single['id'],
      isNotNull,
    );
    h.controller.dismissGeofenceNotice();
    await tester.pumpAndSettle();
    expect(find.byKey(const Key('geofenceBanner')), findsNothing);
  });

  testWidgets('offline actions persist in the SQLite queue and sync when the network returns', (
    tester,
  ) async {
    final h = await pumpApp(tester);
    h.backend.offline = true;
    await tapKey(tester, const Key('nextAction'));
    expect(find.byKey(const Key('offlineNotice')), findsOneWidget);
    expect(find.byKey(const Key('pendingChip')), findsOneWidget);
    expect(h.controller.pendingActionCount, 1);
    expect(h.controller.statusOf(h.controller.home!.orders.single), 'en_route_pickup');

    await tapKey(tester, const Key('pendingChip'));
    expect(find.text('Pending items'), findsOneWidget);
    expect(find.text('Head to pickup'), findsOneWidget);
    await tester.tap(find.byTooltip('Close'));
    await tester.pumpAndSettle();

    h.backend.offline = false;
    await h.controller.syncNow();
    await tester.pumpAndSettle();
    final pickup = h.backend.lastMutation('/en-route-pickup');
    expect(pickup['mutationId'], isNotNull);
    expect(h.controller.pendingCount, 0);
    expect(find.byKey(const Key('pendingChip')), findsNothing);
    expect(h.backend.orders.single['status'], 'en_route_pickup');
  });

  testWidgets('POD captures PIN, receiver, photo, signature and GPS stamp', (tester) async {
    final h = await pumpApp(tester);
    h.backend.orders = [FakeBackend.sampleOrder(status: 'arrived')];
    await h.controller.refresh();
    await tester.pumpAndSettle();
    h.location.emit(-22.9031, -43.2131, accuracy: 5, at: 1700000210000);
    await tester.pumpAndSettle();
    expect(h.controller.position, isNotNull);
    h.photos.photo = PickedPhoto(tinyPng());

    await tapKey(tester, const Key('nextAction'));
    expect(find.text('Proof of delivery'), findsOneWidget);
    expect(find.textContaining('GPS'), findsWidgets);
    expect(find.byKey(const Key('podStamp')), findsOneWidget);

    await tester.enterText(find.byKey(const Key('podPin')), '0000');
    await tapKey(tester, const Key('podNext'));
    await tapKey(tester, const Key('podPhoto'));
    expect(find.byType(Image), findsWidgets);
    await tapKey(tester, const Key('podNext'));
    await tester.enterText(find.byKey(const Key('podReceiver')), 'Maria Souza');
    final pad = find.byKey(const Key('signaturePad'));
    await tester.ensureVisible(pad);
    await tester.pumpAndSettle();
    final gesture = await tester.startGesture(tester.getCenter(pad));
    await gesture.moveBy(const Offset(40, 10));
    await gesture.moveBy(const Offset(50, -20));
    await gesture.up();
    await tester.pump();
    await tapKey(tester, const Key('podNext'));

    final submit = find.byKey(const Key('podSubmit'));
    await reveal(tester, submit);
    await tester.tap(submit);
    await tester.pump();
    await waitFor(tester, find.byKey(const Key('podPinError')));
    expect(find.textContaining('Wrong PIN'), findsOneWidget);

    // A wrong code goes back to the first step; photo and signature are kept.
    await tester.enterText(find.byKey(const Key('podPin')), '4271');
    await tapKey(tester, const Key('podNext'));
    await tapKey(tester, const Key('podNext'));
    await tapKey(tester, const Key('podNext'));
    await reveal(tester, submit);
    await tester.tap(submit);
    await tester.pump();
    await waitFor(tester, find.text('Delivery complete'));
    expect(find.text('Delivery complete'), findsOneWidget);
    final pod = h.backend.lastMutation('/pod');
    final body = pod['body'] as Map<String, dynamic>;
    expect(body['pin'], '4271');
    expect(body['receivedBy'], 'Maria Souza');
    expect((body['photo'] as String).startsWith('data:image/jpeg;base64,'), isTrue);
    expect((body['signature'] as String).startsWith('data:image/png;base64,'), isTrue);
    expect(body['lat'], closeTo(-22.9031, 0.001));
    expect(body['lng'], closeTo(-43.2131, 0.001));
    expect(body['capturedAt'], isA<int>());
    expect(pod['mutationId'], isNotNull);
    await tapKey(tester, const Key('podBack'));
    expect(find.text('No active route'), findsOneWidget);
  });


  testWidgets('POD sends the real camera photo re-encoded as JPEG', (tester) async {
    final h = await pumpApp(tester);
    h.photos.cameraPhoto = coloredPhoto(220, 30, 30);
    h.photos.galleryPhoto = coloredPhoto(30, 30, 220);
    final body = await runPodWithPhoto(tester, h, photoKey: const Key('podPhoto'));
    expect(h.photos.takeCalls, 1);
    expect(h.photos.galleryCalls, 0);
    final pixel = decodePodPhoto(body);
    expect(pixel.r, greaterThan(170));
    expect(pixel.b, lessThan(90));
  });

  testWidgets('POD sends the real gallery photo re-encoded as JPEG', (tester) async {
    final h = await pumpApp(tester);
    h.photos.cameraPhoto = coloredPhoto(220, 30, 30);
    h.photos.galleryPhoto = coloredPhoto(30, 30, 220);
    final body = await runPodWithPhoto(tester, h, photoKey: const Key('podGallery'));
    expect(h.photos.takeCalls, 0);
    expect(h.photos.galleryCalls, 1);
    final pixel = decodePodPhoto(body);
    expect(pixel.b, greaterThan(170));
    expect(pixel.r, lessThan(90));
  });

  testWidgets('POD recovers a photo lost by the Android picker', (tester) async {
    final h = await pumpApp(tester);
    h.photos.lostPhoto = coloredPhoto(30, 200, 60);
    final body = await runPodWithPhoto(tester, h, photoKey: const Key('podPhoto'));
    expect(h.photos.recoverCalls, greaterThanOrEqualTo(1));
    final pixel = decodePodPhoto(body);
    expect(pixel.g, greaterThan(150));
    expect(pixel.r, lessThan(100));
  });

  testWidgets('planner builds by address, computes on the map, shows timeline and starts navigation', (
    tester,
  ) async {
    final h = await pumpApp(tester);
    h.location.emit(-22.901, -43.218, accuracy: 5, at: 1700000200000);
    await tester.pumpAndSettle();

    await tapKey(tester, const Key('navPlanner'));
    expect(find.text('Route Planner'), findsWidgets);
    await tapKey(tester, const Key('location-start'));
    expect(h.planner.draft.start.located, isTrue);
    // The fields stay on screen whatever pins the point; the point survives the switch.
    expect(find.byKey(const Key('place-start')), findsOneWidget);
    expect(find.byKey(const Key('placeValue-start')), findsOneWidget);
    await tapKey(tester, const Key('type-start'));
    expect(find.byKey(const Key('place-start')), findsOneWidget);
    expect(h.planner.draft.start.located, isTrue);
    expect(find.byKey(const Key('addSingleMap')), findsNothing);

    await tapKey(tester, const Key('addSingleAddress'));
    await tester.enterText(
      find.byKey(const Key('place-sheet-single')),
      'Avenida Rio Branco',
    );
    await tester.pump(const Duration(milliseconds: 700));
    await tester.pumpAndSettle();
    expect(find.text('Avenida Rio Branco, 100, Rio de Janeiro'), findsOneWidget);
    await tester.tap(find.text('Avenida Rio Branco, 100, Rio de Janeiro'));
    await tester.pumpAndSettle();
    await tapKey(tester, const Key('addSingleConfirm'));
    await tester.pumpAndSettle();
    expect(h.planner.draft.singles.length, 1);
    expect(h.planner.draft.singles.single.place.located, isTrue);

    await tapKey(tester, const Key('calculateRoute'));
    final planRequest = h.backend.lastMutation('/route/plan');
    expect(planRequest['body'], isA<Map<String, dynamic>>());
    expect(find.byKey(const Key('planResult')), findsOneWidget);
    expect(find.text('Best route'), findsOneWidget);
    expect(find.byKey(const Key('timelineStop-0')), findsOneWidget);
    expect(find.byKey(const Key('timelineStop-2')), findsOneWidget);
    expect(find.text('15 min to spare'), findsOneWidget);

    await tapKey(tester, const Key('startPlannerNav'));
    expect(find.text('Planner route'), findsOneWidget);
    expect(find.text('Av. Rio Branco, 100'), findsOneWidget);
    await tapKey(tester, const Key('completeStop'));
    expect(h.controller.plannerRoute!.stops.first.completed, isTrue);
    expect(find.text('Av. Atlântica, 2000'), findsOneWidget);
  });

  testWidgets('chat shows dispatch messages, sends online and queues when offline', (tester) async {
    final h = await pumpApp(tester);
    h.backend.shiftMessages.add({
      'id': 'm0',
      'orderId': null,
      'courierId': 'c1',
      'sender': 'dispatch',
      'body': 'Bom dia, rota liberada.',
      'at': 1700000000000,
    });
    await tapKey(tester, const Key('navChat'));
    expect(find.text('Bom dia, rota liberada.'), findsOneWidget);

    await tester.enterText(find.byKey(const Key('chatInput')), 'A caminho');
    await tester.pump();
    await tapKey(tester, const Key('chatSend'));
    expect(h.backend.lastMutation('/api/courier/messages')['mutationId'], isNotNull);
    expect(find.text('A caminho'), findsOneWidget);

    h.backend.offline = true;
    await tester.enterText(find.byKey(const Key('chatInput')), 'Mensagem offline');
    await tester.pump();
    await tapKey(tester, const Key('chatSend'));
    expect(find.byKey(const Key('pendingChip')), findsOneWidget);
    expect(find.text('Mensagem offline'), findsOneWidget);
    expect(find.text('Queued'), findsOneWidget);

    h.live.emit(
      const LiveEvent('chat', {
        'message': {
          'id': 'live-1',
          'orderId': null,
          'courierId': 'c1',
          'sender': 'dispatch',
          'body': 'Recebido, obrigado.',
          'at': 1700000300000,
        },
      }),
    );
    await tester.pumpAndSettle();
    expect(find.text('Recebido, obrigado.'), findsOneWidget);

    h.backend.offline = false;
    await h.controller.syncNow();
    await tester.pumpAndSettle();
    expect(h.backend.shiftMessages.any((m) => m['body'] == 'Mensagem offline'), isTrue);
    expect(find.byKey(const Key('pendingChip')), findsNothing);
  });

  testWidgets('issue report and failed delivery send reason, note and photo', (tester) async {
    final h = await pumpApp(tester);
    h.photos.photo = PickedPhoto(tinyPng());
    await tapKey(tester, const Key('orderDetails'));
    expect(find.text('R-2044'), findsWidgets);
    await tapKey(tester, const Key('reportIssueButton'));
    expect(find.text('Report issue'), findsOneWidget);
    await tapKey(tester, const Key('reason-absent'));
    await tester.enterText(find.byKey(const Key('issueNote')), 'Ninguém atendeu');
    await tapKey(tester, const Key('issuePhoto'));
    await tapKey(tester, const Key('photoCamera'));
    expect(find.byType(Image), findsWidgets);
    await tapKey(tester, const Key('issueSubmit'));
    final issue = h.backend.lastMutation('/issue');
    final issueBody = issue['body'] as Map<String, dynamic>;
    expect(issueBody['reason'], 'absent');
    expect(issueBody['note'], 'Ninguém atendeu');
    expect((issueBody['photo'] as String).startsWith('data:image/jpeg;base64,'), isTrue);
    expect(issue['mutationId'], isNotNull);

    await tapKey(tester, const Key('failDeliveryButton'));
    expect(find.text('Delivery failed'), findsWidgets);
    await tapKey(tester, const Key('reason-damaged'));
    await tester.enterText(find.byKey(const Key('issueNote')), 'Caixa amassada');
    await tapKey(tester, const Key('issueSubmit'));
    final fail = h.backend.lastMutation('/fail');
    expect((fail['body'] as Map<String, dynamic>)['reason'], contains('Damaged parcel'));
    expect((fail['body'] as Map<String, dynamic>)['code'], 'damaged');
    await tester.pumpAndSettle();
    expect(h.controller.home?.orders, isEmpty);
    expect(find.text('No active route'), findsWidgets);
  });

  testWidgets('account switches theme and language and signs out with confirmation', (tester) async {
    final h = await pumpApp(tester);
    await tapKey(tester, const Key('navAccount'));
    expect(find.text('Account'), findsWidgets);
    await tapKey(tester, const Key('themeDark'));
    expect(h.settings.theme, ThemeChoice.dark);
    final scaffold = tester.element(find.byType(Scaffold).first);
    expect(Theme.of(scaffold).brightness, Brightness.dark);

    await tapKey(tester, const Key('lang-pt'));
    expect(h.settings.language, 'pt');
    expect(find.text('Conta'), findsWidgets);
    expect(h.prefs.snapshot().language, 'pt');
    expect(h.prefs.snapshot().theme, ThemeChoice.dark);

    await tapKey(tester, const Key('leaveButton'));
    expect(h.backend.mutations.any((m) => m['path'] == '/api/courier/leave'), isFalse);
    await tester.tap(find.widgetWithText(FilledButton, 'Sair'));
    await tester.pump();
    await tester.runAsync(() => Future<void>.delayed(const Duration(milliseconds: 150)));
    await tester.pumpAndSettle();
    expect(h.secrets.token, isNull);
    expect(h.backend.mutations.any((m) => m['path'] == '/api/courier/leave'), isTrue);
    expect(find.text('Pareie este aparelho'), findsOneWidget);
  });
}
