import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rotanow_courier/data/credentials.dart';
import 'package:rotanow_courier/data/external_nav.dart';
import 'package:rotanow_courier/data/local_store.dart';
import 'package:rotanow_courier/data/location.dart';
import 'package:rotanow_courier/models/models.dart';
import 'package:rotanow_courier/overlay/floating_mode.dart';
import 'package:rotanow_courier/overlay/floating_platform.dart';

import 'fakes.dart';

class FakeFloating implements FloatingPlatform {
  FakeFloating({this.permitted = true});

  bool permitted;
  final List<String> calls = [];

  @override
  Future<bool> canDraw() async => permitted;

  @override
  Future<void> openPermission() async => calls.add('permission');

  @override
  Future<void> requestNotifications() async => calls.add('notifications');

  @override
  Future<void> showBubble(FloatingContent content) async => calls.add('bubble:${content.title}');

  @override
  Future<void> showNotice(FloatingContent content) async => calls.add('notice:${content.title}');

  @override
  Future<void> hide() async => calls.add('hide');
}

Future<Harness> boot({String? token}) async {
  final h = Harness(token: token);
  await h.init();
  await h.controller.boot();
  return h;
}

Future<void> settle() => Future<void>.delayed(const Duration(milliseconds: 20));

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('without a company credential the app requests no operational data', () async {
    final h = await boot();
    addTearDown(h.dispose);
    expect(h.controller.authenticated, isFalse);
    await h.controller.refresh();
    await h.controller.syncNow();
    expect(h.backend.requests, isEmpty);
    expect(h.controller.home, isNull);
  });

  test('a used or expired code adds nothing', () async {
    final h = await boot();
    addTearDown(h.dispose);
    for (final code in ['used_invite', 'expired_invite']) {
      h.backend.codeError = code;
      expect(await h.controller.pairDevice('ROTA2026', consent: true), isFalse);
      expect(h.controller.pairingError, code);
    }
    expect(h.controller.credentials, isEmpty);
  });

  test('two companies never share data, queue or location', () async {
    final h = await boot();
    addTearDown(h.dispose);
    await h.controller.pairDevice('ROTA2026', consent: true);
    expect(h.controller.businessName, 'Ciclo Centro');
    expect(h.controller.home!.orders, isNotEmpty);

    // Queued while offline for the first company.
    h.backend.offline = true;
    await h.controller.sendChat(body: 'north only');
    expect(h.controller.pendingActionCount, 1);
    h.backend.offline = false;

    h.backend.offline = true;
    await h.controller.pairDevice('SUL20261', consent: true);
    expect(h.controller.credentials, hasLength(1), reason: 'enrolment needs the network');
    h.backend.offline = false;
    await h.controller.pairDevice('SUL20261', consent: true);
    await settle();

    expect(h.controller.credentials.map((c) => c.business), ['Ciclo Centro', 'Rota Sul']);
    expect(h.controller.businessName, 'Rota Sul');
    expect(h.controller.home!.orders, isEmpty);
    expect(h.controller.pendingActionCount, 0);
    for (final mutation in h.backend.mutations) {
      if ((mutation['body'] as Map)['body'] == 'north only') {
        expect(mutation['authorization'], 'Bearer device-token');
      }
    }

    await h.controller.switchCredential('c1');
    await settle();
    expect(h.controller.businessName, 'Ciclo Centro');
    expect(h.controller.home!.orders, isNotEmpty);
    final sent = h.backend.mutations.where((m) => m['path'] == '/api/courier/messages').last;
    expect(sent['authorization'], 'Bearer device-token');
    expect(sent['device'], h.controller.vault.deviceId);
  });

  test('revoking one company keeps the other', () async {
    final h = await boot();
    addTearDown(h.dispose);
    await h.controller.pairDevice('ROTA2026', consent: true);
    await h.controller.pairDevice('SUL20261', consent: true);
    h.backend.standing['south-token'] = 'revoked';
    await h.controller.refresh();
    await settle();
    expect(h.controller.accessEnded, (code: 'revoked', business: 'Rota Sul'));
    expect(h.controller.credentials.map((c) => c.id), ['c1']);
    expect(h.controller.businessName, 'Ciclo Centro');
    expect(h.controller.home!.orders, isNotEmpty);
  });

  test('suspended or waiting shows no data and recovers when the company allows it', () async {
    final h = await boot();
    addTearDown(h.dispose);
    h.backend.standing['device-token'] = 'pending_approval';
    await h.controller.pairDevice('ROTA2026', consent: true);
    expect(h.controller.access, 'pending_approval');
    expect(h.controller.home, isNull);
    expect(h.controller.shouldTrack, isFalse);

    h.backend.standing.clear();
    await h.controller.refresh();
    expect(h.controller.access, 'active');
    expect(h.controller.home, isNotNull);

    h.backend.standing['device-token'] = 'suspended';
    await h.controller.refresh();
    expect(h.controller.blocked, isTrue);
    expect(h.controller.home, isNull);
    expect(h.controller.credentials, hasLength(1));
  });

  test('the token of the single-company version becomes a credential', () async {
    final h = await boot(token: 'device-token');
    addTearDown(h.dispose);
    expect(h.controller.credentials.single.id, Credential.legacyId);
    expect(h.secrets.values.containsKey(CredentialVault.legacyTokenKey), isFalse);
    expect(h.controller.businessName, 'Ciclo Centro');
  });

  test('positions carry the mock flag, accuracy and provider', () async {
    final h = await boot(token: 'device-token');
    addTearDown(h.dispose);
    h.location.emit(-22.9, -43.2, accuracy: 7, at: 1700000200000, isMocked: true);
    await settle();
    final point = (h.backend.positionBatches.last['points'] as List).single as Map;
    expect(point['isMocked'], isTrue);
    expect(point['accuracyM'], 7);
    expect(point['provider'], 'fused');
  });

  test('a mocked delivery is refused until a real position is sent', () async {
    final h = await boot(token: 'device-token');
    addTearDown(h.dispose);
    h.backend.orders = [FakeBackend.sampleOrder(status: 'arrived')];
    await h.controller.refresh();
    final order = h.controller.home!.orders.single;
    h.location.emit(-22.9, -43.2, at: 1700000200000, isMocked: true);
    await settle();
    Future<Object?> deliver() async => (await h.controller.submitPod(
      order,
      pin: h.backend.podPin,
      receivedBy: 'Marina',
      photo: 'data',
      signature: 'data',
    )).error;

    h.backend.mockBlocked = true;
    expect(await deliver(), 'mock_gps');
    expect(h.controller.failedActions, hasLength(1));
    expect(h.backend.lastMutation('/pod')['body']['isMocked'], isTrue);

    h.backend.mockBlocked = false;
    h.location.currentFix = const Fix(GeoPoint(-22.9, -43.2), 5, 1700000200000);
    expect(await deliver(), isNull);
    expect(h.backend.lastMutation('/pod')['body']['isMocked'], isFalse);
    final last = (h.backend.positionBatches.last['points'] as List).last as Map;
    expect(last['isMocked'], isFalse);
    expect(h.controller.failedActions, isEmpty);
  });

  test('the local database of each company is a separate file', () async {
    final store = SqliteLocalStore(factory: null, databasePath: '/tmp/rotanow.db');
    expect(await store.pathFor(''), '/tmp/rotanow.db');
    expect(await store.pathFor('abc-1'), '/tmp/rotanow_abc-1.db');
    expect(await store.pathFor('../x'), '/tmp/rotanow_x.db');
  });

  test('navigation links point at the stop', () {
    const stop = GeoPoint(-22.9031, -43.2131);
    expect(
      UrlNavigationLauncher.googleUri(stop).queryParameters['destination'],
      '-22.9031,-43.2131',
    );
    expect(UrlNavigationLauncher.wazeUri(stop).toString(), 'waze://?ll=-22.9031,-43.2131&navigate=yes');
    expect(UrlNavigationLauncher.wazeWebUri(stop).queryParameters['ll'], '-22.9031,-43.2131');
  });

  group('floating mode', () {
    test('window when allowed, notification when denied, nothing otherwise', () {
      FloatingSurface of(bool background, bool route, bool allowed) =>
          surfaceFor(inBackground: background, routeActive: route, permitted: allowed);
      expect(of(true, true, true), FloatingSurface.bubble);
      expect(of(true, true, false), FloatingSurface.notice);
      expect(of(false, true, true), FloatingSurface.none);
      expect(of(true, false, true), FloatingSurface.none);
    });

    for (final allowed in [true, false]) {
      test('follows the lifecycle with permission ${allowed ? 'granted' : 'denied'}', () async {
        final h = await boot(token: 'device-token');
        addTearDown(h.dispose);
        final platform = FakeFloating(permitted: allowed);
        final floating = FloatingModeController(
          controller: h.controller,
          platform: platform,
          prefs: h.prefs,
          language: () => 'en',
        );
        addTearDown(floating.dispose);
        await floating.start();
        expect(floating.shouldExplain, !allowed);
        final next = h.controller.currentStop!.label;
        await floating.handleLifecycle(AppLifecycleState.paused);
        expect(platform.calls, ['${allowed ? 'bubble' : 'notice'}:$next']);
        await floating.handleLifecycle(AppLifecycleState.resumed);
        expect(platform.calls.last, 'hide');
        await floating.decline();
        expect(floating.shouldExplain, isFalse);
      });
    }
  });
}
