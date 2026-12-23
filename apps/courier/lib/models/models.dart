/// Wire models of the RotaNow courier API (see openapi.yaml).
library;

import 'address.dart';

double _d(Object? value, [double fallback = 0]) => value is num ? value.toDouble() : fallback;

int _i(Object? value, [int fallback = 0]) => value is num ? value.toInt() : fallback;

int? _in(Object? value) => value is num ? value.toInt() : null;

double? _dn(Object? value) => value is num ? value.toDouble() : null;

String _s(Object? value, [String fallback = '']) => value is String ? value : fallback;

bool _b(Object? value, [bool fallback = false]) => value is bool ? value : fallback;

Map<String, dynamic> _map(Object? value) =>
    value is Map<String, dynamic> ? value : const <String, dynamic>{};

List<dynamic> _list(Object? value) => value is List<dynamic> ? value : const <dynamic>[];

class GeoPoint {
  const GeoPoint(this.lat, this.lng);

  factory GeoPoint.fromJson(Object? json) {
    final map = _map(json);
    return GeoPoint(_d(map['lat']), _d(map['lng']));
  }

  final double lat;
  final double lng;

  Map<String, dynamic> toJson() => {'lat': lat, 'lng': lng};

  @override
  bool operator ==(Object other) => other is GeoPoint && other.lat == lat && other.lng == lng;

  @override
  int get hashCode => Object.hash(lat, lng);

  @override
  String toString() => '${lat.toStringAsFixed(5)}, ${lng.toStringAsFixed(5)}';
}

class GeoLineString {
  const GeoLineString(this.points);

  factory GeoLineString.fromJson(Object? json) {
    if (json is Map) {
      final coordinates = _list(json['coordinates']);
      return GeoLineString([
        for (final pair in coordinates)
          if (pair is List && pair.length >= 2) GeoPoint(_d(pair[1]), _d(pair[0])),
      ]);
    }
    if (json is List) {
      return GeoLineString([
        for (final pair in json)
          if (pair is List && pair.length >= 2) GeoPoint(_d(pair[1]), _d(pair[0])),
      ]);
    }
    return const GeoLineString([]);
  }

  final List<GeoPoint> points;

  bool get isEmpty => points.isEmpty;
}

class PairInfo {
  const PairInfo({
    required this.valid,
    required this.business,
    required this.courierName,
    required this.expiresAt,
  });

  factory PairInfo.fromJson(Object? json) {
    final map = _map(json);
    return PairInfo(
      valid: _b(map['valid'], true),
      business: _s(map['business']),
      courierName: _s(map['courierName']),
      expiresAt: _i(map['expiresAt']),
    );
  }

  final bool valid;
  final String business;
  final String courierName;
  final int expiresAt;
}

/// Answer to a redeemed activation code.
class Enrolment {
  const Enrolment({
    required this.token,
    required this.courierId,
    required this.courierName,
    required this.business,
    required this.pending,
  });

  factory Enrolment.fromJson(Object? json) {
    final map = _map(json);
    return Enrolment(
      token: _s(map['token']),
      courierId: _s(map['courierId']),
      courierName: _s(map['courierName']),
      business: _s(map['business']),
      pending: map['state'] == 'pending',
    );
  }

  final String token;
  final String courierId;
  final String courierName;
  final String business;

  /// A new phone waits for the company to approve it.
  final bool pending;
}

class CourierOrder {
  const CourierOrder({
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
    required this.dueAt,
    required this.pickedUpAt,
    required this.attemptsLeft,
    this.labelCode = '',
    this.weightKg,
    this.volumeM3,
    this.parts = const AddressParts(),
  });

