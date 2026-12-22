import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:ronda_courier/api.dart';
import 'package:ronda_courier/controller.dart';
import 'package:ronda_courier/location.dart';
import 'package:ronda_courier/queue.dart';
import 'package:ronda_courier/storage.dart';

class MemoryQueue implements QueueStorage {
  String? value;

  @override
  Future<String?> read() async => value;

  @override
  Future<void> write(String next) async => value = next;
}

class MemoryTokens implements TokenStore {
  String? token;

  @override
  Future<String?> read() async => token;

  @override
  Future<void> write(String? next) async => token = next;
}

class FakeLocation implements LocationSource {
  FakeLocation({this.permitted = true});

  final bool permitted;
  final controller = StreamController<Fix>.broadcast();

  @override
  Future<bool> allowed() async => permitted;

  @override
  Stream<Fix> fixes({required String title, required String text}) =>
      controller.stream;

  @override
  Future<int?> battery() async => 64;
}

/// The courier side of the server contract, in memory.
class FakeServer {
  bool online = true;
  bool sharing = true;
  String status = 'assigned';
  int attempts = 3;
  final calls = <String>[];
  final received = <Map<String, dynamic>>[];

  Map<String, dynamic> get _order => {
    'id': 'o1',
    'label': 'R-2044',
    'status': status,
    'customer': 'Caio Resende',
    'customerPhone': '21988887777',
    'address': 'R. Beira-Rio, 310',
    'note': 'Arranjo frágil',
    'store': {'name': 'Floricultura Jasmim', 'lat': -22.901, 'lng': -43.218},
    'dest': {'lat': -22.903, 'lng': -43.213},
    'route': [
      {'lat': -22.901, 'lng': -43.218},
      {'lat': -22.903, 'lng': -43.218},
      {'lat': -22.903, 'lng': -43.213},
    ],
    'attemptsLeft': attempts,
  };

  http.Client get client => MockClient((request) async {
    if (!online) throw http.ClientException('offline');
    final path = request.url.path;
    calls.add('${request.method} $path');
    http.Response ok(Object body, [int code = 200]) => http.Response.bytes(
      utf8.encode(jsonEncode(body)),
      code,
      headers: {'content-type': 'application/json'},
    );
    final body = request.body.isEmpty
        ? <String, dynamic>{}
        : jsonDecode(request.body) as Map<String, dynamic>;
    if (path == '/api/city') {
      return ok({
        'origin': {'lat': -22.9, 'lng': -43.22},
        'metersPerUnit': 2.7,
        'grid': {
          'x': [90, 240, 400, 560, 720, 880, 1040, 1200, 1360, 1510],
          'y': [80, 210, 340, 470, 600, 730],
        },
      });
    }
    if (path == '/api/courier/enroll') {
      return body['invite'] == 'ROTA2026'
          ? ok({'token': 'device'}, 201)
          : ok({'error': 'invalid_invite'}, 400);
    }
    if (request.headers['authorization'] != 'Bearer device') {
      return ok({'error': 'unauthenticated'}, 401);
    }
    if (path == '/api/courier/me') {
      return ok({
        'courier': {'firstName': 'Rui', 'sharing': sharing},
        'orders': status == 'delivered' ? <Object>[] : [_order],
        'stats': {'deliveries': 0, 'avgMinutes': null, 'distanceM': 0},
      });
    }
    if (path == '/api/courier/positions') {
      received.addAll(
        (body['points'] as List<dynamic>).cast<Map<String, dynamic>>(),
      );
    }
    if (path == '/api/courier/sharing') sharing = body['sharing'] as bool;
    if (path.endsWith('/pickup')) status = 'picked_up';
    if (path.endsWith('/deliver')) {
      if (body['code'] != '4271') {
        return ok({'error': 'wrong_code', 'attemptsLeft': --attempts}, 422);
      }
      status = 'delivered';
    }
    return ok({'ok': true});
  });
}

CourierController controllerFor(
  FakeServer server, {
  FakeLocation? location,
  MemoryTokens? tokens,
}) => CourierController(
  api: RodekApi('http://rodek.test', client: server.client),
  queue: PointQueue(MemoryQueue()),
  tokens: tokens ?? MemoryTokens(),
  location: location ?? FakeLocation(),
);
