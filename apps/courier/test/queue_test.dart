import 'package:flutter_test/flutter_test.dart';
import 'package:ronda_courier/geo.dart';
import 'package:ronda_courier/location.dart';
import 'package:ronda_courier/models.dart';
import 'package:ronda_courier/queue.dart';

import 'fakes.dart';

void main() {
  test('keeps what was not confirmed and never repeats what was', () async {
    final queue = PointQueue(MemoryQueue());
    for (var i = 0; i < 120; i++) {
      await queue.push({'id': 'p$i'});
    }
    final delivered = <Object?>[];
    var calls = 0;
    Future<void> flaky(List<Map<String, dynamic>> batch) async {
      if (++calls == 2) throw Exception('offline');
      delivered.addAll(batch.map((p) => p['id']));
    }

    expect(await queue.flush(flaky), 50);
    expect(await queue.size(), 70);
    expect(await queue.flush(flaky), 70);
    expect(delivered.toSet(), hasLength(120));
    expect(delivered, hasLength(120));
  });

  test('does not lose a point pushed while a batch is in flight', () async {
    final queue = PointQueue(MemoryQueue());
    await queue.push({'id': 'a'});
    await queue.flush((batch) async {
      if (batch.first['id'] == 'a') await queue.push({'id': 'b'});
    });
    expect(await queue.size(), 0);
  });

  test(
    'drops the oldest points past the cap and survives bad storage',
    () async {
      final storage = MemoryQueue();
      final queue = PointQueue(storage, maxPoints: 3);
      for (final id in ['a', 'b', 'c', 'd']) {
        await queue.push({'id': id});
      }
      expect(storage.value, isNot(contains('"a"')));
      storage.value = 'not json';
      expect(await queue.size(), 0);
    },
  );

  test('stores a fix after 15 m or 30 s', () {
    final now = DateTime(2026, 12, 10, 14);
    final first = Fix(const GeoPoint(-22.9, -43.22), 8, now);
    Fix at(double lat, int seconds) =>
        Fix(GeoPoint(lat, -43.22), 8, now.add(Duration(seconds: seconds)));
    expect(worthKeeping(null, first), isTrue);
    expect(worthKeeping(first, at(-22.90005, 5)), isFalse);
    expect(worthKeeping(first, at(-22.9002, 5)), isTrue);
    expect(worthKeeping(first, at(-22.9, 31)), isTrue);
  });

  test('measures what is left of the route', () {
    const route = [
      GeoPoint(-22.9, -43.22),
      GeoPoint(-22.901, -43.22),
      GeoPoint(-22.901, -43.219),
    ];
    final total = distanceM(route[0], route[1]) + distanceM(route[1], route[2]);
    expect(remainingM(route, route.first), closeTo(total, 1));
    expect(remainingM(route, route.last), closeTo(0, 1));
  });
}
