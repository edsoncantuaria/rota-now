import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:rotanow_courier/data/api.dart';
import 'package:rotanow_courier/data/device_platform.dart';
import 'package:rotanow_courier/data/external_nav.dart';
import 'package:rotanow_courier/data/local_store.dart';
import 'package:rotanow_courier/data/location.dart';
import 'package:rotanow_courier/data/photo_source.dart';
import 'package:rotanow_courier/data/prefs.dart';
import 'package:rotanow_courier/data/secure_store.dart';
import 'package:rotanow_courier/data/voice.dart';
import 'package:rotanow_courier/models/models.dart';
import 'package:rotanow_courier/realtime/live_channel.dart';
import 'package:rotanow_courier/state/app_settings.dart';
import 'package:rotanow_courier/state/courier_controller.dart';
import 'package:rotanow_courier/state/planner_controller.dart';
import 'package:shared_preferences/shared_preferences.dart';

class MemoryLocalStore implements LocalStore {
  final List<Map<String, Object?>> actions = [];
  final List<Map<String, Object?>> positions = [];
  final List<Map<String, Object?>> batches = [];
  final Map<String, String> cache = {};
  final List<Map<String, Object?>> events = [];
  int _seq = 0;

  @override
  Future<void> open() async {}

  @override
  Future<void> close() async {}

  /// Data of the companies not currently open.
  final Map<String, List<Object>> scopes = {};
  String scope = '';

  List<Object> _snapshot() => [
    [...actions],
    [...positions],
    [...batches],
    {...cache},
    [...events],
  ];

  @override
  Future<void> useScope(String next) async {
    if (next == scope) return;
    scopes[scope] = _snapshot();
    scope = next;
    final saved = scopes.remove(next);
    actions.clear();
    positions.clear();
    batches.clear();
    cache.clear();
    events.clear();
    if (saved == null) return;
    actions.addAll(saved[0] as List<Map<String, Object?>>);
    positions.addAll(saved[1] as List<Map<String, Object?>>);
    batches.addAll(saved[2] as List<Map<String, Object?>>);
    cache.addAll(saved[3] as Map<String, String>);
    events.addAll(saved[4] as List<Map<String, Object?>>);
  }

  @override
  Future<void> deleteScope(String scope) async => scopes.remove(scope);

  @override
  Future<void> enqueueAction(PendingAction action) async {
    _seq += 1;
    actions.add({
      'seq': _seq,
      'client_mutation_id': action.clientMutationId,
      'kind': action.kind,
      'method': action.method,
      'path': action.path,
      'body': action.body == null ? null : jsonEncode(action.body),
      'created_at': action.createdAt,
      'attempts': action.attempts,
      'status': action.status,
      'error': action.error,
      'attempts_left': action.attemptsLeft,
      'order_id': action.orderId,
      'label': action.label,
    });
  }

  Map<String, Object?>? _findAction(String id) {
    for (final row in actions) {
      if (row['client_mutation_id'] == id) return row;
    }
    return null;
  }

  @override
  Future<List<PendingAction>> actionsByStatus(String status) async {
    final ordered = [...actions]..sort((a, b) => (a['seq'] as int).compareTo(b['seq'] as int));
    return [
      for (final row in ordered)
        if (row['status'] == status) PendingAction.fromRow(row),
    ];
  }

  @override
  Future<PendingAction?> actionById(String clientMutationId) async {
    final row = _findAction(clientMutationId);
    return row == null ? null : PendingAction.fromRow(row);
  }

  @override
  Future<void> updateActionAttempts(String clientMutationId, int attempts) async {
    _findAction(clientMutationId)?['attempts'] = attempts;
  }

  @override
  Future<void> markActionFailed(
    String clientMutationId,
    String error, {
    int? attemptsLeft,
  }) async {
    final row = _findAction(clientMutationId);
    if (row == null) return;
    row['status'] = 'failed';
    row['error'] = error;
    row['attempts_left'] = attemptsLeft;
  }

  @override
  Future<void> deleteAction(String clientMutationId) async {
    actions.removeWhere((row) => row['client_mutation_id'] == clientMutationId);
  }

  @override
  Future<void> requeueFailedAction(String oldId, String newId) async {
    final row = _findAction(oldId);
    if (row == null) return;
    row['client_mutation_id'] = newId;
    row['status'] = 'pending';
    row['error'] = null;
    row['attempts_left'] = null;
    row['attempts'] = 0;
  }

  @override
  Future<void> enqueuePosition(PendingPosition position) async {
    positions.add({
      'id': position.id,
      'lat': position.lat,
      'lng': position.lng,
      'accuracy': position.accuracy,
      'at': position.at,
      'created_at': position.createdAt,
      'is_mocked': position.isMocked ? 1 : 0,
      'provider': position.provider,
      'speed_mps': position.speedMps,
      'heading': position.heading,
    });
  }

  @override
  Future<int> countPositions() async => positions.length;

