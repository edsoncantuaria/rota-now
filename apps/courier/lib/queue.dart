import 'dart:convert';

/// Where the queue persists itself between app launches.
abstract class QueueStorage {
  Future<String?> read();
  Future<void> write(String value);
}

/// Offline position queue: persists points, flushes in order, never sends one twice.
/// Same contract as the web client (public/js/queue.js).
class PointQueue {
  PointQueue(this._storage, {this.maxPoints = 1000, this.batch = 50});

  final QueueStorage _storage;
  final int maxPoints;
  final int batch;
  Future<void> _lock = Future.value();

  /// Serialises access so a push during a flush is never lost.
  Future<T> _exclusive<T>(Future<T> Function() task) {
    final result = _lock.then((_) => task());
    _lock = result.then<void>((_) {}, onError: (_) {});
    return result;
  }

  Future<List<Map<String, dynamic>>> _read() async {
    final raw = await _storage.read();
    if (raw == null) return [];
    try {
      return (jsonDecode(raw) as List<dynamic>).cast<Map<String, dynamic>>();
    } on FormatException {
      return [];
    }
  }

  Future<int> size() => _exclusive(() async => (await _read()).length);

  /// The oldest points go first when the phone has been offline for very long.
  Future<void> push(Map<String, dynamic> point) => _exclusive(() async {
    final points = await _read()
      ..add(point);
    final extra = points.length - maxPoints;
    await _storage.write(
      jsonEncode(extra > 0 ? points.sublist(extra) : points),
    );
  });

  /// Sends batches until empty or until [send] throws; unconfirmed points stay.
  Future<int> flush(
    Future<void> Function(List<Map<String, dynamic>> points) send,
  ) async {
    var sent = 0;
    while (true) {
      final points = await _exclusive(() async {
        final all = await _read();
        return all.take(batch).toList();
      });
      if (points.isEmpty) return sent;
      try {
        await send(points);
      } on Exception {
        return sent;
      }
      final ids = {for (final p in points) p['id']};
      await _exclusive(() async {
        final rest = await _read()
          ..removeWhere((p) => ids.contains(p['id']));
        await _storage.write(jsonEncode(rest));
      });
      sent += points.length;
    }
  }

  Future<void> clear() => _exclusive(() => _storage.write('[]'));
}
