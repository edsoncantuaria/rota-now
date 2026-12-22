import 'dart:async';

import 'package:uuid/uuid.dart';

import 'api.dart';
import 'location.dart';
import 'queue.dart';

/// Reads the GPS, queues the fixes and sends them in batches.
class Tracker {
  Tracker(this._api, this._queue, this._source);

  final RodekApi _api;
  final PointQueue _queue;
  final LocationSource _source;
  StreamSubscription<Fix>? _subscription;
  Timer? _timer;
  Fix? _last;

  bool get running => _subscription != null;

  Future<bool> start({
    required String title,
    required String text,
    required void Function(Fix) onFix,
  }) async {
    if (running) return true;
    if (!await _source.allowed()) return false;
    // A second call may have started the stream while permission was pending.
    if (running) return true;
    _subscription = _source.fixes(title: title, text: text).listen((fix) async {
      onFix(fix);
      if (!worthKeeping(_last, fix)) return;
      _last = fix;
      await _queue.push({
        'id': const Uuid().v4(),
        'lat': fix.point.lat,
        'lng': fix.point.lng,
        'accuracy': fix.accuracy.clamp(0, 5000),
        'at': fix.at.millisecondsSinceEpoch,
      });
    });
    _timer = Timer.periodic(const Duration(seconds: 10), (_) => flush());
    return true;
  }

  Future<void> flush() async {
    if (await _queue.size() == 0) return;
    final battery = await _source.battery();
    await _queue.flush((points) => _api.positions(points, battery: battery));
  }

  Future<void> stop() async {
    _timer?.cancel();
    _timer = null;
    // Not awaited: nothing depends on the platform finishing the teardown.
    unawaited(_subscription?.cancel());
    _subscription = null;
    _last = null;
  }
}
