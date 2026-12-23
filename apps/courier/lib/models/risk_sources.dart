/// Where the data of a comparison came from, and the speed cameras along it.
library;

Map<String, dynamic> _map(Object? value) =>
    value is Map<String, dynamic> ? value : const <String, dynamic>{};

List<dynamic> _list(Object? value) => value is List ? value : const <dynamic>[];

class LiveSource {
  const LiveSource({
    required this.id,
    required this.status,
    required this.noCredentials,
    required this.truncated,
  });

  factory LiveSource.fromJson(Object? json) {
    final map = _map(json);
    return LiveSource(
      id: '${map['id'] ?? ''}',
      status: '${map['status'] ?? 'pending'}',
      noCredentials: map['reason'] == 'missing_credentials',
      truncated: map['truncated'] == true,
    );
  }

  final String id;
  final String status;
  final bool noCredentials;
  final bool truncated;
}

class RiskSources {
  const RiskSources({
    required this.live,
    required this.watchedAreas,
    required this.watchesRoute,
    required this.historyOnlyStops,
    required this.lastSyncAt,
    required this.baseline,
  });

  factory RiskSources.fromJson(Object? json) {
    final map = _map(json);
    final base = map['baseline'];
    return RiskSources(
      live: [for (final item in _list(map['live'])) LiveSource.fromJson(item)],
      watchedAreas: [for (final area in _list(map['liveAreas'])) '$area'],
      watchesRoute: map['watchesRoute'] == true,
      historyOnlyStops: map['historyOnlyStops'] == true,
      lastSyncAt: map['lastSyncAt'] is num
          ? (map['lastSyncAt'] as num).toInt()
          : null,
      baseline: base is Map<String, dynamic>
          ? (
              from: '${base['periodFrom'] ?? ''}',
              to: '${base['periodTo'] ?? ''}',
              limitsYear: '${base['limitsYear'] ?? '—'}',
            )
          : null,
    );
  }

  final List<LiveSource> live;
  final List<String> watchedAreas;
  final bool watchesRoute;

  /// Some stop has public statistics only: no live source reads the place where it is.
  final bool historyOnlyStops;
  final int? lastSyncAt;
  final ({String from, String to, String limitsYear})? baseline;
}

class SpeedCameras {
  const SpeedCameras({
    required this.safe,
    required this.fast,
    required this.collectedAt,
  });

  factory SpeedCameras.fromJson(Object? json) {
    final map = _map(json);
    int on(String route) =>
        _list(map['items'])
            .where((item) => _list(_map(item)['on']).contains(route))
            .length;
    return SpeedCameras(
      safe: on('safe'),
      fast: on('fast'),
      collectedAt: map['collectedAt'] as String?,
    );
  }

  final int safe;
  final int fast;
  final String? collectedAt;
}
