import 'package:flutter_test/flutter_test.dart';
import 'package:rotanow_courier/core/geo.dart';
import 'package:rotanow_courier/models/models.dart';

CourierOrder orderAt({
  String id = 'o1',
  String status = 'assigned',
  double storeLat = -22.901,
  double storeLng = -43.218,
  double destLat = -22.903,
  double destLng = -43.213,
}) {
  final json = {
    'id': id,
    'label': 'R-2044',
    'status': status,
    'customer': 'Caio Resende',
    'customerPhone': '21988887777',
    'address': 'R. Beira-Rio, 310',
    'note': '',
    'store': {'name': 'Floricultura Jasmim', 'lat': storeLat, 'lng': storeLng},
    'dest': {'lat': destLat, 'lng': destLng},
    'route': [
      {'lat': storeLat, 'lng': storeLng},
      {'lat': destLat, 'lng': destLng},
    ],
    'dueAt': 1700000000000,
    'pickedUpAt': null,
    'attemptsLeft': 3,
  };
  return CourierOrder.fromJson(json);
}

void main() {
  test('pair QR payload and raw 8-char code are parsed safely', () {
    final qr = parsePairPayload(
      'rotanow://pair?code=rota2026&server=https%3A%2F%2Fapi.example.com%2F',
    );
    expect(qr!.code, 'ROTA2026');
    expect(qr.server, 'https://api.example.com/');
    expect(normalizeServerUrl(qr.server!), 'https://api.example.com');

    final raw = parsePairPayload(' rota2026 ');
    expect(raw!.code, 'ROTA2026');
    expect(raw.server, isNull);

    expect(parsePairPayload('rotanow://pair?code=BAD'), isNull);
    expect(parsePairPayload('https://example.com/path'), isNull);
    expect(parsePairPayload(''), isNull);

    expect(normalizeServerUrl('http://10.0.2.2:8861///'), 'http://10.0.2.2:8861');
    expect(normalizeServerUrl('api.example.com'), 'https://api.example.com');
    expect(normalizeServerUrl('ftp://example.com'), isNull);
    expect(normalizeServerUrl(''), isNull);
  });

  test('geo helpers interpolate, clamp and throttle positions', () {
    const a = GeoPoint(-22.9, -43.2);
    const b = GeoPoint(-22.9, -43.1);
    final mid = interpolatePoint(a, b, 0.5);
    expect(mid.lat, closeTo(-22.9, 1e-9));
    expect(mid.lng, closeTo(-43.15, 1e-9));
    expect(interpolatePoint(a, b, 2).lng, -43.1);
    expect(interpolatePoint(a, b, -1).lng, -43.2);

    const near = GeoPoint(-22.90004, -43.2); // about 4.5 m away
    const far = GeoPoint(-22.9005, -43.2); // about 55 m away
    expect(haversineM(a, far), greaterThan(40));
    expect(worthSending(null, near, 1000, null), isTrue);
    expect(worthSending(a, near, 10000, 9000), isFalse);
    expect(worthSending(a, near, 41000, 9000), isTrue);
    expect(worthSending(a, far, 10000, 9000), isTrue);
  });

  test('geofence emits once on pickup approach, re-arms after leaving and clears', () {
    final detector = GeofenceDetector(radiusM: 80);
    final order = orderAt(status: 'assigned');
    const near = GeoPoint(-22.9015, -43.218); // ~55 m from store
    const far = GeoPoint(-22.904, -43.218); // ~333 m
    final first = detector.check(order, near, 1000);
    expect(first.length, 1);
    expect(first.single.kind, 'arrived_pickup');
    expect(first.single.label, 'Floricultura Jasmim');
    expect(first.single.orderId, 'o1');

    expect(detector.check(order, near, 2000), isEmpty);
    expect(detector.check(order, far, 3000), isEmpty);
    final again = detector.check(order, near, 4000);
    expect(again.length, 1);
    expect(again.single.kind, 'arrived_pickup');

    detector.clearOrder('o1');
    detector.check(order, far, 5000);
    expect(detector.check(order, near, 6000).length, 1);
    detector.reset();
  });

  test('geofence covers dropoff only while carrying the parcel', () {
    final detector = GeofenceDetector(radiusM: 80);
    const nearDest = GeoPoint(-22.9032, -43.213); // ~25 m from dest
    final assigned = orderAt(status: 'assigned');
    expect(detector.check(assigned, nearDest, 1000), isEmpty);

    final picked = orderAt(id: 'o2', status: 'picked_up');
    final drop = detector.check(picked, nearDest, 2000);
    expect(drop.single.kind, 'arrived_dropoff');
    expect(drop.single.label, 'Caio Resende');

    final enRoute = orderAt(id: 'o3', status: 'en_route_dropoff');
    expect(detector.check(enRoute, nearDest, 3000).single.kind, 'arrived_dropoff');

    final arrived = orderAt(id: 'o4', status: 'arrived');
    expect(detector.check(arrived, nearDest, 4000), isEmpty);

    final delivered = orderAt(id: 'o5', status: 'delivered');
    expect(detector.check(delivered, nearDest, 5000), isEmpty);
  });

  test('format helpers keep ETA/PIN typography tabular and compact', () {
    expect(formatDistance(820), '820 m');
    expect(formatDistance(1234), '1.2 km');
    expect(formatDuration(900), '15 min');
    expect(formatDuration(3900), '1 h 05');
    final at = DateTime(2026, 12, 22, 9, 5).millisecondsSinceEpoch;
    expect(formatClock(at), '09:05');
    expect(formatDateTime(at), '22/12 09:05');
  });
}