  factory CourierOrder.fromJson(Object? json) {
    final map = _map(json);
    final store = _map(map['store']);
    return CourierOrder(
      id: _s(map['id']),
      label: _s(map['label']),
      status: _s(map['status']),
      customer: _s(map['customer']),
      customerPhone: _s(map['customerPhone']),
      address: _s(map['address']),
      note: _s(map['note']),
      storeName: _s(store['name']),
      store: GeoPoint.fromJson(store),
      dest: GeoPoint.fromJson(map['dest']),
      route: [for (final p in _list(map['route'])) GeoPoint.fromJson(p)],
      dueAt: _in(map['dueAt']),
      pickedUpAt: _in(map['pickedUpAt']),
      attemptsLeft: _i(map['attemptsLeft'], 3),
      labelCode: _s(map['labelCode']),
      weightKg: _dn(map['weightKg']),
      volumeM3: _dn(map['volumeM3']),
      parts: AddressParts.fromJson(map),
    );
  }

  final String id;
  final String label;
  final String status;
  final String customer;
  final String customerPhone;
  final String address;
  final AddressParts parts;
  final String note;
  final String storeName;
  final GeoPoint store;
  final GeoPoint dest;
  final List<GeoPoint> route;
  final int? dueAt;
  final int? pickedUpAt;
  final int attemptsLeft;

  /// Text printed on the shipping label of this load.
  final String labelCode;

  /// Declared size of the load; null when the central did not say.
  final double? weightKg;
  final double? volumeM3;

  CourierOrder copyWith({String? status}) => CourierOrder(
    id: id,
    label: label,
    status: status ?? this.status,
    customer: customer,
    customerPhone: customerPhone,
    address: address,
    note: note,
    storeName: storeName,
    store: store,
    dest: dest,
    route: route,
    dueAt: dueAt,
    pickedUpAt: pickedUpAt,
    attemptsLeft: attemptsLeft,
    labelCode: labelCode,
    weightKg: weightKg,
    volumeM3: volumeM3,
    parts: parts,
  );

  bool get pickedUp => status == 'picked_up' || status == 'en_route_dropoff' || status == 'arrived';

  bool get done => status == 'delivered' || status == 'failed' || status == 'canceled';

  bool get atPickup => status == 'assigned' || status == 'en_route_pickup';

  bool get atDropoff =>
      status == 'picked_up' || status == 'en_route_dropoff' || status == 'arrived';
}

class CourierStats {
  const CourierStats({required this.deliveries, required this.avgMinutes, required this.distanceM});

  factory CourierStats.fromJson(Object? json) {
    final map = _map(json);
    return CourierStats(
      deliveries: _i(map['deliveries']),
      avgMinutes: _in(map['avgMinutes']),
      distanceM: _i(map['distanceM']),
    );
  }

  final int deliveries;
  final int? avgMinutes;
  final int distanceM;
}

class CourierProfile {
  const CourierProfile({
    required this.id,
    required this.name,
    required this.firstName,
    required this.phone,
    required this.vehicle,
    required this.state,
    required this.sharing,
    required this.sharingChangedAt,
    required this.battery,
    required this.lastSeenAt,
    required this.position,
    required this.consentedAt,
  });

  factory CourierProfile.fromJson(Object? json) {
    final map = _map(json);
    final pos = map['position'];
    return CourierProfile(
      id: _s(map['id']),
      name: _s(map['name']),
      firstName: _s(map['firstName'], _s(map['name'])),
      phone: _s(map['phone']),
      vehicle: _s(map['vehicle'], 'moto'),
      state: _s(map['state'], 'active'),
      sharing: _b(map['sharing'], true),
      sharingChangedAt: _in(map['sharingChangedAt']),
      battery: _in(map['battery']),
      lastSeenAt: _in(map['lastSeenAt']),
      position: pos is Map ? GeoPoint.fromJson(pos) : null,
      consentedAt: _in(map['consentedAt']),
    );
  }

  final String id;
  final String name;
  final String firstName;
  final String phone;
  final String vehicle;
  final String state;
  final bool sharing;
  final int? sharingChangedAt;
  final int? battery;
  final int? lastSeenAt;
  final GeoPoint? position;
  final int? consentedAt;
}

class CourierHome {
  const CourierHome({
    required this.business,
    required this.courier,
    required this.orders,
    required this.stats,
  });

