import 'dart:math' as math;

import '../models/models.dart';

const double earthRadiusM = 6371000;

double haversineM(GeoPoint a, GeoPoint b) {
  final lat1 = a.lat * math.pi / 180;
  final lat2 = b.lat * math.pi / 180;
  final dLat = (b.lat - a.lat) * math.pi / 180;
  final dLng = (b.lng - a.lng) * math.pi / 180;
  final h = math.sin(dLat / 2) * math.sin(dLat / 2) +
      math.cos(lat1) * math.cos(lat2) * math.sin(dLng / 2) * math.sin(dLng / 2);
  return 2 * earthRadiusM * math.asin(math.min(1, math.sqrt(h)));
}

/// Linear interpolation used for the smooth courier marker and polyline progress.
GeoPoint interpolatePoint(GeoPoint from, GeoPoint to, double t) {
  final clamped = t.clamp(0.0, 1.0);
  return GeoPoint(
    from.lat + (to.lat - from.lat) * clamped,
    from.lng + (to.lng - from.lng) * clamped,
  );
}

/// A fix is kept when the courier moved 15 m, or every 30 s while standing still.
bool worthSending(GeoPoint? last, GeoPoint next, int atMs, int? lastAtMs) {
  if (last == null || lastAtMs == null) return true;
  return haversineM(last, next) >= 15 || atMs - lastAtMs >= 30000;
}

String formatClock(int atMs) {
  final date = DateTime.fromMillisecondsSinceEpoch(atMs);
  return '${date.hour.toString().padLeft(2, '0')}:${date.minute.toString().padLeft(2, '0')}';
}

String formatDateTime(int atMs) {
  final date = DateTime.fromMillisecondsSinceEpoch(atMs);
  return '${date.day.toString().padLeft(2, '0')}/${date.month.toString().padLeft(2, '0')} '
      '${formatClock(atMs)}';
}

String formatDistance(int meters) {
  if (meters < 1000) return '$meters m';
  return '${(meters / 1000).toStringAsFixed(1)} km';
}

String formatDuration(int seconds) {
  final minutes = (seconds / 60).round();
  if (minutes < 60) return '$minutes min';
  final rest = minutes % 60;
  return '${minutes ~/ 60} h ${rest.toString().padLeft(2, '0')}';
}

String formatLatLng(GeoPoint point) =>
    '${point.lat.toStringAsFixed(5)}, ${point.lng.toStringAsFixed(5)}';

/// Parses the pairing QR payload (`rotanow://pair?code=...&server=...`) or a raw 8-char code.
class PairScan {
  const PairScan(this.code, {this.server});

  final String code;
  final String? server;
}

PairScan? parsePairPayload(String raw) {
  final value = raw.trim();
  if (value.isEmpty) return null;
  final uri = Uri.tryParse(value);
  if (uri != null && (uri.scheme == 'rotanow' || uri.scheme == 'rota-now') && uri.host == 'pair') {
    final code = (uri.queryParameters['code'] ?? '').trim().toUpperCase();
    if (!RegExp(r'^[A-Z0-9]{8}$').hasMatch(code)) return null;
    final server = uri.queryParameters['server'];
    return PairScan(code, server: server != null && normalizeServerUrl(server) != null ? server : null);
  }
  if (RegExp(r'^[A-Za-z0-9]{8}$').hasMatch(value)) {
    return PairScan(value.toUpperCase());
  }
  return null;
}

String? normalizeServerUrl(String raw) {
  var value = raw.trim();
  if (value.isEmpty) return null;
  if (!value.contains('://')) value = 'https://$value';
  final uri = Uri.tryParse(value);
  if (uri == null || (uri.scheme != 'http' && uri.scheme != 'https') || uri.host.isEmpty) {
    return null;
  }
  while (value.endsWith('/')) {
    value = value.substring(0, value.length - 1);
  }
  return value;
}

class GeofenceEvent {
  const GeofenceEvent({
    required this.orderId,
    required this.kind,
    required this.label,
    required this.at,
  });

  final String orderId;
  final String kind; // arrived_pickup | arrived_dropoff
  final String label;
  final int at;
}

class _GeofenceState {
  _GeofenceState({required this.entered, required this.lastDistance});
  bool entered;
  double lastDistance;
}

/// Local geofence detector with hysteresis: entering the radius emits once and re-arms after leaving 1.35x.
class GeofenceDetector {
  GeofenceDetector({this.radiusM = 80});

  final double radiusM;
  final Map<String, _GeofenceState> _states = {};

  List<GeofenceEvent> check(CourierOrder order, GeoPoint position, int atMs) {
    final String kind;
    final GeoPoint target;
    final String label;
    if (order.atPickup) {
      kind = 'arrived_pickup';
      target = order.store;
      label = order.storeName;
    } else if (order.status == 'picked_up' || order.status == 'en_route_dropoff') {
      kind = 'arrived_dropoff';
      target = order.dest;
      label = order.customer;
    } else {
      return const [];
    }
    final key = '${order.id}:$kind';
    final distance = haversineM(position, target);
    final state = _states[key] ?? _GeofenceState(entered: false, lastDistance: distance);
    _states[key] = state..lastDistance = distance;
    if (state.entered) {
      if (distance > radiusM * 1.35) state.entered = false;
      return const [];
    }
    if (distance <= radiusM) {
      state.entered = true;
      return [GeofenceEvent(orderId: order.id, kind: kind, label: label, at: atMs)];
    }
    return const [];
  }

  void clearOrder(String orderId) {
    _states.removeWhere((key, _) => key.startsWith('$orderId:'));
  }

  void reset() => _states.clear();
}