  @override
  Future<List<PendingPosition>> oldestPositions(int limit) async {
    final ordered = [...positions]..sort((a, b) {
      final byAt = (a['at'] as int).compareTo(b['at'] as int);
      return byAt != 0 ? byAt : (a['created_at'] as int).compareTo(b['created_at'] as int);
    });
    return ordered.take(limit).map(PendingPosition.fromRow).toList();
  }

  @override
  Future<void> deletePositions(List<String> ids) async {
    positions.removeWhere((row) => ids.contains(row['id']));
  }

  @override
  Future<void> clearPositions() async {
    positions.clear();
    batches.clear();
  }

  @override
  Future<PositionBatch?> openBatch() async {
    if (batches.isEmpty) return null;
    return PositionBatch.fromRow(batches.first);
  }

  @override
  Future<void> saveBatch(PositionBatch batch) async {
    batches.add({
      'client_mutation_id': batch.clientMutationId,
      'point_ids': jsonEncode(batch.pointIds),
      'body': jsonEncode(batch.body),
      'created_at': batch.createdAt,
    });
  }

  @override
  Future<void> deleteBatch(String clientMutationId) async {
    batches.removeWhere((row) => row['client_mutation_id'] == clientMutationId);
  }

  @override
  Future<void> putCache(String key, String value) async => cache[key] = value;

  @override
  Future<String?> getCache(String key) async => cache[key];

  @override
  Future<void> deleteCache(String key) async => cache.remove(key);

  @override
  Future<void> addEvent(LocalEvent event) async {
    events.add({
      'id': event.id,
      'kind': event.kind,
      'order_id': event.orderId,
      'detail': event.detail,
      'at': event.at,
    });
  }

  @override
  Future<List<LocalEvent>> recentEvents(int limit) async {
    final ordered = [...events]..sort((a, b) => (b['at'] as int).compareTo(a['at'] as int));
    return ordered.take(limit).map(LocalEvent.fromRow).toList();
  }

  @override
  Future<void> clearQueue() async {
    actions.clear();
    positions.clear();
    batches.clear();
  }

  @override
  Future<void> clearCacheAndEvents() async {
    cache.clear();
    events.clear();
  }
}

class MemorySecrets implements SecretStore {
  final Map<String, String> values = {};

  /// Token of the selected company, as the app would send it.
  String? get token {
    final raw = values['rotanow.credentials'];
    if (raw == null) return values['rotanow.device_token'];
    final items = jsonDecode(raw) as List<dynamic>;
    final selected = values['rotanow.selected'];
    for (final item in items.cast<Map<String, dynamic>>()) {
      if (item['id'] == selected) return item['token'] as String;
    }
    return (items.first as Map<String, dynamic>)['token'] as String;
  }

  @override
  Future<String?> get(String key) async => values[key];

  @override
  Future<void> set(String key, String? value) async =>
      value == null ? values.remove(key) : values[key] = value;
}

class FakeDeviceInfo implements DeviceInfo {
  const FakeDeviceInfo();

  @override
  Future<String> name() async => 'Test Phone';

  @override
  Future<String> locationProvider() async => 'fused';
}

class FakeLocation implements LocationSource {
  FakeLocation({this.permitted = true});

  bool permitted;
  int? batteryLevel = 80;
  int settingsOpened = 0;
  final _controller = StreamController<Fix>.broadcast();

  void emit(
    double lat,
    double lng, {
    double accuracy = 5,
    required int at,
    bool isMocked = false,
    double? speedMps,
    double? heading,
  }) {
    _controller.add(
      Fix(
        GeoPoint(lat, lng),
        accuracy,
        at,
        isMocked: isMocked,
        provider: 'fused',
        speedMps: speedMps,
        heading: heading,
      ),
    );
  }

  @override
  Future<bool> allowed() async => permitted;

  Fix? currentFix;

  @override
  Future<int?> battery() async => batteryLevel;

  @override
  Future<Fix?> current() async => permitted ? currentFix : null;

  @override
  Stream<Fix> fixes({required String title, required String text}) => _controller.stream;

  @override
  Future<bool> openSettings() async {
    settingsOpened += 1;
    return true;
  }

  Future<void> dispose() => _controller.close();
}

class FakeLiveChannel implements LiveChannel {
  final _events = StreamController<LiveEvent>.broadcast();
  final _connection = StreamController<bool>.broadcast();
  @override
  bool connected = false;
  int connectCalls = 0;
  bool disposed = false;

  void emit(LiveEvent event) => _events.add(event);

  void setConnected(bool value) {
    connected = value;
    _connection.add(value);
  }

  @override
  Stream<LiveEvent> get events => _events.stream;

  @override
  Stream<bool> get connection => _connection.stream;

  @override
  void connect() {
    connectCalls += 1;
  }

  @override
  void disconnect() {
    if (connected) setConnected(false);
  }

  @override
  Future<void> dispose() async {
    disposed = true;
    await _events.close();
    await _connection.close();
  }
}

class FakeNavigationLauncher implements NavigationLauncher {
  final List<String> calls = [];
  bool result = true;