  factory CourierHome.fromJson(Object? json) {
    final map = _map(json);
    return CourierHome(
      business: _s(map['business']),
      courier: CourierProfile.fromJson(map['courier']),
      orders: [for (final o in _list(map['orders'])) CourierOrder.fromJson(o)],
      stats: CourierStats.fromJson(map['stats']),
    );
  }

  final String business;
  final CourierProfile courier;
  final List<CourierOrder> orders;
  final CourierStats stats;

  Map<String, dynamic> toJson() => {
    'business': business,
    'courier': {
      'id': courier.id,
      'name': courier.name,
      'firstName': courier.firstName,
      'phone': courier.phone,
      'vehicle': courier.vehicle,
      'state': courier.state,
      'sharing': courier.sharing,
      'sharingChangedAt': courier.sharingChangedAt,
      'battery': courier.battery,
      'lastSeenAt': courier.lastSeenAt,
      'position': courier.position?.toJson(),
      'consentedAt': courier.consentedAt,
    },
    'orders': [
      for (final order in orders)
        {
          'id': order.id,
          'label': order.label,
          'status': order.status,
          'customer': order.customer,
          'customerPhone': order.customerPhone,
          'address': order.address,
          'note': order.note,
          'store': {'name': order.storeName, 'lat': order.store.lat, 'lng': order.store.lng},
          'dest': order.dest.toJson(),
          'weightKg': order.weightKg,
          'volumeM3': order.volumeM3,
          'route': [for (final p in order.route) p.toJson()],
          'dueAt': order.dueAt,
          'pickedUpAt': order.pickedUpAt,
          'attemptsLeft': order.attemptsLeft,
          'labelCode': order.labelCode,
        },
    ],
    'stats': {
      'deliveries': stats.deliveries,
      'avgMinutes': stats.avgMinutes,
      'distanceM': stats.distanceM,
    },
  };

  CourierOrder? orderById(String? id) {
    if (id == null) return null;
    for (final order in orders) {
      if (order.id == id) return order;
    }
    return null;
  }
}

class PlanStop {
  const PlanStop({
    required this.order,
    required this.type,
    required this.id,
    required this.label,
    required this.lat,
    required this.lng,
    required this.eta,
    required this.serviceStart,
    required this.waitMs,
    required this.serviceMinutes,
    required this.feasible,
    required this.reason,
    this.pairId,
    this.orderId,
    this.readyFrom,
    this.dueBy,
    this.marginMin,
    this.legDistanceM = 0,
    this.legDurationS = 0,
    this.completed = false,
    this.parts = const AddressParts(),
  });

  factory PlanStop.fromJson(Object? json) {
    final map = _map(json);
    return PlanStop(
      order: _i(map['order'], _i(map['seq'])),
      type: _s(map['type']),
      id: _s(map['id']),
      label: _s(map['label']),
      lat: _d(map['lat']),
      lng: _d(map['lng']),
      pairId: map['pairId'] is String ? map['pairId'] as String : null,
      orderId: map['orderId'] is String ? map['orderId'] as String : null,
      readyFrom: _in(map['readyFrom']),
      dueBy: _in(map['dueBy']),
      serviceMinutes: _i(map['serviceMinutes']),
      eta: _i(map['eta']),
      serviceStart: _i(map['serviceStart'], _i(map['eta'])),
      waitMs: _i(map['waitMs']),
      marginMin: _dn(map['marginMin']),
      feasible: _b(map['feasible'], true),
      reason: _s(map['reason']),
      legDistanceM: _i(map['legDistanceM']),
      legDurationS: _i(map['legDurationS']),
      completed: _b(map['completed'], false),
      parts: AddressParts.fromJson(map),
    );
  }

  final int order;
  final String type;
  final String id;
  final String label;
  final AddressParts parts;
  final double lat;
  final double lng;
  final String? pairId;
  final String? orderId;
  final int? readyFrom;
  final int? dueBy;
  final int serviceMinutes;
  final int eta;
  final int serviceStart;
  final int waitMs;
  final double? marginMin;
  final bool feasible;
  final String reason;
  final int legDistanceM;
  final int legDurationS;

  /// The server already saw this stop done.
  final bool completed;

  bool get terminal => type == 'start' || type == 'end';

