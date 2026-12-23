import 'package:flutter/foundation.dart';

import '../widgets/app_map.dart' show stateBounds;
import '../data/api.dart';
import '../models/risk_models.dart';

/// The risk districts of the whole state, shared by the maps the driver looks at.
/// Kept in memory; a failure leaves the map as it was.
class RiskLayer {
  RiskLayer(this._api, this._clock);

  /// Levels follow the hour of the day, so an old answer is read again.
  static const _freshMs = 10 * 60 * 1000;

  final CourierApi _api;
  final int Function() _clock;

  /// Lowest first, so alerts are drawn on top.
  List<RiskZone> zones = const [];

  int? _loadedAt;
  int? _revision;
  bool _loading = false;
  int _generation = 0;

  void clear() {
    zones = const [];
    _loadedAt = null;
    _revision = null;
    _loading = false;
    _generation += 1;
  }

  /// True when [zones] changed. [revision] grows when the server announces new risk data.
  Future<bool> load(int revision) async {
    final at = _loadedAt;
    final fresh = at != null && _clock() - at < _freshMs && _revision == revision;
    if (fresh || _loading) return false;
    _loading = true;
    final generation = _generation;
    try {
      final loaded = await _api.riskZones(
        '${stateBounds.west},${stateBounds.south},${stateBounds.east},${stateBounds.north}',
      );
      if (generation != _generation) return false;
      zones = loaded..sort((a, b) => a.score.compareTo(b.score));
      _loadedAt = _clock();
      _revision = revision;
      return true;
    } on ApiException catch (error) {
      debugPrint('risk layer not loaded: ${error.code}');
      return false;
    } finally {
      if (generation == _generation) _loading = false;
    }
  }
}
