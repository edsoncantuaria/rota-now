import 'dart:convert';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:flutter_map_vector_tiles/flutter_map_vector_tiles.dart' as vt;
import 'package:latlong2/latlong.dart';

import '../core/geo.dart';
import '../core/theme.dart';
import '../models/models.dart';
import '../models/risk_models.dart';
import 'map_style.dart';

/// Raster tiles from OpenStreetMap, used only when the vector map of [MapStyles]
/// cannot be drawn. The dark theme filters the same tiles.
abstract final class AppTiles {
  static const url = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
  static const userAgentPackageName = 'br.com.edsondev.rotanow_courier';
  static const attribution = '© OpenStreetMap contributors';

  static NetworkTileProvider? _provider;

  /// Configures flutter_map's built-in disk cache (about 160 MB, 30-day freshness).
  static void initCache() {
    BuiltInMapCachingProvider.getOrCreateInstance(
      maxCacheSize: 160 * 1024 * 1024,
      overrideFreshAge: const Duration(days: 30),
    );
  }

  static TileProvider provider() => _provider ??= NetworkTileProvider(
    silenceExceptions: true,
    attemptDecodeOfHttpErrorResponses: false,
  );
}

enum MapStopKind { pickup, dropoff, single, start, end }

class MapStopMarker {
  const MapStopMarker({
    required this.key,
    required this.point,
    required this.badge,
    required this.kind,
    this.label = '',
    this.completed = false,
    this.feasible = true,
    this.reason = '',
    this.selected = false,
  });

  final String key;
  final GeoPoint point;
  final String badge;
  final MapStopKind kind;
  final String label;
  final bool completed;
  final bool feasible;
  final String reason;
  final bool selected;
}

LatLng _latLng(GeoPoint point) => LatLng(point.lat, point.lng);

/// The whole state of Rio de Janeiro: what a map with nothing to frame shows.
final LatLngBounds stateBounds = LatLngBounds(
  const LatLng(-23.38, -44.89),
  const LatLng(-20.76, -40.95),
);

final CameraFit _stateFit = CameraFit.bounds(
  bounds: stateBounds,
  padding: const EdgeInsets.all(12),
);

/// Outline of the state (IBGE mesh), shipped with the app and read once.
List<List<LatLng>>? _stateOutline;

Future<void> _loadStateOutline() async {
  final raw = await rootBundle.loadString('assets/geo/rj-state.json', cache: false);
  final feature = jsonDecode(raw) as Map<String, dynamic>;
  final geometry = feature['geometry'] as Map<String, dynamic>;
  _stateOutline = [
    for (final polygon in geometry['coordinates'] as List<dynamic>)
      [
        for (final point in (polygon as List<dynamic>).first as List<dynamic>)
          LatLng(((point as List<dynamic>)[1] as num).toDouble(), (point[0] as num).toDouble()),
      ],
  ];
}

/// Map colors of the risk bands, the same as in the web Command Center.
Color riskColor(RiskBand band) => switch (band) {
  RiskBand.free => const Color(0xFF4F9D7F),
  RiskBand.attention => const Color(0xFFCA8A04),
  RiskBand.high => const Color(0xFFEA580C),
  RiskBand.critical => const Color(0xFFB91C1C),
};

/// Real street map (flutter_map) with numbered stops, route polyline, geofence and courier position.
class CourierMap extends StatefulWidget {
  const CourierMap({
    super.key,
    this.stops = const [],
    this.polyline = const [],
    this.alternative = const [],
    this.zones = const [],
    this.courierPosition,
    this.geofenceCenters = const [],
    this.geofenceRadiusM = 80,
    this.initialCenter,
    this.initialZoom = 14,
    this.fitKey,
    this.onTap,
    this.enableTiles = true,
    this.tileProvider,
    this.styleLoader = MapStyles.load,
    this.showAttribution = true,
    this.attributionAlignment = Alignment.bottomRight,
    this.followCourier = false,
    this.fitPadding = const EdgeInsets.fromLTRB(44, 72, 44, 120),
  });

