import 'package:flutter_test/flutter_test.dart';
import 'package:ronda_courier/controller.dart';
import 'package:ronda_courier/location.dart';
import 'package:ronda_courier/models.dart';

import 'fakes.dart';

void main() {
  test('tracks only a picked-up order with sharing on', () async {
    final server = FakeServer();
    final location = FakeLocation();
    final app = controllerFor(server, location: location);
    await app.load();
    expect(app.stage, Stage.consent);

    await app.enroll('rota2026');
    expect(app.stage, Stage.pickup);
    expect(app.tracker.running, isFalse);

    await app.pickUp();
    expect(app.stage, Stage.route);
    expect(app.tracker.running, isTrue);

    location.controller.add(
      Fix(const GeoPoint(-22.901, -43.218), 8, DateTime.now()),
    );
    await Future<void>.delayed(Duration.zero);
    await app.tracker.flush();
    expect(server.received, hasLength(1));

    await app.setSharing(false);
    expect(app.tracker.running, isFalse);
  });

  test('keeps positions queued while the server is unreachable', () async {
    final server = FakeServer()..status = 'picked_up';
    final location = FakeLocation();
    final app = controllerFor(
      server,
      location: location,
      tokens: MemoryTokens()..token = 'device',
    );
    await app.load();
    server.online = false;
    location.controller.add(
      Fix(const GeoPoint(-22.901, -43.218), 8, DateTime.now()),
    );
    await Future<void>.delayed(Duration.zero);
    await app.tracker.flush();
    expect(await app.queue.size(), 1);
    server.online = true;
    await app.tracker.flush();
    expect(await app.queue.size(), 0);
    await app.tracker.stop();
  });

  test('says so when location is refused', () async {
    final server = FakeServer()..status = 'picked_up';
    final app = controllerFor(
      server,
      location: FakeLocation(permitted: false),
      tokens: MemoryTokens()..token = 'device',
    );
    await app.load();
    expect(app.locationDenied, isTrue);
    expect(app.tracker.running, isFalse);
  });

  test('forgets the credential when the server revokes it', () async {
    final tokens = MemoryTokens()..token = 'revoked';
    final app = controllerFor(FakeServer(), tokens: tokens);
    await app.load();
    expect(app.stage, Stage.consent);
    expect(tokens.token, isNull);
  });
}