  @override
  Future<bool> openGoogle(GeoPoint point) async {
    calls.add('google:${point.lat},${point.lng}');
    return result;
  }

  @override
  Future<bool> openWaze(GeoPoint point) async {
    calls.add('waze:${point.lat},${point.lng}');
    return result;
  }

  @override
  Future<bool> openDial(String phone) async {
    calls.add('dial:$phone');
    return result;
  }
}

class FakePhotoSource implements PhotoSource {
  PickedPhoto? photo;
  PickedPhoto? cameraPhoto;
  PickedPhoto? galleryPhoto;
  PickedPhoto? lostPhoto;
  int takeCalls = 0;
  int galleryCalls = 0;
  int recoverCalls = 0;

  @override
  Future<PickedPhoto?> takePhoto() async {
    takeCalls += 1;
    return cameraPhoto ?? photo;
  }

  @override
  Future<PickedPhoto?> pickFromGallery() async {
    galleryCalls += 1;
    return galleryPhoto ?? photo;
  }

  @override
  Future<PickedPhoto?> retrieveLostPhoto() async {
    recoverCalls += 1;
    return lostPhoto;
  }
}

http.Response jsonResponse(Object body, [int status = 200]) => http.Response.bytes(
  utf8.encode(jsonEncode(body)),
  status,
  headers: {'content-type': 'application/json'},
);

/// Stateful in-memory server for controller and widget tests.
class FakeRecorder implements VoiceRecorder {
  bool permitted = true;
  int starts = 0;
  int cancels = 0;
  VoiceClip? clip = VoiceClip(
    // An MP4 header is enough for the server to recognise the sound.
    bytes: Uint8List.fromList([0, 0, 0, 24, 102, 116, 121, 112, 77, 52, 65, 32, 1, 2, 3, 4]),
    durationMs: 4200,
  );

  @override
  Future<bool> allowed() async => permitted;

  @override
  Future<void> start() async => starts += 1;

  @override
  Future<VoiceClip?> stop() async => clip;

  @override
  Future<void> cancel() async => cancels += 1;

  @override
  Future<void> dispose() async {}
}

class FakePlayer implements VoicePlayer {
  final positionEvents = StreamController<Duration>.broadcast(sync: true);
  final completionEvents = StreamController<void>.broadcast(sync: true);
  final List<String> calls = [];

  @override
  Stream<Duration> get positions => positionEvents.stream;

  @override
  Stream<void> get completions => completionEvents.stream;

  @override
  Future<void> play(String id, Uint8List bytes, String mime) async => calls.add('play:$id');

  @override
  Future<void> pause() async => calls.add('pause');

  @override
  Future<void> resume() async => calls.add('resume');

  @override
  Future<void> stop() async {}

  @override
  Future<void> dispose() async {}
}

class FakeCompany {
  const FakeCompany(this.token, this.courierId, this.business);

  final String token;
  final String courierId;
  final String business;
}

class FakeBackend {
  /// Activation code to company.
  final Map<String, FakeCompany> companies = {
    'ROTA2026': const FakeCompany('device-token', 'c1', 'Ciclo Centro'),
    'SUL20261': const FakeCompany('south-token', 'c2', 'Rota Sul'),
  };

  /// Token to the reason the company refuses it: revoked, suspended or pending_approval.
  final Map<String, String> standing = {};
  String? codeError;
  bool mockBlocked = false;

  static Map<String, dynamic> emptyHome(FakeCompany company) => {
    'business': company.business,
    'courier': {
      'id': company.courierId,
      'name': 'Rui Alves',
      'firstName': 'Rui',
      'phone': '21999990000',
      'vehicle': 'van',
      'state': 'active',
      'sharing': true,
      'sharingChangedAt': 1700000000000,
    },
    'orders': const <Object>[],
    'stats': {'deliveries': 0, 'avgMinutes': null, 'distanceM': 0},
  };

  /// Tokens whose server cannot be reached, and their online state.
  final Set<String> unreachable = {};
  bool southSharing = false;
  final List<Uri> historyRequests = [];
  Map<String, List<Map<String, dynamic>>> historyItems = {};
  bool offline = false;
  bool forcePositionsOfflineOnce = false;
  bool rejectIssuePhoto = false;
  bool geocodeFail = false;
  final List<Uri> geocodeRequests = [];
  /// Replaces the default answers of the address search.
  List<Map<String, dynamic>>? geocodeResults;
  bool planFail = false;
  bool riskFail = false;
  List<Map<String, dynamic>> riskLayer = [];
  final List<Map<String, dynamic>> detours = [];
  final List<Map<String, dynamic>> riskRequests = [];
  Map<String, dynamic> riskJson = sampleRisk();

  static Map<String, dynamic> _riskOption(List<List<double>> coordinates, int seconds, int metres, double score) => {
    'geometry': {'type': 'LineString', 'coordinates': coordinates},
    'distance_m': metres,
    'duration_s': seconds,
    'duration_traffic_s': seconds,
    'eta': 0,
    'risk_score_max': score,
    'risk_exposure_m': score > 0.6 ? 620 : 80,
  };