  final List<MapStopMarker> stops;
  final List<GeoPoint> polyline;

  /// A second path drawn dashed under [polyline].
  final List<GeoPoint> alternative;
  final List<RiskZone> zones;
  final GeoPoint? courierPosition;
  final List<GeoPoint> geofenceCenters;
  final double geofenceRadiusM;
  final GeoPoint? initialCenter;
  final double initialZoom;
  final Object? fitKey;
  final ValueChanged<GeoPoint>? onTap;
  final bool enableTiles;
  /// Raster tiles of the fallback map.
  final TileProvider? tileProvider;
  final MapStyleLoader styleLoader;
  final bool showAttribution;
  final Alignment attributionAlignment;
  final bool followCourier;

  /// Area covered by panels, kept free when the camera fits the route.
  final EdgeInsets fitPadding;

  @override
  State<CourierMap> createState() => _CourierMapState();
}

class _CourierMapState extends State<CourierMap> with TickerProviderStateMixin {
  final MapController _map = MapController();
  late final AnimationController _motion;
  late final AnimationController _camera;
  MapCamera? _cameraFrom;
  MapCamera? _cameraTo;
  GeoPoint? _from;
  GeoPoint? _to;
  vt.Style? _style;
  bool _styleFailed = false;
  bool? _styleDark;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final dark = context.isDark;
    if (!widget.enableTiles || _styleDark == dark) return;
    _styleDark = dark;
    _loadStyle(dark);
  }

  Future<void> _loadStyle(bool dark) async {
    try {
      final style = await widget.styleLoader(dark: dark);
      if (!mounted || _styleDark != dark) return;
      setState(() {
        _style = style;
        _styleFailed = false;
      });
    } catch (error) {
      debugPrint('vector map unavailable, showing raster tiles: $error');
      if (!mounted || _styleDark != dark) return;
      setState(() {
        _style = null;
        _styleFailed = true;
      });
    }
  }

  Widget _rasterLayer(bool dark) => TileLayer(
    urlTemplate: AppTiles.url,
    tileBuilder: dark ? darkModeTileBuilder : null,
    userAgentPackageName: AppTiles.userAgentPackageName,
    tileProvider: widget.tileProvider ?? AppTiles.provider(),
    maxZoom: 19,
    keepBuffer: 2,
  );

  /// The vector map; raster tiles stand in when the style cannot be read, and go
  /// underneath (so cached vector tiles stay) while its tiles keep failing.
  List<Widget> _baseLayers(bool dark) {
    if (_styleFailed) return [_rasterLayer(dark)];
    final style = _style;
    // Only the plain background while the style is on its way.
    if (style == null) return const [];
    return [
      ValueListenableBuilder(
        valueListenable: MapStyles.tilesFailing,
        builder: (context, failing, _) =>
            failing ? _rasterLayer(dark) : const SizedBox.shrink(),
      ),
      vt.VectorTileLayer(
        key: ValueKey(dark),
        theme: style.theme,
        tileProviders: style.providers,
        rasterSources: style.rasterSources,
        sprites: style.sprites,
        glyphs: style.glyphs,
        diskCacheMaximumSizeInBytes: 160 * 1024 * 1024,
        diskCacheTtl: const Duration(days: 30),
      ),
    ];
  }

  @override
  void initState() {
    super.initState();
    // Only the driver marker listens to it: a glide must not rebuild the whole map.
    _motion = AnimationController(vsync: this, duration: const Duration(milliseconds: 900));
    _camera = AnimationController(vsync: this, duration: const Duration(milliseconds: 300))
      ..addListener(_moveCamera);
    _from = widget.courierPosition;
    _to = widget.courierPosition;
    WidgetsBinding.instance.addPostFrameCallback((_) => _fitToContent(force: true));
    if (_stateOutline == null) {
      _loadStateOutline().then((_) {
        if (mounted) setState(() {});
      });
    }
  }

  @override
  void didUpdateWidget(covariant CourierMap oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.courierPosition != widget.courierPosition) {
      final next = widget.courierPosition;
      if (next == null) {
        _from = null;
        _to = null;
        _motion.stop();
      } else {
        final reduced = AppMotion.reduced(context);
        if (reduced || _to == null) {
          _motion.stop();
          _from = next;
          _to = next;
        } else {
          _from = _currentPosition();
          _to = next;
          _motion.forward(from: 0);
        }
        if (widget.followCourier) {
          WidgetsBinding.instance.addPostFrameCallback((_) {
            if (mounted) _map.move(_latLng(next), _map.camera.zoom);
          });
        }
      }
    }
    if (oldWidget.fitKey != widget.fitKey && widget.fitKey != null) {
      WidgetsBinding.instance.addPostFrameCallback(
        (_) => _fitToContent(force: true, animate: true),
      );
    }
  }

  void _moveCamera() {
    final from = _cameraFrom;
    final to = _cameraTo;
    if (from == null || to == null) return;
    final t = Curves.easeInOutCubic.transform(_camera.value);
    double mix(double a, double b) => a + (b - a) * t;
    _map.move(
      LatLng(
        mix(from.center.latitude, to.center.latitude),
        mix(from.center.longitude, to.center.longitude),
      ),
      mix(from.zoom, to.zoom),
    );
  }

  GeoPoint? _currentPosition() {
    final from = _from;
    final to = _to;
    if (from == null || to == null) return null;
    final t = Curves.easeOutCubic.transform(_motion.value);
    return interpolatePoint(from, to, t);
  }

  void _fitToContent({bool force = false, bool animate = false}) {
    if (!mounted) return;
    final points = <LatLng>[
      for (final stop in widget.stops) _latLng(stop.point),
      for (final point in widget.polyline) _latLng(point),
      for (final point in widget.alternative) _latLng(point),
      if (widget.courierPosition != null) _latLng(widget.courierPosition!),
    ];
    if (points.isEmpty) {
      final center = widget.initialCenter;
      if (center != null) {
        _map.move(_latLng(center), widget.initialZoom);
      } else {
        _map.fitCamera(_stateFit);
      }
      return;
    }
    if (points.length == 1) {
      _map.move(points.first, widget.initialZoom + 1);
      return;
    }
    final fit = CameraFit.coordinates(
      coordinates: points,
      padding: widget.fitPadding,
      maxZoom: 16.5,
    );
    _camera.stop();
    if (!animate || AppMotion.reduced(context)) {
      _map.fitCamera(fit);
      return;
    }
    _cameraFrom = _map.camera;
    _cameraTo = fit.fit(_map.camera);
    _camera.forward(from: 0);
  }

  @override
  void dispose() {
    _motion.dispose();
    _camera.dispose();
    _map.dispose();
    super.dispose();
  }

  Marker _stopMarker(MapStopMarker stop, BuildContext context) {
    final palette = context.palette;
    Color background;
    Color foreground;
    BorderRadius radius;
    switch (stop.kind) {
      case MapStopKind.pickup:
        background = stop.feasible ? palette.route : palette.danger;
        foreground = palette.routeInk;
        radius = BorderRadius.circular(4);
      case MapStopKind.dropoff:
        background = stop.feasible ? palette.route : palette.danger;
        foreground = palette.routeInk;
        radius = BorderRadius.circular(999);
      case MapStopKind.single:
        background = stop.feasible ? palette.select : palette.danger;
        foreground = Colors.white;
        radius = BorderRadius.circular(999);
      case MapStopKind.start:
      case MapStopKind.end:
        background = palette.ink;
        foreground = palette.paper;
        radius = BorderRadius.circular(999);
    }
    if (stop.completed) {
      background = palette.sheet;
      foreground = palette.ink;
    }
    return Marker(
      key: ValueKey('map-stop-${stop.key}'),
      point: _latLng(stop.point),
      width: 38,
      height: 38,
      child: Semantics(
        label: stop.label.isEmpty ? stop.badge : '${stop.badge} ${stop.label}',
        button: stop.selected,
        child: Container(
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: background,
            borderRadius: radius,
            border: Border.all(
              color: stop.selected ? palette.select : palette.sheet,
              width: stop.selected ? 3 : 2,
            ),
          ),
          child: stop.completed
              ? Icon(Icons.check, size: 16, color: foreground)
              : Text(
                  stop.badge,
                  style: AppText.monoStyle(
                    context,
                    size: 11,
                    weight: FontWeight.w700,
                    color: foreground,
                  ),
                ),
        ),
      ),
    );
  }

  Widget _courierLayer(AppPalette palette) {
    final position = _currentPosition();
    return MarkerLayer(
      markers: [
        if (position != null)
          Marker(
            key: const ValueKey('map-courier'),
            point: _latLng(position),
            width: 44,
            height: 44,
            child: Semantics(
              label: 'Driver position',
              child: DecoratedBox(
                decoration: BoxDecoration(
                  color: palette.sheet,
                  shape: BoxShape.circle,
                  border: Border.all(color: palette.route, width: 3),
                ),
                child: Icon(Icons.navigation, size: 19, color: palette.route),
              ),
            ),
          ),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final dark = context.isDark;
    final center =
        widget.initialCenter ?? widget.courierPosition ?? widget.stops.firstOrNull?.point;
    return RepaintBoundary(
      child: Stack(
        fit: StackFit.expand,
        children: [
          FlutterMap(
            mapController: _map,
            options: MapOptions(
              initialCenter: center == null ? stateBounds.center : _latLng(center),
              initialZoom: widget.initialZoom,
              initialCameraFit: center == null ? _stateFit : null,
              minZoom: 3,
              maxZoom: 19,
              backgroundColor: palette.mapBackground,
              interactionOptions: const InteractionOptions(
                flags: InteractiveFlag.all & ~InteractiveFlag.rotate,
              ),
              // A hand on the map wins over a camera still on its way.
              onPositionChanged: (camera, hasGesture) {
                if (hasGesture) _camera.stop();
              },
              onTap: widget.onTap == null
                  ? null
                  : (tapPosition, latLng) =>
                        widget.onTap!(GeoPoint(latLng.latitude, latLng.longitude)),
            ),
            children: [
              if (widget.enableTiles) ..._baseLayers(dark),
              if (_stateOutline case final outline?)
                PolylineLayer(
                  polylines: [
                    for (final ring in outline)
                      Polyline(
                        points: ring,
                        strokeWidth: 1.2,
                        color: palette.soft.withValues(alpha: 0.6),
                      ),
                  ],
                ),
              if (widget.zones.isNotEmpty)
                PolygonLayer(
                  polygons: [
                    for (final zone in widget.zones)
                      for (final polygon in zone.polygons)
                        Polygon(
                          points: [for (final point in polygon.outer) _latLng(point)],
                          holePointsList: [
                            for (final hole in polygon.holes) [for (final p in hole) _latLng(p)],
                          ],
                          // No alert is drawn faintly: it says there is data here.
                          color: riskColor(zone.band).withValues(
                            alpha: zone.band == RiskBand.free
                                ? (dark ? 0.10 : 0.07)
                                : (dark ? 0.30 : 0.22),
                          ),
                          borderColor: riskColor(
                            zone.band,
                          ).withValues(alpha: zone.band == RiskBand.free ? 0.6 : 1),
                          borderStrokeWidth: zone.band == RiskBand.free ? 0.8 : 1.2,
                        ),
                  ],
                ),
              if (widget.geofenceCenters.isNotEmpty)
                CircleLayer(
                  circles: [
                    for (final point in widget.geofenceCenters)
                      CircleMarker(
                        point: _latLng(point),
                        radius: widget.geofenceRadiusM,
                        useRadiusInMeter: true,
                        color: palette.route.withValues(alpha: dark ? 0.16 : 0.10),
                        borderColor: palette.route.withValues(alpha: 0.75),
                        borderStrokeWidth: 1.5,
                      ),
                  ],
                ),
              if (widget.alternative.length >= 2)
                PolylineLayer(
                  polylines: [
                    Polyline(
                      points: [for (final point in widget.alternative) _latLng(point)],
                      strokeWidth: 4,
                      color: palette.select,
                      pattern: StrokePattern.dashed(segments: const [10, 7]),
                    ),
                  ],
                ),
              if (widget.polyline.length >= 2)
                PolylineLayer(
                  polylines: [
                    Polyline(
                      points: [for (final point in widget.polyline) _latLng(point)],
                      strokeWidth: 4.5,
                      color: palette.route,
                      borderColor: palette.sheet,
                      borderStrokeWidth: 2,
                      strokeCap: StrokeCap.round,
                      strokeJoin: StrokeJoin.round,
                    ),
                  ],
                ),
              if (widget.stops.isNotEmpty)
                MarkerLayer(markers: [for (final stop in widget.stops) _stopMarker(stop, context)]),
              if (_to != null)
                RepaintBoundary(
                  child: AnimatedBuilder(
                    animation: _motion,
                    builder: (context, _) => _courierLayer(palette),
                  ),
                ),
            ],
          ),
          if (widget.showAttribution)
            Positioned(
              left: widget.attributionAlignment.x < 0 ? 6 : null,
              right: widget.attributionAlignment.x > 0 ? 6 : null,
              top: widget.attributionAlignment.y < 0 ? 6 : null,
              bottom: widget.attributionAlignment.y > 0 ? 6 : null,
              child: DecoratedBox(
                decoration: BoxDecoration(
                  color: palette.sheet.withValues(alpha: 0.9),
                  borderRadius: BorderRadius.circular(AppText.radius),
                  border: Border.all(color: palette.line, width: AppText.hairline),
                ),
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
                  child: Text(
                    widget.enableTiles && !_styleFailed
                        ? MapStyles.attribution
                        : AppTiles.attribution,
                    key: const Key('mapAttribution'),
                    style: TextStyle(
                      fontFamily: AppText.body,
                      fontSize: 9.5,
                      color: palette.soft,
                      height: 1.2,
                    ),
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

/// Small inline legend badge used in map sheets.
class MapStripesPainter extends CustomPainter {
  const MapStripesPainter({required this.color});

  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color
      ..strokeWidth = 1;
    for (var x = 0.0; x < size.width; x += 6) {
      canvas.drawLine(Offset(x, size.height), Offset(x + size.height, 0), paint);
    }
  }

  @override
  bool shouldRepaint(covariant MapStripesPainter oldDelegate) => oldDelegate.color != color;
}

/// Placeholder painter kept for the map load state; draws the paper grid.
class MapBackdropPainter extends CustomPainter {
  const MapBackdropPainter({required this.line, required this.background});

  final Color line;
  final Color background;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.drawRect(Offset.zero & size, Paint()..color = background);
    final paint = Paint()
      ..color = line
      ..strokeWidth = 1;
    for (var x = 0.0; x < size.width; x += 32) {
      canvas.drawLine(Offset(x, 0), Offset(x, size.height), paint);
    }
    for (var y = 0.0; y < size.height; y += 32) {
      canvas.drawLine(Offset(0, y), Offset(size.width, y), paint);
    }
  }

  @override
  bool shouldRepaint(covariant MapBackdropPainter oldDelegate) =>
      oldDelegate.line != line || oldDelegate.background != background;
}

ImageProvider transparentTile() {
  final recorder = ui.PictureRecorder();
  final canvas = Canvas(recorder);
  canvas.drawRect(const Rect.fromLTWH(0, 0, 1, 1), Paint()..color = const Color(0x00000000));
  final picture = recorder.endRecording();
  return _OnePixelImageProvider(picture);
}

class _OnePixelImageProvider extends ImageProvider<_OnePixelImageProvider> {
  _OnePixelImageProvider(this.picture);

  final ui.Picture picture;

  @override
  Future<_OnePixelImageProvider> obtainKey(ImageConfiguration configuration) async => this;

  @override
  ImageStreamCompleter loadImage(_OnePixelImageProvider key, ImageDecoderCallback decode) {
    return OneFrameImageStreamCompleter(
      picture.toImage(1, 1).then((image) => ImageInfo(image: image)),
    );
  }
}
