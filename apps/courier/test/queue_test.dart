import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:rotanow_courier/data/api.dart';
import 'package:rotanow_courier/data/local_store.dart';
import 'package:rotanow_courier/data/queue.dart';
import 'package:rotanow_courier/models/models.dart';
import 'package:sqflite_common_ffi/sqflite_ffi.dart';

import 'fakes.dart';

void main() {
  test('position batch retries keep the same clientMutationId and idempotent point ids', () async {
    final ids = <String>['point-1', 'batch-1', 'batch-2', 'batch-3'];
    var idIndex = 0;
    final seenMutationIds = <String>[];
    final seenBodies = <List<dynamic>>[];
    var attempts = 0;
    final api = CourierApi(
      baseUrl: 'http://test.local',
      client: MockClient((request) async {
        expect(request.url.path, '/api/courier/positions');
        attempts += 1;
        seenMutationIds.add(request.headers['x-client-mutation-id']!);
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        seenBodies.add(body['points'] as List<dynamic>);
        if (attempts == 1) throw http.ClientException('connection dropped');
        return jsonResponse({'accepted': 1, 'duplicates': 0, 'ignored': 0});
      }),
    )..token = 'device';
    final store = MemoryLocalStore();
    final queue = OfflineQueue(
      store: store,
      api: api,
      now: () => 1700000000000,
      newId: () => ids[idIndex++],
    );

    await queue.enqueuePosition(lat: -22.9, lng: -43.2, accuracy: 6, at: 1700000000001);
    expect(await queue.pendingCount(), 1);

    final first = await queue.sync(battery: 77);
    expect(first.offline, isTrue);
    expect(first.sentPositions, 0);
    expect(await queue.pendingCount(), 1);
    expect(await store.openBatch(), isNotNull);

    final second = await queue.sync(battery: 77);
    expect(second.sentPositions, 1);
    expect(second.pending, 0);
    expect(attempts, 2);
    expect(seenMutationIds.toSet().length, 1);
    expect(seenBodies[0], seenBodies[1]);
    final point = seenBodies[0].single as Map<String, dynamic>;
    expect(point['id'], 'point-1');
    expect(point['lat'], -22.9);
    expect(point['lng'], -43.2);
    expect(await store.countPositions(), 0);
    expect(await store.openBatch(), isNull);
  });

  test('positions are sent in batches with a new mutation id per batch', () async {
    var idCounter = 0;
    final requests = <Map<String, dynamic>>[];
    final api = CourierApi(
      baseUrl: 'http://test.local',
      client: MockClient((request) async {
        final body = jsonDecode(request.body) as Map<String, dynamic>;
        requests.add({
          'mutationId': request.headers['x-client-mutation-id'],
          'body': body,
        });
        return jsonResponse({'accepted': 2, 'duplicates': 0, 'ignored': 0});
      }),
    )..token = 'device';
    final store = MemoryLocalStore();
    final queue = OfflineQueue(
      store: store,
      api: api,
      now: () => 1700000000000,
      newId: () => 'id-${++idCounter}',
      positionBatchSize: 2,
    );

    for (var i = 0; i < 3; i += 1) {
      await queue.enqueuePosition(lat: -22.9 - i, lng: -43.2, at: 1700000000000 + i);
    }
    expect(await queue.pendingCount(), 3);
    final report = await queue.sync(battery: 55);
    expect(report.sentPositions, 3);
    expect(report.pending, 0);
    expect(requests.length, 2);
    expect((requests[0]['body'] as Map<String, dynamic>)['points'].length, 2);
    expect((requests[0]['body'] as Map<String, dynamic>)['battery'], 55);
    expect((requests[1]['body'] as Map<String, dynamic>)['points'].length, 1);
    expect(requests[0]['mutationId'], isNot(requests[1]['mutationId']));
  });

  test('actions queue persists offline and syncs in order with idempotency headers', () async {
    var idCounter = 0;
    final calls = <Map<String, dynamic>>[];
    var online = false;
    final api = CourierApi(
      baseUrl: 'http://test.local',
      client: MockClient((request) async {
        if (!online) throw http.ClientException('offline');
        if (request.url.path == '/api/courier/me') {
          return jsonResponse({'business': 'B', 'courier': {}, 'orders': [], 'stats': {}});
        }
        if (request.url.path == '/api/courier/route') {
          return jsonResponse({'plan': null});
        }
        calls.add({
          'method': request.method,
          'path': request.url.path,
          'mutationId': request.headers['x-client-mutation-id'],
          'body': request.body.isEmpty ? null : jsonDecode(request.body),
        });
        return jsonResponse({'ok': true}, request.url.path.endsWith('/messages') ? 201 : 200);
      }),
    )..token = 'device';
    final store = MemoryLocalStore();
    final queue = OfflineQueue(
      store: store,
      api: api,
      now: () => 1700000000000,
      newId: () => 'mut-${++idCounter}',
    );

    final pickup = await queue.enqueueAction(
      kind: 'pickup',
      method: 'POST',
      path: '/api/courier/orders/o1/pickup',
      body: const {},
      orderId: 'o1',
      label: 'R-2044',
    );
    final pod = await queue.enqueueAction(
      kind: 'pod',
      method: 'POST',
      path: '/api/courier/orders/o1/pod',
      body: {
        'pin': '4271',
        'receivedBy': 'Maria',
        'photo': 'data:image/jpeg;base64,abcdefghijklmnop',
        'signature': 'data:image/png;base64,abcdefghijklmnop',
        'lat': -22.9,
        'lng': -43.2,
      },
      orderId: 'o1',
      label: 'R-2044',
    );
    final issue = await queue.enqueueAction(
      kind: 'issue',
      method: 'POST',
      path: '/api/courier/orders/o1/issue',
      body: {'reason': 'absent', 'note': 'Ninguém atendeu'},
      orderId: 'o1',
      label: 'R-2044',
    );
    final chat = await queue.enqueueAction(
      kind: 'chat_order',
      method: 'POST',
      path: '/api/courier/orders/o1/messages',
      body: {'body': 'Chegando ao portão'},
      orderId: 'o1',
      label: 'R-2044',
    );
    expect(await queue.pendingCount(), 4);
    expect(
      [await store.actionById(pickup), await store.actionById(pod)],
      everyElement(isNotNull),
    );

    final offlineReport = await queue.sync();
    expect(offlineReport.offline, isTrue);
    expect(offlineReport.pending, 4);
    expect(calls, isEmpty);

    online = true;
    final report = await queue.sync();
    expect(report.sentActions, 4);
    expect(report.failed, isEmpty);
    expect(report.pending, 0);
    expect(calls.map((c) => c['path']), [
      '/api/courier/orders/o1/pickup',
      '/api/courier/orders/o1/pod',
      '/api/courier/orders/o1/issue',
      '/api/courier/orders/o1/messages',
    ]);
    expect(calls.map((c) => c['mutationId']), ['mut-1', 'mut-2', 'mut-3', 'mut-4']);
    expect((calls[1]['body'] as Map<String, dynamic>)['receivedBy'], 'Maria');
    expect((calls[1]['body'] as Map<String, dynamic>)['pin'], '4271');
    expect((calls[2]['body'] as Map<String, dynamic>)['reason'], 'absent');
    expect((calls[3]['body'] as Map<String, dynamic>)['body'], 'Chegando ao portão');
    expect(pod, 'mut-2');
    expect(issue, 'mut-3');
    expect(chat, 'mut-4');
    expect(await queue.pendingActions(), isEmpty);
  });

  test('failed actions are kept for attention and retry uses a fresh mutation id', () async {
    var idCounter = 0;
    var wrongPin = true;
    final mutationIds = <String>[];
    final api = CourierApi(
      baseUrl: 'http://test.local',
      client: MockClient((request) async {
        mutationIds.add(request.headers['x-client-mutation-id']!);
        if (wrongPin) {
          return jsonResponse({'error': 'wrong_pin', 'attemptsLeft': 2}, 422);
        }
        return jsonResponse({'error': 'invalid_state'}, 409);
      }),
    )..token = 'device';
    final store = MemoryLocalStore();
    final queue = OfflineQueue(
      store: store,
      api: api,
      now: () => 1700000000000,
      newId: () => 'action-${++idCounter}',
    );

    final id = await queue.enqueueAction(
      kind: 'pod',
      method: 'POST',
      path: '/api/courier/orders/o1/pod',
      body: {'pin': '0000'},
      orderId: 'o1',
      label: 'R-2044',
    );
    final report = await queue.sync();
    expect(report.failed.length, 1);
    expect(report.failed.single.error, 'wrong_pin');
    expect(report.failed.single.attemptsLeft, 2);
    expect(await queue.pendingCount(), 0);
    expect((await queue.failedActions()).single.clientMutationId, id);

    await queue.retryFailed(id);
    final retried = await queue.failedActions();
    expect(retried, isEmpty);
    final pending = await queue.pendingActions();
    expect(pending.length, 1);
    expect(pending.single.clientMutationId, isNot(id));

    wrongPin = false;
    final second = await queue.sync();
    expect(second.failed.single.error, 'invalid_state');
    expect(mutationIds.toSet().length, 2);

    await queue.dismissFailed(pending.single.clientMutationId);
    expect(await queue.failedActions(), isEmpty);
  });

  test('paused sharing discards queued positions instead of uploading them later', () async {
    var idCounter = 0;
    final api = CourierApi(
      baseUrl: 'http://test.local',
      client: MockClient((request) async {
        return jsonResponse({'error': 'sharing_paused'}, 409);
      }),
    )..token = 'device';
    final store = MemoryLocalStore();
    final queue = OfflineQueue(
      store: store,
      api: api,
      now: () => 1700000000000,
      newId: () => 'id-${++idCounter}',
    );
    await queue.enqueuePosition(lat: -22.9, lng: -43.2, at: 1700000000000);
    final report = await queue.sync();
    expect(report.droppedPositions, 1);
    expect(report.pending, 0);
    expect(await store.countPositions(), 0);
    expect(await store.openBatch(), isNull);

    await queue.enqueuePosition(lat: -22.9, lng: -43.2, at: 1700000000001);
    await queue.discardPositions();
    expect(await queue.pendingCount(), 0);
  });

  test('SQLite store persists queue, batches, cache and events', () async {
    sqfliteFfiInit();
    final store = SqliteLocalStore(
      factory: databaseFactoryFfi,
      databasePath: inMemoryDatabasePath,
    );
    await store.open();
    await store.enqueueAction(
      PendingAction(
        clientMutationId: 'a1',
        kind: 'pickup',
        method: 'POST',
        path: '/api/courier/orders/o1/pickup',
        body: const {},
        createdAt: 1,
        attempts: 0,
        status: 'pending',
        label: 'R-2044',
        orderId: 'o1',
      ),
    );
    await store.enqueuePosition(
      const PendingPosition(
        id: 'p1',
        lat: -22.9,
        lng: -43.2,
        accuracy: 4,
        at: 10,
        createdAt: 11,
      ),
    );
    await store.saveBatch(
      const PositionBatch(
        clientMutationId: 'b1',
        pointIds: ['p1'],
        body: {'points': []},
        createdAt: 12,
      ),
    );
    await store.putCache('home', '{"ok":true}');
    await store.addEvent(
      const LocalEvent(id: 'e1', kind: 'geofence', detail: 'arrived_pickup', at: 20, orderId: 'o1'),
    );

    expect((await store.actionsByStatus('pending')).single.label, 'R-2044');
    expect((await store.oldestPositions(5)).single.id, 'p1');
    expect((await store.openBatch())!.pointIds, ['p1']);
    expect(await store.getCache('home'), '{"ok":true}');
    expect((await store.recentEvents(5)).single.kind, 'geofence');

    await store.markActionFailed('a1', 'wrong_pin', attemptsLeft: 2);
    expect((await store.actionsByStatus('failed')).single.error, 'wrong_pin');
    await store.requeueFailedAction('a1', 'a2');
    expect((await store.actionsByStatus('pending')).single.clientMutationId, 'a2');

    await store.deleteBatch('b1');
    await store.deletePositions(['p1']);
    await store.clearQueue();
    expect(await store.countPositions(), 0);
    expect(await store.actionsByStatus('pending'), isEmpty);
    await store.clearCacheAndEvents();
    expect(await store.getCache('home'), isNull);
    expect(await store.recentEvents(5), isEmpty);
    await store.close();
  });

  test('reconnect backoff doubles up to 30s and resets after hello', () {
    final backoff = ReconnectBackoff();
    final delays = [for (var i = 0; i < 7; i += 1) backoff.next().inSeconds];
    expect(delays, [1, 2, 4, 8, 16, 30, 30]);
    backoff.reset();
    expect(backoff.next().inSeconds, 1);
  });
}
