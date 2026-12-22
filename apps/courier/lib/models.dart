/// What the server sends to the courier app (see openapi.yaml, `CourierHome` and `City`).
library;

class GeoPoint {
  const GeoPoint(this.lat, this.lng);

  factory GeoPoint.fromJson(Map<String, dynamic> json) => GeoPoint(
    (json['lat'] as num).toDouble(),
    (json['lng'] as num).toDouble(),
  );

  final double lat;
  final double lng;
}

class Order {
  const Order({
    required this.id,
    required this.label,
    required this.status,
    required this.customer,
    required this.customerPhone,
    required this.address,
    required this.note,
    required this.storeName,
    required this.store,
    required this.dest,
    required this.route,
    required this.attemptsLeft,
  });

  factory Order.fromJson(Map<String, dynamic> json) {
    final store = json['store'] as Map<String, dynamic>;
    return Order(
      id: json['id'] as String,
      label: json['label'] as String,
      status: json['status'] as String,
      customer: json['customer'] as String,
      customerPhone: json['customerPhone'] as String,
      address: json['address'] as String,
      note: json['note'] as String,
      storeName: store['name'] as String,
      store: GeoPoint.fromJson(store),
      dest: GeoPoint.fromJson(json['dest'] as Map<String, dynamic>),
      route: [
        for (final p in json['route'] as List<dynamic>)
          GeoPoint.fromJson(p as Map<String, dynamic>),
      ],
      attemptsLeft: json['attemptsLeft'] as int,
    );
  }

  final String id;
  final String label;
  final String status;
  final String customer;
  final String customerPhone;
  final String address;
  final String note;
  final String storeName;
  final GeoPoint store;
  final GeoPoint dest;
  final List<GeoPoint> route;
  final int attemptsLeft;

  bool get pickedUp => status == 'picked_up';
}

class Home {
  const Home({
    required this.courierName,
    required this.sharing,
    required this.orders,
    required this.deliveries,
    required this.avgMinutes,
    required this.distanceM,
  });

  factory Home.fromJson(Map<String, dynamic> json) {
    final courier = json['courier'] as Map<String, dynamic>;
    final stats = json['stats'] as Map<String, dynamic>;
    return Home(
      courierName: courier['firstName'] as String,
      sharing: courier['sharing'] as bool,
      orders: [
        for (final o in json['orders'] as List<dynamic>)
          Order.fromJson(o as Map<String, dynamic>),
      ],
      deliveries: stats['deliveries'] as int,
      avgMinutes: stats['avgMinutes'] as int?,
      distanceM: (stats['distanceM'] as num).toInt(),
    );
  }

  final String courierName;
  final bool sharing;
  final List<Order> orders;
  final int deliveries;
  final int? avgMinutes;
  final int distanceM;
}

/// The demo city: a flat street grid, so the app draws its own map without tiles.
class City {
  const City({
    required this.origin,
    required this.metersPerUnit,
    required this.gridX,
    required this.gridY,
  });

  factory City.fromJson(Map<String, dynamic> json) {
    final grid = json['grid'] as Map<String, dynamic>;
    List<double> axis(String key) => [
      for (final v in grid[key] as List<dynamic>) (v as num).toDouble(),
    ];
    return City(
      origin: GeoPoint.fromJson(json['origin'] as Map<String, dynamic>),
      metersPerUnit: (json['metersPerUnit'] as num).toDouble(),
      gridX: axis('x'),
      gridY: axis('y'),
    );
  }

  final GeoPoint origin;
  final double metersPerUnit;
  final List<double> gridX;
  final List<double> gridY;
}
