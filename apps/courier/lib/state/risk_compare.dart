import 'dart:convert';

import 'package:flutter/foundation.dart';

import '../data/api.dart';
import '../data/local_store.dart';
import '../models/models.dart';
import '../models/risk_models.dart';

/// Safe-versus-fast comparison for a list of stops, keeping the last answer for offline use.
class RiskCompareController extends ChangeNotifier {
  RiskCompareController({
    required this.api,
    required this.store,
    int Function()? clock,
  }) : _clock = clock ?? (() => DateTime.now().millisecondsSinceEpoch);

  static const cacheKey = 'risk';

  /// SQLite on Android cannot read rows much larger than this.
  static const _maxCacheLength = 1500000;

  final CourierApi api;
  final LocalStore store;
  final int Function() _clock;

  bool loading = false;
  RiskComparison? result;
  int? computedAt;

  /// True when [result] is the stored answer because the server could not give a new one.
  bool fromCache = false;

  /// True when the stored answer was computed for other stops.
  bool otherStops = false;
  String? error;
  bool offline = false;
  bool unauthorized = false;
  bool _disposed = false;

  /// The first stop is the current position, so it moves and is left out.
  static String signature(List<GeoPoint> stops) => [
    for (final stop in stops.skip(1))
      '${stop.lat.toStringAsFixed(4)},${stop.lng.toStringAsFixed(4)}',
  ].join(';');

  Future<void> load(List<GeoPoint> stops, String vehicle) async {
    if (loading) return;
    loading = true;
    error = null;
    offline = false;
    _notify();
    try {
      final raw = await api.riskRouteRaw({
        'vehicle': const ['bike', 'moto', 'car', 'truck'].contains(vehicle)
            ? vehicle
            : 'moto',
        'stops': [for (final stop in stops) stop.toJson()],
      });
      result = RiskComparison.fromJson(raw);
      computedAt = _clock();
      fromCache = false;
      otherStops = false;
      await _save(raw, signature(stops));
    } on ApiException catch (failure) {
      unauthorized = failure.status == 401;
      offline = failure.offline;
      error = failure.code;
      await _restore(signature(stops));
    } finally {
      loading = false;
      _notify();
    }
  }

  Future<void> _save(Map<String, dynamic> raw, String stops) async {
    String encode(Map<String, dynamic> response) =>
        jsonEncode({'at': computedAt, 'stops': stops, 'response': response});
    var text = encode(raw);
    if (text.length > _maxCacheLength) {
      final zones = raw['zones'] as List<dynamic>? ?? const [];
      text = encode({
        ...raw,
        'zones': [
          for (final zone in zones)
            if (zone is Map &&
                (zone['crossed_by'] as List<dynamic>? ?? const []).isNotEmpty)
              zone,
        ],
      });
    }
    if (text.length <= _maxCacheLength) await store.putCache(cacheKey, text);
  }

  Future<void> _restore(String stops) async {
    final text = await store.getCache(cacheKey);
    if (text == null) return;
    try {
      final data = jsonDecode(text) as Map<String, dynamic>;
      result = RiskComparison.fromJson(
        data['response'] as Map<String, dynamic>,
      );
      computedAt = data['at'] as int?;
      otherStops = data['stops'] != stops;
      fromCache = true;
    } on FormatException {
      await store.deleteCache(cacheKey);
    }
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}
