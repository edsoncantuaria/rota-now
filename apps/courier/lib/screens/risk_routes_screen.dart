import 'dart:async';

import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../core/geo.dart';
import '../core/i18n.dart';
import '../data/api.dart';
import '../core/theme.dart';
import '../models/models.dart';
import '../models/risk_models.dart';
import '../state/courier_controller.dart';
import '../state/risk_compare.dart';
import '../widgets/app_map.dart';
import '../widgets/common.dart';
import '../widgets/route_status.dart';
import '../widgets/risk_notices.dart';
import '../widgets/truck_loader.dart';

const _maxStops = 25;
const _notices = {
  'zones_over_engine_limit',
  'safe_route_crosses_critical',
  'safe_route_crosses_high',
  'no_safer_alternative',
  'stop_access_through_risk',
};

/// Lower-risk route and fastest route side by side on the map, with the risk areas of both.
class RiskRoutesScreen extends StatefulWidget {
  const RiskRoutesScreen({super.key});

  @override
  State<RiskRoutesScreen> createState() => _RiskRoutesScreenState();
}

class _RiskRoutesScreenState extends State<RiskRoutesScreen> {
  RiskCompareController? _compare;
  List<GeoPoint> _stops = const [];
  GeoPoint? _origin;
  bool _fast = false;
  int _revision = 0;

