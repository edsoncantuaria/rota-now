/// Detour reasons and the risk comparison returned by the courier API (see docs/risk-api.md).
library;

import 'models.dart';
import 'risk_sources.dart';

export 'risk_sources.dart';

/// Stable ids shared with the server; the order is the order shown to the driver.
enum DetourCategory {
  traffic(['congestion', 'accident', 'roadwork_closure', 'flooding']),
  danger(['barricade', 'shooting_police', 'robbery_risk', 'isolated_unlit']),
  restricted([
    'height_weight_limit',
    'narrow_dead_end',
    'gate_hours',
    'private_area',
  ]),
  other(['free_note']);

  const DetourCategory(this.reasons);

  final List<String> reasons;
}

enum RiskBand {
  free,
  attention,
  high,
  critical;

  static RiskBand parse(Object? value) => RiskBand.values.firstWhere(
    (band) => band.name == value,
    orElse: () => RiskBand.free,
  );

  /// Same limits as the server: up to 0.30 free, 0.60 attention, 0.85 high, above critical.
  static RiskBand of(double score) => score > 0.85
      ? RiskBand.critical
      : score > 0.60
      ? RiskBand.high
      : score > 0.30
      ? RiskBand.attention
      : RiskBand.free;
}

Map<String, dynamic> _map(Object? value) =>
    value is Map<String, dynamic> ? value : const <String, dynamic>{};

List<dynamic> _list(Object? value) => value is List ? value : const <dynamic>[];

num _num(Object? value) => value is num ? value : 0;

/// GeoJSON positions are `[lng, lat]`.
List<GeoPoint> _ring(Object? value) => [
  for (final pair in _list(value))
    if (pair is List && pair.length >= 2)
      GeoPoint(_num(pair[1]).toDouble(), _num(pair[0]).toDouble()),
];

class RiskPolygon {
  const RiskPolygon(this.outer, this.holes);

  final List<GeoPoint> outer;
  final List<List<GeoPoint>> holes;
}

class RiskZone {
  const RiskZone({
    required this.id,
    required this.name,
    required this.score,
    required this.band,
    required this.demo,
    required this.polygons,
    required this.crossedBy,
  });

  factory RiskZone.fromJson(Object? json) {
    final map = _map(json);
    final polygons = <RiskPolygon>[];
    for (final polygon in _list(_map(map['geometry'])['coordinates'])) {
      final rings = _list(polygon);
      if (rings.isEmpty) continue;
      final outer = _ring(rings.first);
      if (outer.length < 3) continue;
      polygons.add(
        RiskPolygon(outer, [for (final hole in rings.skip(1)) _ring(hole)]),
      );
    }
    return RiskZone(
      id: '${map['id'] ?? ''}',
      name: '${map['name'] ?? ''}',
      score: _num(map['score']).toDouble(),
      band: RiskBand.parse(map['band']),
      demo: map['demo'] == true,
      polygons: polygons,
      crossedBy: {for (final item in _list(map['crossed_by'])) '$item'},
    );
  }

  final String id;
  final String name;
  final double score;
  final RiskBand band;
  final bool demo;
  final List<RiskPolygon> polygons;
  final Set<String> crossedBy;
}

class RiskOption {
  const RiskOption({
    required this.path,
    required this.distanceM,
    required this.durationS,
    required this.maxScore,
    required this.exposureM,
  });

  factory RiskOption.fromJson(Object? json) {
    final map = _map(json);
    return RiskOption(
      path: _ring(_map(map['geometry'])['coordinates']),
      distanceM: _num(map['distance_m']).round(),
      durationS: _num(map['duration_traffic_s'] ?? map['duration_s']).round(),
      maxScore: _num(map['risk_score_max']).toDouble(),
      exposureM: _num(map['risk_exposure_m']).round(),
    );
  }

  final List<GeoPoint> path;
  final int distanceM;

  /// Traffic-adjusted estimate.
  final int durationS;
  final double maxScore;
  final int exposureM;
}

enum RiskCoverage {
  full,
  partial,
  none;

  static RiskCoverage parse(Object? value) => RiskCoverage.values.firstWhere(
    (coverage) => coverage.name == value,
    orElse: () => RiskCoverage.partial,
  );
}

/// Only [safe] may be called a safe route on screen.
enum RouteLabel {
  safe('safe', 'risk.safe'),
  lowestEstimated('lowest_estimated', 'risk.lowest'),
  noData('no_data', 'risk.noData');

  const RouteLabel(this.id, this.textKey);

  final String id;
  final String textKey;

  /// An answer that does not say is never taken as safe.
  static RouteLabel parse(Object? value) => RouteLabel.values.firstWhere(
    (label) => label.id == value,
    orElse: () => RouteLabel.lowestEstimated,
  );
}

class RiskComparison {
  const RiskComparison({
    required this.safe,
    required this.fast,
    required this.zones,
    required this.degraded,
    required this.trafficSource,
    required this.trafficFactor,
    required this.engine,
    required this.destinationCritical,
    required this.pickupSuggestion,
    required this.warnings,
    required this.coverage,
    required this.label,
    required this.sources,
    required this.cameras,
  });

  factory RiskComparison.fromJson(Map<String, dynamic> map) {
    final suggestion = map['safe_pickup_suggestion'];
    return RiskComparison(
      safe: RiskOption.fromJson(map['safe']),
      fast: RiskOption.fromJson(map['fast']),
      zones: [for (final zone in _list(map['zones'])) RiskZone.fromJson(zone)],
      degraded: map['degraded'] == true,
      trafficSource: '${_map(map['traffic'])['source'] ?? ''}',
      trafficFactor: _num(_map(map['traffic'])['factor']).toDouble(),
      engine: '${map['engine'] ?? ''}',
      destinationCritical: map['destino_em_zona_critica'] == true,
      pickupSuggestion: suggestion is Map<String, dynamic>
          ? GeoPoint(
              _num(suggestion['lat']).toDouble(),
              _num(suggestion['lng']).toDouble(),
            )
          : null,
      warnings: [for (final item in _list(map['warnings'])) '$item'],
      coverage: RiskCoverage.parse(map['coverage']),
      label: RouteLabel.parse(map['label']),
      sources: RiskSources.fromJson(map['sources']),
      cameras: SpeedCameras.fromJson(map['speed_cameras']),
    );
  }

  final RiskOption safe;
  final RiskOption fast;
  final List<RiskZone> zones;
  final bool degraded;
  final String trafficSource;
  final double trafficFactor;
  final String engine;
  final bool destinationCritical;
  final GeoPoint? pickupSuggestion;
  final List<String> warnings;
  final RiskCoverage coverage;
  final RouteLabel label;
  final RiskSources sources;
  final SpeedCameras cameras;

  bool get demo =>
      warnings.contains('demo_data') || zones.any((zone) => zone.demo);
}