  static Map<String, dynamic> _riskZone(String id, String band, double score, double lng, double lat) => {
    'id': id,
    'name': id,
    'score': score,
    'band': band,
    'demo': false,
    'geometry': {
      'type': 'MultiPolygon',
      'coordinates': [
        [
          [
            [lng, lat],
            [lng + 0.0016, lat],
            [lng + 0.0016, lat + 0.0012],
            [lng, lat + 0.0012],
            [lng, lat],
          ],
        ],
      ],
    },
    'crossed_by': ['fast'],
  };

  /// Test fixture in the shape of docs/risk-api.md.
  static Map<String, dynamic> sampleRisk({bool critical = false}) => {
    'audit_key': 'ra_test',
    'engine': 'graphhopper',
    'degraded': false,
    'safe': _riskOption(
      [
        [-43.218, -22.901],
        [-43.2178, -22.9042],
        [-43.2142, -22.9046],
        [-43.213, -22.903],
      ],
      1080,
      5300,
      0.44,
    ),
    'fast': _riskOption(
      [
        [-43.218, -22.901],
        [-43.216, -22.9015],
        [-43.213, -22.903],
      ],
      840,
      4200,
      0.78,
    ),
    'delta': {'distance_m': 1100, 'duration_s': 240},
    'traffic': {'source': 'hourly_model', 'factor': 1.2, 'label': 'estimate by time of day'},
    'zones': [
      _riskZone('high', 'high', 0.78, -43.2166, -22.9022),
      _riskZone('attention', 'attention', 0.44, -43.2175, -22.9058),
      if (critical) _riskZone('critical', 'critical', 0.93, -43.2136, -22.9036),
    ],
    'destino_em_zona_critica': critical,
    'requires_approval': critical,
    'safe_pickup_suggestion': critical ? {'lat': -22.9042, 'lng': -43.2150} : null,
    'stops_in_critical': critical ? [1] : [],
    'warnings': critical ? ['stop_access_through_risk'] : [],
    'coverage': 'full',
    'label': 'safe',
    'sources': {
      'lastSyncAt': 1700000100000,
      'live': [
        {'id': 'fogocruzado', 'status': 'ok', 'truncated': false},
      ],
      'liveAreas': ['RJ'],
      'watchesRoute': true,
      'historyOnlyStops': false,
      'baseline': {
        'periodFrom': '2025-12',
        'periodTo': '2026-11',
        'limitsYear': '2019',
      },
    },
    'speed_cameras': {'items': [], 'collectedAt': '2026-12-23'},
  };
  String podPin = '4271';
  bool sharing = true;
  bool unauthorized = false;
  Map<String, dynamic>? planJson;
  Map<String, dynamic>? proposalJson;

  /// Error code returned to the next answer of a proposal.
  String? proposalError;
  final List<({String path, Map<String, dynamic> body})> answers = [];

  static Map<String, dynamic> routeProposalJson({String id = 'prop-1'}) => {
    'id': id,
    'kind': 'add_order',
    'status': 'pending',
    'expiresAt': 1700000800000,
    'proposedByName': 'Dana',
    'summary': {
      'orderLabel': 'RN-0007',
      'outcome': null,
      'stops': [
        {'kind': 'dropoff', 'label': 'RN-0001', 'change': null},
        {'kind': 'pickup', 'label': 'RN-0007', 'change': 'added'},
      ],
      'removed': <Object>[],
      'distanceDeltaM': 1800,
      'durationDeltaS': 420,
      'estimate': 'streets',
    },
  };
  List<Map<String, dynamic>> orders = [sampleOrder()];
  final List<Map<String, dynamic>> shiftMessages = [];
  final Map<String, List<Map<String, dynamic>>> orderMessages = {};
  final List<http.Request> requests = [];
  final List<Map<String, dynamic>> mutations = [];
  final List<Map<String, dynamic>> positionBatches = [];
  int _messageCounter = 0;
  int _actionCounter = 0;

  static Map<String, dynamic> sampleOrder({
    String id = 'o1',
    String label = 'R-2044',
    String status = 'assigned',
    String labelCode = 'RN1-2044-0A1B2C3D',
  }) => {
    'id': id,
    'label': label,
    'status': status,
    'customer': 'Caio Resende',
    'customerPhone': '21988887777',
    'address': 'R. Beira-Rio, 310',
    'note': 'Carga frágil: manter em pé',
    'store': {'name': 'CD Botafogo', 'lat': -22.901, 'lng': -43.218},
    'dest': {'lat': -22.903, 'lng': -43.213},
    'route': [
      {'lat': -22.901, 'lng': -43.218},
      {'lat': -22.9015, 'lng': -43.216},
      {'lat': -22.903, 'lng': -43.213},
    ],
    'dueAt': 1800000000000,
    'pickedUpAt': null,
    'attemptsLeft': 3,
    'labelCode': labelCode,
  };