  /// The districts of the whole state, drawn under the zones of the comparison.
  List<RiskZone> _layer = const [];

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_compare != null) return;
    final controller = AppScope.of(context).controller;
    _compare = RiskCompareController(api: controller.api, store: controller.store);
    WidgetsBinding.instance.addPostFrameCallback((_) => _load());
  }

  @override
  void dispose() {
    _compare?.dispose();
    super.dispose();
  }

  /// The box of the state of Rio de Janeiro, as `minLng,minLat,maxLng,maxLat`.
  static final _stateBox = [
    stateBounds.west,
    stateBounds.south,
    stateBounds.east,
    stateBounds.north,
  ].join(',');

  /// The layer is extra information: without it the comparison still stands.
  Future<void> _loadLayer(CourierController controller) async {
    try {
      final zones = await controller.api.riskZones(_stateBox);
      if (mounted) setState(() => _layer = zones);
    } on ApiException catch (error) {
      debugPrint('risk layer not loaded: ${error.code}');
    }
  }

  /// Lowest first, so alerts are drawn on top; the comparison has the finer outline.
  List<RiskZone> _zones(RiskComparison? result) {
    final compared = result?.zones ?? const <RiskZone>[];
    final ids = {for (final zone in compared) zone.id};
    return [
      for (final zone in _layer)
        if (!ids.contains(zone.id)) zone,
      ...compared,
    ]..sort((a, b) => a.score.compareTo(b.score));
  }

  Future<void> _load() async {
    if (!mounted) return;
    final controller = AppScope.of(context).controller;
    unawaited(_loadLayer(controller));
    final revision = controller.riskRevision;
    final fix = await controller.currentFix();
    if (!mounted) return;
    final pending = [
      for (final stop in controller.activeRoute?.stops ?? const <RouteStop>[])
        if (!stop.completed) stop.point,
    ];
    final stops = [?fix?.point, ...pending].take(_maxStops).toList();
    setState(() {
      _stops = stops;
      _origin = fix?.point;
      _revision = revision;
    });
    if (stops.length < 2) return;
    final compare = _compare!;
    await compare.load(stops, controller.home?.courier.vehicle ?? 'moto');
    // An expired session is handled by the controller, which returns to pairing.
    if (compare.unauthorized) await controller.refresh();
  }

  @override
  Widget build(BuildContext context) {
    final scope = AppScope.of(context);
    final controller = scope.controller;
    final t = AppStrings.of(context);
    final compare = _compare!;
    return Scaffold(
      appBar: AppBar(title: Text(t('risk.title'), maxLines: 2)),
      body: ListenableBuilder(
        listenable: Listenable.merge([compare, controller]),
        builder: (context, _) {
          final result = compare.result;
          return Column(
            children: [
              Expanded(flex: 9, child: _map(scope.enableMapTiles, controller, result)),
              Expanded(
                flex: 11,
                child: SafeArea(
                  top: false,
                  child: ListView(
                    padding: const EdgeInsets.fromLTRB(14, 10, 14, 16),
                    children: _panel(context, controller, compare),
                  ),
                ),
              ),
            ],
          );
        },
      ),
    );
  }

  Widget _map(bool tiles, CourierController controller, RiskComparison? result) {
    final chosen = result == null ? null : (_fast ? result.fast : result.safe);
    final other = result == null ? null : (_fast ? result.safe : result.fast);
    final suggestion = result?.pickupSuggestion;
    final first = _origin == null ? 0 : 1;
    return CourierMap(
      enableTiles: tiles,
      courierPosition: controller.position ?? _origin,
      zones: _zones(result),
      polyline: chosen?.path ?? const [],
      alternative: other?.path ?? const [],
      stops: [
        for (var i = first; i < _stops.length; i += 1)
          MapStopMarker(
            key: 'risk-$i',
            point: _stops[i],
            badge: '${i - first + 1}',
            kind: MapStopKind.single,
          ),
        if (suggestion != null)
          MapStopMarker(key: 'suggestion', point: suggestion, badge: 'S', kind: MapStopKind.start),
      ],
      fitKey: '${_stops.length}:${result?.safe.distanceM}:${result?.fast.distanceM}',
    );
  }

  List<Widget> _panel(
    BuildContext context,
    CourierController controller,
    RiskCompareController compare,
  ) {
    final t = AppStrings.of(context);
    final palette = context.palette;
    final result = compare.result;
    const gap = SizedBox(height: 8);
    if (compare.loading) {
      return [TruckLoading(message: t('risk.loading'))];
    }
    if (_stops.length < 2) {
      return [
        NoticeCard(
          key: const Key('riskNeedStops'),
          tone: NoticeTone.warning,
          message: t('risk.needStops'),
          actionLabel: t('common.retry'),
          onAction: _load,
        ),
      ];
    }
    if (result == null) {
      return [
        NoticeCard(
          key: const Key('riskFailed'),
          tone: NoticeTone.danger,
          title: t('risk.failedTitle'),
          message: t.errorText(compare.offline ? 'network' : compare.error),
          actionLabel: t('common.retry'),
          onAction: _load,
        ),
      ];
    }
    final delta = result.safe.durationS - result.fast.durationS;
    final deltaM = result.safe.distanceM - result.fast.distanceM;
    String signed(num value) => value > 0 ? '+$value' : '$value';
    // Coverage and cameras are in the alert and footnotes, how the route was
    // computed is in RouteStatus; these change the decision.
    final warnings = [
      for (final warning in result.warnings)
        if (_notices.contains(warning)) 'risk.warning.$warning',
    ];
    return [
      if (compare.fromCache) ...[
        NoticeCard(
          key: const Key('riskCached'),
          tone: NoticeTone.warning,
          icon: Icons.history,
          title: t('risk.cachedTitle', {'time': formatDateTime(compare.computedAt ?? 0)}),
          message: [
            t(compare.offline ? 'risk.cachedOffline' : 'risk.cachedError'),
            if (compare.otherStops) t('risk.cachedOtherStops'),
          ].join(' '),
        ),
        gap,
      ],
      if (controller.riskRevision != _revision) ...[
        NoticeCard(message: t('risk.changed'), actionLabel: t('risk.refresh'), onAction: _load),
        gap,
      ],
      if (result.destinationCritical) ...[
        NoticeCard(
          key: const Key('riskCritical'),
          tone: NoticeTone.danger,
          icon: Icons.gpp_maybe_outlined,
          title: t('risk.criticalTitle'),
          message: [
            t('risk.criticalBody'),
            if (result.pickupSuggestion != null) t('risk.pickupSuggestion'),
          ].join(' '),
        ),
        gap,
      ],
      if (result.label != RouteLabel.safe) ...[RouteAlert(result), gap],
      Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(child: _option(context, result.safe, fast: false, title: result.label.textKey)),
          const SizedBox(width: 8),
          Expanded(child: _option(context, result.fast, fast: true, title: 'risk.fast')),
        ],
      ),
      const SizedBox(height: 6),
      Text(
        delta == 0 && deltaM == 0
            ? t('risk.same')
            : t('risk.delta', {
                'minutes': signed((delta / 60).round()),
                'km': '${deltaM < 0 ? '-' : '+'}${formatDistance(deltaM.abs())}',
              }),
        style: AppText.bodyStyle(context, size: 13, weight: FontWeight.w600),
      ),
      gap,
      if (result.demo) ...[NoticeCard(tone: NoticeTone.warning, message: t('risk.demo')), gap],
      for (final key in warnings) ...[NoticeCard(tone: NoticeTone.info, message: t(key)), gap],
      if (_layer.any((zone) => zone.band == RiskBand.free)) ...[
        Text(
          t('risk.layerQuiet'),
          key: const Key('riskLayerQuiet'),
          style: AppText.bodyStyle(context, size: 11.5, color: palette.soft),
        ),
        gap,
      ],
      RouteStatus(result),
      gap,
      RiskFootnotes(result),
      const SizedBox(height: 10),
      OutlinedButton.icon(
        key: const Key('riskRecompute'),
        onPressed: _load,
        icon: const Icon(Icons.refresh, size: 18),
        label: Text(t('risk.recompute')),
      ),
      if (_origin == null) ...[
        gap,
        Text(
          t('risk.fromFirstStop'),
          style: AppText.bodyStyle(context, size: 11.5, color: palette.soft),
        ),
      ],
    ];
  }

  Widget _option(
    BuildContext context,
    RiskOption option, {
    required bool fast,
    required String title,
  }) {
    final t = AppStrings.of(context);
    final palette = context.palette;
    final selected = _fast == fast;
    final band = RiskBand.of(option.maxScore);
    return Semantics(
      selected: selected,
      button: true,
      child: InkWell(
        key: Key(fast ? 'riskFast' : 'riskSafe'),
        onTap: () => setState(() => _fast = fast),
        borderRadius: BorderRadius.circular(AppText.radiusPanel),
        child: Container(
          padding: const EdgeInsets.all(10),
          decoration: BoxDecoration(
            color: selected ? palette.wash : palette.sheet,
            borderRadius: BorderRadius.circular(AppText.radiusPanel),
            border: Border.all(
              color: selected ? palette.route : palette.line,
              width: selected ? 2 : 1,
            ),
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Eyebrow(t(title)),
              const SizedBox(height: 4),
              Text(
                formatDuration(option.durationS),
                style: AppText.monoStyle(context, size: 20, weight: FontWeight.w700),
              ),
              Text(formatDistance(option.distanceM), style: AppText.monoStyle(context, size: 13)),
              const SizedBox(height: 6),
              Row(
                children: [
                  Container(width: 10, height: 10, color: riskColor(band)),
                  const SizedBox(width: 6),
                  Expanded(
                    child: Text(
                      t('risk.maxRisk', {
                        'score': option.maxScore.toStringAsFixed(2),
                        'band': t('risk.band.${band.name}'),
                      }),
                      style: AppText.bodyStyle(context, size: 11.5),
                    ),
                  ),
                ],
              ),
              Text(
                t('risk.exposure', {'distance': formatDistance(option.exposureM)}),
                style: AppText.bodyStyle(context, size: 11.5, color: palette.soft),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
