import 'package:flutter_test/flutter_test.dart';
import 'package:rotanow_courier/data/location.dart';

import 'fakes.dart';

Future<Harness> boot() async {
  final h = Harness(token: 'device-token');
  await h.init();
  await h.controller.boot();
  return h;
}

Future<void> settle() => Future<void>.delayed(const Duration(milliseconds: 20));

Map<dynamic, dynamic> lastPoint(Harness h) =>
    (h.backend.positionBatches.last['points'] as List).single as Map;

void main() {
  test('a receiver without speed means unknown, never zero', () {
    expect(knownSpeed(0, 0), isNull);
    expect(knownSpeed(-1, 1), isNull);
    expect(knownSpeed(0, 0.5), 0);
    expect(knownSpeed(12.5, 0), 12.5);
    expect(knownSpeed(900, 1), 150);
    expect(knownHeading(90, 0.4), isNull);
    expect(knownHeading(-1, 8), isNull);
    expect(knownHeading(90, 8), 90);
  });

  test('positions carry speed and heading only when the receiver knows them', () async {
    final h = await boot();
    addTearDown(h.dispose);
    h.location.emit(-22.9, -43.2, at: 1700000200000, speedMps: 9.4, heading: 182);
    await settle();
    expect(lastPoint(h)['speedMps'], 9.4);
    expect(lastPoint(h)['heading'], 182);
    h.location.emit(-22.91, -43.2, at: 1700000400000);
    await settle();
    expect(lastPoint(h).containsKey('speedMps'), isFalse);
    expect(lastPoint(h).containsKey('heading'), isFalse);
  });

  test('stopping is sent at once, before the next distance or time mark', () async {
    final h = await boot();
    addTearDown(h.dispose);
    h.location.emit(-22.9, -43.2, at: 1700000200000, speedMps: 8);
    await settle();
    final sent = h.backend.positionBatches.length;
    h.location.emit(-22.9, -43.2, at: 1700000205000, speedMps: 8);
    await settle();
    expect(h.backend.positionBatches.length, sent);
    h.location.emit(-22.9, -43.2, at: 1700000210000, speedMps: 0);
    await settle();
    expect(h.backend.positionBatches.length, sent + 1);
    expect(lastPoint(h)['speedMps'], 0);
  });
}