  /// A label exactly as the server builds it (src/services/zpl.ts).
  static Map<String, dynamic> sampleLabel() =>
      jsonDecode(File('test/fixtures/label-100x150.json').readAsStringSync())
          as Map<String, dynamic>;

  static Map<String, dynamic> assignedPlanJson({
    String id = 'plan-1',
    String name = 'Rota Centro',
    String status = 'assigned',
    int? acknowledgedAt,
  }) => {
    'id': id,
    'name': name,
    'status': status,
    'assignedAt': 1700000000000,
    'acknowledgedAt': acknowledgedAt,
    'distanceM': 4200,
    'durationS': 900,
    'source': 'osrm',
    'geometry': {
      'type': 'LineString',
      'coordinates': [
        [-43.218, -22.901],
        [-43.216, -22.9015],
        [-43.213, -22.903],
      ],
    },
    'stops': [
      {
        'id': 's-start',
        'seq': 1,
        'type': 'start',
        'label': 'Ponto A',
        'lat': -22.901,
        'lng': -43.218,
        'eta': 1700000000000,
        'serviceStart': 1700000000000,
        'waitMs': 0,
        'serviceMinutes': 0,
        'feasible': true,
        'reason': '',
      },
      {
        'id': 's-pickup',
        'seq': 2,
        'type': 'pickup',
        'label': 'CD Botafogo',
        'lat': -22.901,
        'lng': -43.218,
        'orderId': 'o1',
        'eta': 1700000060000,
        'serviceStart': 1700000060000,
        'waitMs': 0,
        'serviceMinutes': 3,
        'feasible': true,
        'reason': '',
      },
      {
        'id': 's-dropoff',
        'seq': 3,
        'type': 'dropoff',
        'label': 'R-2044 · Caio Resende',
        'lat': -22.903,
        'lng': -43.213,
        'orderId': 'o1',
        'eta': 1700000900000,
        'serviceStart': 1700000900000,
        'waitMs': 0,
        'serviceMinutes': 3,
        'feasible': true,
        'reason': '',
      },
      {
        'id': 's-end',
        'seq': 4,
        'type': 'end',
        'label': 'Retorno ao início',
        'lat': -22.901,
        'lng': -43.218,
        'eta': 1700001200000,
        'serviceStart': 1700001200000,
        'waitMs': 0,
        'serviceMinutes': 0,
        'feasible': true,
        'reason': '',
      },
    ],
  };

  static Map<String, dynamic> planResultJson() => {
    'departureAt': 1700000000000,
    'source': 'osrm',
    'geometrySource': 'osrm',
    'distanceM': 5200,
    'durationS': 1320,
    'travelDurationS': 1180,
    'feasible': true,
    'infeasibleReason': '',
    'geometry': {
      'type': 'LineString',
      'coordinates': [
        [-43.218, -22.901],
        [-43.216, -22.9015],
        [-43.213, -22.903],
      ],
    },
    'stops': [
      {
        'order': 1,
        'type': 'start',
        'id': 'start',
        'label': 'Ponto A',
        'lat': -22.901,
        'lng': -43.218,
        'serviceMinutes': 0,
        'eta': 1700000000000,
        'serviceStart': 1700000000000,
        'waitMs': 0,
        'marginMin': null,
        'feasible': true,
        'reason': '',
        'legDistanceM': 0,
        'legDurationS': 0,
      },
      {
        'order': 2,
        'type': 'pickup',
        'id': 'pickup:pair-1',
        'label': 'Av. Rio Branco, 100',
        'lat': -22.9045,
        'lng': -43.1772,
        'pairId': 'pair-1',
        'serviceMinutes': 3,
        'eta': 1700000600000,
        'serviceStart': 1700000600000,
        'waitMs': 0,
        'marginMin': null,
        'feasible': true,
        'reason': '',
        'legDistanceM': 1200,
        'legDurationS': 300,
      },
      {
        'order': 3,
        'type': 'dropoff',
        'id': 'dropoff:pair-1',
        'label': 'Av. Atlântica, 2000',
        'lat': -22.967,
        'lng': -43.179,
        'pairId': 'pair-1',
        'dueBy': 1700002100000,
        'serviceMinutes': 3,
        'eta': 1700001200000,
        'serviceStart': 1700001200000,
        'waitMs': 0,
        'marginMin': 15,
        'feasible': true,
        'reason': '',
        'legDistanceM': 3900,
        'legDurationS': 950,
      },
      {
        'order': 4,
        'type': 'end',
        'id': 'end',
        'label': 'Retorno ao início',
        'lat': -22.901,
        'lng': -43.218,
        'serviceMinutes': 0,
        'eta': 1700001800000,
        'serviceStart': 1700001800000,
        'waitMs': 0,
        'marginMin': null,
        'feasible': true,
        'reason': '',
        'legDistanceM': 2000,
        'legDurationS': 500,
      },
    ],
  };