  GeoPoint get point => GeoPoint(lat, lng);
}

class AssignedPlan {
  const AssignedPlan({
    required this.id,
    required this.name,
    required this.status,
    required this.assignedAt,
    required this.acknowledgedAt,
    required this.distanceM,
    required this.durationS,
    required this.source,
    required this.geometry,
    required this.stops,
  });

  factory AssignedPlan.fromJson(Object? json) {
    final map = _map(json);
    final geometry = map['geometry'];
    return AssignedPlan(
      id: _s(map['id']),
      name: _s(map['name']),
      status: _s(map['status'], 'assigned'),
      assignedAt: _in(map['assignedAt']),
      acknowledgedAt: _in(map['acknowledgedAt']),
      distanceM: _i(map['distanceM']),
      durationS: _i(map['durationS']),
      source: _s(map['source']),
      geometry: geometry is Map ? GeoLineString.fromJson(geometry) : null,
      stops: [for (final s in _list(map['stops'])) PlanStop.fromJson(s)],
    );
  }

  final String id;
  final String name;
  final String status;
  final int? assignedAt;
  final int? acknowledgedAt;
  final int distanceM;
  final int durationS;
  final String source;
  final GeoLineString? geometry;
  final List<PlanStop> stops;

  Map<String, dynamic> toJson() => {
    'id': id,
    'name': name,
    'status': status,
    'assignedAt': assignedAt,
    'acknowledgedAt': acknowledgedAt,
    'distanceM': distanceM,
    'durationS': durationS,
    'source': source,
    'geometry': geometry == null
        ? null
        : {
            'type': 'LineString',
            'coordinates': [
              for (final p in geometry!.points) [p.lng, p.lat],
            ],
          },
    'stops': [
      for (final s in stops)
        {
          'id': s.id,
          'seq': s.order,
          'type': s.type,
          'label': s.label,
          'lat': s.lat,
          'lng': s.lng,
          'orderId': s.orderId,
          'eta': s.eta,
          'serviceStart': s.serviceStart,
          'waitMs': s.waitMs,
          'dueBy': s.dueBy,
          'serviceMinutes': s.serviceMinutes,
          'feasible': s.feasible,
          'reason': s.reason,
          'completed': s.completed,
        },
    ],
  };

  bool get needsAck => status == 'assigned' && acknowledgedAt == null;

  List<PlanStop> get operationalStops =>
      stops.where((s) => s.type != 'start' && s.type != 'end').toList();
}

class PlanResult {
  const PlanResult({
    required this.departureAt,
    required this.stops,
    required this.geometry,
    required this.geometrySource,
    required this.source,
    required this.distanceM,
    required this.durationS,
    required this.travelDurationS,
    required this.feasible,
    required this.infeasibleReason,
    this.planId,
  });

  factory PlanResult.fromJson(Object? json) {
    final map = _map(json);
    return PlanResult(
      departureAt: _i(map['departureAt']),
      stops: [for (final s in _list(map['stops'])) PlanStop.fromJson(s)],
      geometry: GeoLineString.fromJson(map['geometry']),
      geometrySource: _s(map['geometrySource'], 'geodesic'),
      source: _s(map['source'], 'geodesic'),
      distanceM: _i(map['distanceM']),
      durationS: _i(map['durationS']),
      travelDurationS: _i(map['travelDurationS'], _i(map['durationS'])),
      feasible: _b(map['feasible'], true),
      infeasibleReason: _s(map['infeasibleReason']),
      planId: map['planId'] is String ? map['planId'] as String : null,
    );
  }

  final int departureAt;
  final List<PlanStop> stops;
  final GeoLineString geometry;
  final String geometrySource;
  final String source;
  final int distanceM;
  final int durationS;
  final int travelDurationS;
  final bool feasible;
  final String infeasibleReason;
  final String? planId;

  List<PlanStop> get operationalStops =>
      stops.where((s) => s.type != 'start' && s.type != 'end').toList();
}

