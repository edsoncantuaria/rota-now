import 'dart:math';

import 'models.dart';

const _metersPerDegree = 111320.0;

double distanceM(GeoPoint a, GeoPoint b) {
  final x =
      (b.lng - a.lng) * _metersPerDegree * cos(a.lat * pi / 180).toDouble();
  final y = (b.lat - a.lat) * _metersPerDegree;
  return sqrt(x * x + y * y);
}

/// Position in map units of the demo grid.
Point<double> project(City city, GeoPoint p) {
  final perLng = _metersPerDegree * cos(city.origin.lat * pi / 180);
  return Point(
    (p.lng - city.origin.lng) * perLng / city.metersPerUnit,
    (city.origin.lat - p.lat) * _metersPerDegree / city.metersPerUnit,
  );
}

/// Meters still to ride along the route from the point of it closest to [at].
double remainingM(List<GeoPoint> route, GeoPoint at) {
  var best = double.infinity;
  var remaining = 0.0;
  var after = 0.0;
  for (var i = route.length - 1; i > 0; i--) {
    final a = route[i - 1];
    final b = route[i];
    final length = distanceM(a, b);
    final toA = distanceM(a, at);
    final toB = distanceM(b, at);
    final t = length == 0
        ? 0.0
        : ((toA * toA - toB * toB + length * length) / (2 * length * length))
              .clamp(0.0, 1.0);
    final nearest = GeoPoint(
      a.lat + (b.lat - a.lat) * t,
      a.lng + (b.lng - a.lng) * t,
    );
    final off = distanceM(nearest, at);
    if (off < best) {
      best = off;
      remaining = after + length * (1 - t);
    }
    after += length;
  }
  return route.length < 2 ? 0 : remaining;
}