  http.Client get client => MockClient((request) async {
    requests.add(request);
    if (offline) throw http.ClientException('offline');
    final path = request.url.path;
    final method = request.method;
    final body = request.body.isEmpty
        ? <String, dynamic>{}
        : jsonDecode(request.body) as Map<String, dynamic>;

    if (method != 'GET' && path.startsWith('/api/courier/')) {
      final mutation = {
        'method': method,
        'path': path,
        'body': body,
        'mutationId': request.headers['x-client-mutation-id'],
        'authorization': request.headers['authorization'],
        'device': request.headers['x-device-id'],
      };
      mutations.add(mutation);
    }

    if (path.startsWith('/api/pair/')) {
      final company = companies[path.substring('/api/pair/'.length)];
      if (company == null) return jsonResponse({'error': 'invalid_pairing'}, 404);
      return jsonResponse({
        'valid': true,
        'business': company.business,
        'courierName': 'Rui Alves',
        'expiresAt': 1800000000000,
      });
    }
    if (path == '/api/courier/enroll') {
      final company = companies[body['invite']];
      if (codeError != null) return jsonResponse({'error': codeError!}, 400);
      if (company == null || body['consent'] != true) {
        return jsonResponse({'error': 'invalid_invite'}, 400);
      }
      return jsonResponse({
        'token': company.token,
        'courierId': company.courierId,
        'courierName': 'Rui Alves',
        'business': company.business,
        'state': standing[company.token] == 'pending_approval' ? 'pending' : 'active',
      }, 201);
    }
    final bearer = request.headers['authorization']?.replaceFirst('Bearer ', '');
    final company = companies.values.where((c) => c.token == bearer).firstOrNull;
    if (unreachable.contains(bearer)) throw http.ClientException('unreachable');
    if (unauthorized || company == null) {
      return jsonResponse({'error': 'unauthenticated'}, 401);
    }
    final refused = standing[company.token];
    if (refused != null) {
      return jsonResponse({'error': refused}, refused == 'revoked' ? 401 : 403);
    }
    if (mockBlocked && path.endsWith('/pod')) return jsonResponse({'error': 'mock_gps'}, 409);
    if (path == '/api/courier/history') {
      historyRequests.add(request.url);
      return jsonResponse(historyFor(company, request.url.queryParameters));
    }
    if (path.endsWith('/audio') && method == 'GET') {
      return http.Response.bytes([0, 1, 2, 3], 200, headers: {'content-type': 'audio/mp4'});
    }
    if (company.token != 'device-token') {
      // The second company has its own, empty, operation.
      if (path == '/api/courier/me') {
        final home = emptyHome(company);
        (home['courier'] as Map<String, dynamic>)['sharing'] = southSharing;
        return jsonResponse(home);
      }
      if (path == '/api/courier/sharing') {
        southSharing = body['sharing'] as bool;
        return jsonResponse({'ok': true});
      }
      if (path == '/api/courier/route') return jsonResponse({'plan': null});
    }
    if (path == '/api/courier/detours') {
      final repeated = detours.any((d) => d['clientId'] == body['clientId']);
      if (!repeated) detours.add(body);
      return jsonResponse({'ok': true, 'duplicate': repeated}, repeated ? 200 : 201);
    }
    if (path == '/api/courier/risk/zones') {
      return jsonResponse({'generatedAt': 0, 'zones': riskLayer});
    }
    if (path == '/api/courier/routes/risk') {
      riskRequests.add(body);
      if (riskFail) return jsonResponse({'error': 'routing_unavailable'}, 502);
      return jsonResponse(riskJson);
    }
    if (path == '/api/courier/me') {
      return jsonResponse({
        'business': 'Ciclo Centro',
        'courier': {
          'id': 'c1',
          'name': 'Rui Alves',
          'firstName': 'Rui',
          'phone': '21999990000',
          'vehicle': 'moto',
          'state': 'active',
          'sharing': sharing,
          'sharingChangedAt': 1700000000000,
          'battery': 81,
          'lastSeenAt': null,
          'position': null,
          'consentedAt': 1700000000000,
        },
        'orders': orders,
        'stats': {'deliveries': 2, 'avgMinutes': 24, 'distanceM': 8200},
      });
    }
    if (path == '/api/courier/route') {
      return jsonResponse({'plan': planJson, 'proposal': proposalJson});
    }
    if (path.startsWith('/api/courier/route/proposals/')) {
      answers.add((path: path, body: body));
      final error = proposalError;
      proposalJson = null;
      if (error != null) return jsonResponse({'error': error}, 409);
      return jsonResponse({'ok': true});
    }
    if (path == '/api/courier/route/ack') {
      if (planJson != null && planJson!['id'] == body['planId']) {
        planJson = {
          ...planJson!,
          'status': 'acknowledged',
          'acknowledgedAt': 1700000500000,
        };
      }
      return jsonResponse({'ok': true});
    }
    if (path == '/api/courier/sharing') {
      sharing = body['sharing'] as bool? ?? sharing;
      return jsonResponse({'ok': true});
    }
    if (path == '/api/courier/leave') {
      return jsonResponse({'ok': true});
    }
    if (path == '/api/courier/positions') {
      if (forcePositionsOfflineOnce) {
        forcePositionsOfflineOnce = false;
        throw http.ClientException('connection dropped after upload');
      }
      if (!sharing) return jsonResponse({'error': 'sharing_paused'}, 409);
      positionBatches.add({
        ...body,
        'mutationId': request.headers['x-client-mutation-id'],
      });
      final points = body['points'] as List<dynamic>? ?? const [];
      return jsonResponse({
        'accepted': points.length,
        'duplicates': 0,
        'ignored': 0,
      });
    }
    if (path == '/api/courier/route/plan') {
      if (planFail) return jsonResponse({'error': 'geocode_failed'}, 502);
      return jsonResponse(planResultJson());
    }
    if (path == '/api/courier/cep') {
      return request.url.queryParameters['cep'] == '21745680'
          ? jsonResponse({
              'cep': '21745680',
              'street': 'Rua Cleudes da Silva',
              'district': 'Jardim Sulacap',
              'city': 'Rio de Janeiro',
              'uf': 'RJ',
            })
          : jsonResponse({'error': 'cep_not_found'}, 404);
    }
    if (path == '/api/courier/geocode/reverse') return jsonResponse({'results': []});
    if (path == '/api/courier/geocode') {
      geocodeRequests.add(request.url);
      if (geocodeFail) return jsonResponse({'error': 'geocode_failed'}, 502);
      if (geocodeResults != null) return jsonResponse({'results': geocodeResults});
      return jsonResponse({
        'results': [
          {
            'label': 'Avenida Rio Branco, 100, Rio de Janeiro',
            'address': 'Avenida Rio Branco, 100',
            'lat': -22.9045,
            'lng': -43.1772,
          },
          {
            'label': 'Avenida Atlântica, 2000, Rio de Janeiro',
            'address': 'Avenida Atlântica, 2000',
            'lat': -22.967,
            'lng': -43.179,
          },
        ],
      });
    }
    if (path == '/api/courier/messages' && method == 'GET') {
      return jsonResponse({'messages': shiftMessages, 'unread': 0});
    }
    if (path == '/api/courier/messages' && method == 'POST') {
      _messageCounter += 1;
      final message = {
        'id': 'm$_messageCounter',
        'orderId': null,
        'courierId': 'c1',
        'sender': 'courier',
        'body': body['body'] ?? '',
        if (body['audio'] != null) ...{
          'kind': 'audio',
          'durationMs': body['durationMs'],
          'audioType': 'audio/mp4',
        },
        'at': 1700000100000 + _messageCounter,
      };
      shiftMessages.add(message);
      return jsonResponse({'message': message}, 201);
    }
    if (method == 'GET' && path.startsWith('/api/courier/orders/') && path.endsWith('/label')) {
      return jsonResponse({
        'labels': [sampleLabel()],
      });
    }
    if (path == '/api/courier/messages/read') return jsonResponse({'marked': 0});
    final orderMessageMatch = RegExp(r'^/api/courier/orders/([^/]+)/messages$').firstMatch(path);
    if (orderMessageMatch != null) {
      final orderId = orderMessageMatch.group(1)!;
      if (method == 'GET') {
        return jsonResponse({
          'messages': orderMessages[orderId] ?? const <Map<String, dynamic>>[],
          'unread': 0,
        });
      }
      _messageCounter += 1;
      final message = {
        'id': 'om$_messageCounter',
        'orderId': orderId,
        'courierId': 'c1',
        'sender': 'courier',
        'body': body['body'],
        'at': 1700000100000 + _messageCounter,
      };
      orderMessages.putIfAbsent(orderId, () => []).add(message);
      return jsonResponse({'message': message}, 201);
    }
    if (path.endsWith('/messages/read')) return jsonResponse({'marked': 0});
    final orderMatch = RegExp(r'^/api/courier/orders/([^/]+)/([a-z-]+)$').firstMatch(path);
    if (orderMatch != null && method == 'POST') {
      final orderId = orderMatch.group(1)!;
      final action = orderMatch.group(2)!;
      final index = orders.indexWhere((o) => o['id'] == orderId);
      if (index < 0) return jsonResponse({'error': 'not_found'}, 404);
      final order = Map<String, dynamic>.from(orders[index]);
      switch (action) {
        case 'en-route-pickup':
          order['status'] = 'en_route_pickup';
          orders[index] = order;
          return jsonResponse({'ok': true});
        case 'pickup':
          order['status'] = 'picked_up';
          order['pickedUpAt'] = 1700000100000;
          orders[index] = order;
          return jsonResponse({'ok': true});
        case 'en-route-dropoff':
          order['status'] = 'en_route_dropoff';
          orders[index] = order;
          return jsonResponse({'ok': true});
        case 'arrive':
          order['status'] = 'arrived';
          orders[index] = order;
          return jsonResponse({'ok': true});
        case 'pod':
          if (body['pin'] != podPin) {
            return jsonResponse({'error': 'wrong_pin', 'attemptsLeft': 2}, 422);
          }
          _actionCounter += 1;
          orders.removeAt(index);
          return jsonResponse({'ok': true, 'id': 'pod-$_actionCounter'});
        case 'issue':
          if (rejectIssuePhoto && body['photo'] != null) {
            return jsonResponse({'error': 'invalid_photo'}, 415);
          }
          _actionCounter += 1;
          return jsonResponse({'ok': true, 'id': 'occ-$_actionCounter'});
        case 'fail':
          orders.removeAt(index);
          return jsonResponse({'ok': true});
        default:
          return jsonResponse({'error': 'not_found'}, 404);
      }
    }
    return jsonResponse({'error': 'not_found'}, 404);
  });