class PlaceSuggestion {
  const PlaceSuggestion({
    required this.label,
    required this.lat,
    required this.lng,
    this.address,
    this.number,
    this.approximate = false,
    this.source,
    this.street,
    this.district,
    this.city,
    this.uf,
    this.cep,
  });

  factory PlaceSuggestion.fromJson(Object? json) {
    final map = _map(json);
    String? read(String key) => map[key] is String ? map[key] as String : null;
    return PlaceSuggestion(
      label: _s(map['label'], _s(map['address'])),
      address: map['address'] is String ? map['address'] as String : null,
      lat: _d(map['lat']),
      lng: _d(map['lng']),
      number: map['number'] is String ? map['number'] as String : null,
      approximate: map['approximate'] == true,
      source: read('source'),
      street: read('street'),
      district: read('district'),
      city: read('city'),
      uf: read('uf'),
      cep: read('cep'),
    );
  }

  final String label;
  final String? address;
  final String? number;
  final bool approximate;

  /// Who answered: `google`, `arcgis` or `osm`.
  final String? source;
  final String? street;
  final String? district;
  final String? city;
  final String? uf;
  final String? cep;

  /// Credit the providers ask for wherever their answers are listed.
  static String creditFor(List<PlaceSuggestion> results) => {
    for (final result in results)
      if (result.source == 'arcgis') 'Powered by Esri'
      else if (result.source == 'google') 'Google',
  }.join(' · ');
  final double lat;
  final double lng;
}

class ChatMessage {
  const ChatMessage({
    required this.id,
    required this.orderId,
    required this.courierId,
    required this.sender,
    required this.body,
    required this.at,
    this.pending = false,
    this.kind = 'text',
    this.durationMs = 0,
    this.audioType = '',
    this.localAudio,
  });

  factory ChatMessage.fromJson(Object? json) {
    final map = _map(json);
    return ChatMessage(
      id: _s(map['id']),
      orderId: map['orderId'] is String ? map['orderId'] as String : null,
      courierId: _s(map['courierId']),
      sender: _s(map['sender'], 'dispatch'),
      body: _s(map['body']),
      at: _i(map['at']),
      kind: _s(map['kind'], 'text'),
      durationMs: _i(map['durationMs']),
      audioType: _s(map['audioType']),
    );
  }

  final String id;
  final String? orderId;
  final String courierId;
  final String sender;
  final String body;
  final int at;
  final bool pending;

  /// `text` or `audio`.
  final String kind;
  final int durationMs;
  final String audioType;

  /// Data URL of a voice message still waiting to be sent.
  final String? localAudio;

  bool get isAudio => kind == 'audio';

  bool get fromCourier => sender == 'courier';
}

class ChatThread {
  const ChatThread({required this.messages, required this.unread});

  factory ChatThread.fromJson(Object? json) {
    final map = _map(json);
    return ChatThread(
      messages: [for (final m in _list(map['messages'])) ChatMessage.fromJson(m)],
      unread: _i(map['unread']),
    );
  }

  final List<ChatMessage> messages;
  final int unread;
}

class LocalEvent {
  const LocalEvent({
    required this.id,
    required this.kind,
    required this.detail,
    required this.at,
    this.orderId,
  });

  factory LocalEvent.fromRow(Map<String, Object?> row) => LocalEvent(
    id: row['id'] as String,
    kind: row['kind'] as String,
    orderId: row['order_id'] as String?,
    detail: (row['detail'] as String?) ?? '',
    at: (row['at'] as int?) ?? 0,
  );

  final String id;
  final String kind;
  final String? orderId;
  final String detail;
  final int at;
}

/// Reasons a driver can give when keeping the current route.
const declineReasons = ['too_far', 'no_capacity', 'unsafe', 'shift_end', 'other'];

/// A change to the route in execution that waits for the driver's answer.
class RouteProposal {
  const RouteProposal({
    required this.id,
    required this.kind,
    required this.expiresAt,
    required this.proposedByName,
    this.outcome,
    this.orderLabel,
    this.stops = const [],
    this.removed = const [],
    this.distanceDeltaM,
    this.durationDeltaS,
    this.straightEstimate = false,
  });