  Map<String, dynamic> historyFor(FakeCompany company, Map<String, String> query) {
    final all = historyItems[company.token] ?? const <Map<String, dynamic>>[];
    final from = int.parse(query['from'] ?? '0');
    final inPeriod = all.where((item) => (item['at'] as int) >= from).toList();
    final status = query['status'] ?? 'all';
    Map<String, int> totals(List<Map<String, dynamic>> items) => {
      'pickups': items.where((i) => i['type'] == 'pickup').length,
      'delivered': items.where((i) => i['type'] == 'delivered').length,
      'failed': items.where((i) => i['type'] == 'failed').length,
    };
    return {
      'business': company.business,
      'items': [
        for (final item in inPeriod)
          if (status == 'all' || item['type'] == status) item,
      ],
      'nextCursor': null,
      'totals': totals(inPeriod),
      'company': totals(inPeriod),
    };
  }

  static Map<String, dynamic> historyItem(String id, String type, int at, {bool offSite = false}) => {
    'id': id,
    'type': type,
    'at': at,
    'orderId': 'o-$id',
    'label': 'RN-$id',
    'place': 'CD Botafogo',
    'address': 'R. Beira-Rio, 310',
    'offSite': offSite,
    'reason': type == 'failed' ? 'Destinatário ausente' : '',
  };

  Map<String, dynamic> lastMutation(String pathSuffix) =>
      mutations.lastWhere((m) => (m['path'] as String).endsWith(pathSuffix));
}

class Harness {
  Harness({
    this.token = 'device-token',
    bool online = true,
    bool permittedLocation = true,
  }) : backend = FakeBackend() {
    backend.offline = !online;
    location = FakeLocation(permitted: permittedLocation);
  }

  final FakeBackend backend;
  final String? token;
  late final MemoryLocalStore store;
  late final MemorySecrets secrets;
  late final FakeLocation location;
  late final FakeLiveChannel live;
  late final FakeNavigationLauncher launcher;
  late final FakePhotoSource photos;
  late final FakeRecorder recorder;
  late final FakePlayer player;
  late final PrefsStore prefs;
  late final AppSettingsController settings;
  late final CourierApi api;
  late final CourierController controller;
  late final PlannerController planner;

  Future<void> init({
    String language = 'en',
    String theme = 'light',
    bool pollingEnabled = false,
    double geofenceRadiusM = 80,
    List<Map<String, dynamic>>? initialCacheEvents,
    bool onboarded = true,
  }) async {
    SharedPreferences.setMockInitialValues({
      'rotanow.language': language,
      'rotanow.theme': theme,
      'rotanow.server': 'http://test.local',
      if (onboarded) 'rotanow.onboarded': true,
    });
    store = MemoryLocalStore();
    secrets = MemorySecrets();
    if (token != null) secrets.values['rotanow.device_token'] = token!;
    live = FakeLiveChannel();
    launcher = FakeNavigationLauncher();
    photos = FakePhotoSource();
    recorder = FakeRecorder();
    player = FakePlayer();
    prefs = await PrefsStore.open();
    settings = AppSettingsController(prefs);
    api = CourierApi(baseUrl: 'http://test.local', client: backend.client);
    int counter = 0;
    controller = CourierController(
      api: api,
      store: store,
      secrets: secrets,
      deviceInfo: const FakeDeviceInfo(),
      prefs: prefs,
      location: location,
      live: live,
      photoSource: photos,
      // Another isolate never answers under the widget tester's clock.
      photoProcessor: (bytes) async => processPhoto(bytes),
      recorder: recorder,
      player: player,
      launcher: launcher,
      clock: () => 1700000200000,
      newId: () => 'id-${++counter}',
      pollingEnabled: pollingEnabled,
      geofenceRadiusM: geofenceRadiusM,
    );
    planner = PlannerController(
      api: api,
      now: () => 1700000000000,
      newId: (prefix) => '$prefix-${++counter}',
    );
    if (initialCacheEvents != null) {
      for (final event in initialCacheEvents) {
        await store.addEvent(LocalEvent.fromRow(event));
      }
    }
  }

  Future<void> dispose() async {
    controller.dispose();
    await location.dispose();
  }
}

Uint8List tinyPng() => Uint8List.fromList(
  base64Decode(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  ),
);