  static RouteProposal? fromJson(Object? json) {
    if (json is! Map) return null;
    final map = _map(json);
    final summary = _map(map['summary']);
    final id = _s(map['id']);
    if (id.isEmpty) return null;
    return RouteProposal(
      id: id,
      kind: _s(map['kind']),
      expiresAt: _i(map['expiresAt']),
      proposedByName: _s(map['proposedByName']),
      outcome: summary['outcome'] is String ? summary['outcome'] as String : null,
      orderLabel: summary['orderLabel'] is String ? summary['orderLabel'] as String : null,
      stops: [
        for (final s in _list(summary['stops']))
          (label: _s(_map(s)['label']), change: _s(_map(s)['change'])),
      ],
      removed: [for (final s in _list(summary['removed'])) _s(_map(s)['label'])],
      distanceDeltaM: _in(summary['distanceDeltaM']),
      durationDeltaS: _in(summary['durationDeltaS']),
      straightEstimate: summary['estimate'] == 'straight',
    );
  }

  final String id;
  final String kind; // add_order | remove_order | plan | reorder
  final int expiresAt;
  final String proposedByName;
  final String? outcome;
  final String? orderLabel;

  /// The route as it would be; `change` is `added`, `moved` or empty.
  final List<({String label, String change})> stops;
  final List<String> removed;
  final int? distanceDeltaM;
  final int? durationDeltaS;
  final bool straightEstimate;

  /// Key suffix of the title: what happens to the route.
  String get titleKind => kind == 'remove_order' ? (outcome ?? 'canceled') : kind;

  List<String> get added => [
    for (final s in stops)
      if (s.change == 'added') s.label,
  ];
}

/// A numbered, actionable stop shown on the map and in the route list.
class RouteStop {
  const RouteStop({
    required this.key,
    required this.number,
    required this.kind,
    required this.label,
    required this.point,
    this.orderId,
    this.planStopId,
    this.order,
    this.eta,
    this.dueBy,
    this.feasible = true,
    this.reason = '',
    this.completed = false,
    this.parts = const AddressParts(),
  });

  final String key;
  final int number;
  final String kind; // pickup | dropoff | singlePickup | singleDropoff
  final String label;
  final GeoPoint point;
  final String? orderId;
  final String? planStopId;
  final CourierOrder? order;
  final int? eta;
  final int? dueBy;
  final bool feasible;
  final String reason;
  final bool completed;
  final AddressParts parts;

  bool get isPickup => kind == 'pickup' || kind == 'singlePickup';

  bool get isDelivery => kind == 'dropoff' || kind == 'singleDropoff';

  RouteStop copyWith({bool? completed}) => RouteStop(
    key: key,
    number: number,
    kind: kind,
    label: label,
    point: point,
    orderId: orderId,
    planStopId: planStopId,
    order: order,
    eta: eta,
    dueBy: dueBy,
    feasible: feasible,
    reason: reason,
    completed: completed ?? this.completed,
    parts: parts,
  );
}

class ActiveRoute {
  const ActiveRoute({
    required this.title,
    required this.stops,
    required this.geometry,
    required this.fromPlanner,
    this.planId,
    this.distanceM = 0,
    this.durationS = 0,
  });

  final String title;
  final List<RouteStop> stops;
  final List<GeoPoint> geometry;
  final bool fromPlanner;
  final String? planId;
  final int distanceM;
  final int durationS;

  ActiveRoute copyWith({List<RouteStop>? stops}) => ActiveRoute(
    title: title,
    stops: stops ?? this.stops,
    geometry: geometry,
    fromPlanner: fromPlanner,
    planId: planId,
    distanceM: distanceM,
    durationS: durationS,
  );
}

enum ThemeChoice { system, light, dark }

class AppPreferences {
  const AppPreferences({
    required this.theme,
    required this.language,
    required this.serverUrl,
    required this.consentVersion,
    required this.consentedAt,
    required this.lastAckPlanId,
  });

  final ThemeChoice theme;
  final String language;
  final String serverUrl;
  final String consentVersion;
  final int? consentedAt;
  final String? lastAckPlanId;
}
