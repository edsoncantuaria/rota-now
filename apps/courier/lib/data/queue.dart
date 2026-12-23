import 'dart:async';
import 'dart:math' as math;

import 'package:uuid/uuid.dart';

import 'api.dart';
import 'local_store.dart';

class SyncReport {
  SyncReport({
    this.sentActions = 0,
    this.sentPositions = 0,
    this.droppedPositions = 0,
    this.failed = const [],
    this.pending = 0,
    this.offline = false,
    this.unauthorized = false,
    this.code,
    this.changed = false,
  });

  int sentActions;
  int sentPositions;
  int droppedPositions;
  List<PendingAction> failed;
  int pending;
  bool offline;
  bool unauthorized;
  bool changed;

  /// Why the server refused this credential (revoked, suspended, pending_approval, ...).
  String? code;
}

/// Offline-first, idempotent queue: positions and actions share one SQLite store.
class OfflineQueue {
  OfflineQueue({
    required this.store,
    required this.api,
    int Function()? now,
    String Function()? newId,
    this.positionBatchSize = 50,
  }) : _now = now ?? (() => DateTime.now().millisecondsSinceEpoch),
       _newId = newId ?? (() => const Uuid().v4());

  final LocalStore store;
  final CourierApi api;
  final int positionBatchSize;
  final int Function() _now;
  final String Function() _newId;
  Future<void> _lock = Future<void>.value();

  static const _blockedCodes = {'suspended', 'pending_approval'};

  /// Runs while no sync is in progress, so a company switch never mixes queues.
  Future<T> exclusive<T>(Future<T> Function() task) {
    final result = _lock.then((_) => task());
    _lock = result.then<void>((_) {}, onError: (_) {});
    return result;
  }

  Future<String> enqueueAction({
    required String kind,
    required String method,
    required String path,
    Map<String, dynamic>? body,
    String? orderId,
    required String label,
  }) async {
    final id = _newId();
    await store.enqueueAction(
      PendingAction(
        clientMutationId: id,
        kind: kind,
        method: method,
        path: path,
        body: body == null ? null : {...body, 'clientMutationId': id},
        createdAt: _now(),
        attempts: 0,
        status: 'pending',
        orderId: orderId,
        label: label,
      ),
    );
    return id;
  }

  Future<String> enqueuePosition({
    required double lat,
    required double lng,
    double? accuracy,
    required int at,
    bool isMocked = false,
    String provider = '',
    double? speedMps,
    double? heading,
  }) async {
    final id = _newId();
    await store.enqueuePosition(
      PendingPosition(
        id: id,
        lat: lat,
        lng: lng,
        accuracy: accuracy,
        at: at,
        createdAt: _now(),
        isMocked: isMocked,
        provider: provider,
        speedMps: speedMps,
        heading: heading,
      ),
    );
    return id;
  }

  Future<int> pendingCount() async {
    final actions = await store.actionsByStatus('pending');
    final positions = await store.countPositions();
    return actions.length + positions;
  }

  Future<int> pendingActionCount() async => (await store.actionsByStatus('pending')).length;

  Future<int> pendingPositionCount() => store.countPositions();

  Future<List<PendingAction>> pendingActions() => store.actionsByStatus('pending');

  Future<List<PendingAction>> failedActions() => store.actionsByStatus('failed');

  Future<void> dismissFailed(String clientMutationId) => store.deleteAction(clientMutationId);

  Future<void> retryFailed(String clientMutationId) async {
    final action = await store.actionById(clientMutationId);
    if (action == null || action.status != 'failed') return;
    await store.requeueFailedAction(clientMutationId, _newId());
  }

  Future<void> discardPositions() => store.clearPositions();

  /// Sends pending actions in order and then GPS batches. Safe to call repeatedly.
  Future<SyncReport> sync({int? battery}) => exclusive(() async {
    final report = SyncReport(pending: await pendingCount());
    if (api.token == null) return report;

    final actions = await store.actionsByStatus('pending');
    for (final action in actions) {
      try {
        await api.sendRaw(
          action.method,
          action.path,
          action.body,
          clientMutationId: action.clientMutationId,
          // Voice messages are large uploads on a phone connection.
          wait: action.body?['audio'] == null ? null : const Duration(seconds: 60),
        );
        await store.deleteAction(action.clientMutationId);
        report.sentActions += 1;
        report.changed = true;
      } on ApiException catch (failure) {
        if (failure.offline) {
          report.offline = true;
          break;
        }
        if (failure.status == 401) {
          report.unauthorized = true;
          report.code = failure.code;
          break;
        }
        if (_blockedCodes.contains(failure.code)) {
          report.code = failure.code;
          break;
        }
        if (failure.status == 408 || failure.status == 429 || failure.status >= 500) {
          await store.updateActionAttempts(action.clientMutationId, action.attempts + 1);
          report.offline = false;
          break;
        }
        await store.markActionFailed(
          action.clientMutationId,
          failure.code,
          attemptsLeft: failure.attemptsLeft,
        );
        report.failed = [
          ...report.failed,
          action.copyWith(error: failure.code, attemptsLeft: failure.attemptsLeft),
        ];
        report.changed = true;
      }
    }

    if (report.unauthorized || report.code != null) {
      report.pending = await pendingCount();
      return report;
    }

    var keepGoing = true;
    while (keepGoing) {
      PositionBatch? batch = await store.openBatch();
      if (batch == null) {
        final positions = await store.oldestPositions(positionBatchSize);
        if (positions.isEmpty) break;
        final ids = [for (final point in positions) point.id];
        final mutationId = _newId();
        final body = <String, dynamic>{
          'points': [for (final point in positions) point.toPointJson()],
          if (battery != null) 'battery': battery.clamp(0, 100),
          'clientMutationId': mutationId,
        };
        batch = PositionBatch(
          clientMutationId: mutationId,
          pointIds: ids,
          body: body,
          createdAt: _now(),
        );
        await store.saveBatch(batch);
      }
      final current = batch;
      try {
        await api.sendRaw(
          'POST',
          '/api/courier/positions',
          current.body,
          clientMutationId: current.clientMutationId,
        );
        await store.deleteBatch(current.clientMutationId);
        await store.deletePositions(current.pointIds);
        report.sentPositions += current.pointIds.length;
        report.changed = true;
      } on ApiException catch (failure) {
        if (failure.offline) {
          report.offline = true;
          keepGoing = false;
          break;
        }
        if (failure.status == 401) {
          report.unauthorized = true;
          report.code = failure.code;
          keepGoing = false;
          break;
        }
        if (_blockedCodes.contains(failure.code)) {
          report.code = failure.code;
          keepGoing = false;
          break;
        }
        if (failure.code == 'sharing_paused') {
          // Privacy rule: paused sharing means queued positions must not be uploaded later.
          report.droppedPositions += current.pointIds.length;
          await store.clearPositions();
          report.changed = true;
          keepGoing = false;
          break;
        }
        if (failure.status == 408 || failure.status == 429 || failure.status >= 500) {
          keepGoing = false;
          break;
        }
        // Rejected payload: drop the batch so later positions are not blocked.
        report.droppedPositions += current.pointIds.length;
        await store.deleteBatch(current.clientMutationId);
        await store.deletePositions(current.pointIds);
        report.changed = true;
      }
    }

    report.pending = await pendingCount();
    return report;
  });

  void dispose() {
    // Nothing to tear down: persistence is handled by LocalStore.
  }
}

class ReconnectBackoff {
  ReconnectBackoff({
    this.initial = const Duration(seconds: 1),
    this.factor = 2,
    this.max = const Duration(seconds: 30),
  });

  final Duration initial;
  final double factor;
  final Duration max;
  int _attempt = 0;

  Duration next() {
    final ms = (initial.inMilliseconds * math.pow(factor, _attempt)).round();
    _attempt = math.min(_attempt + 1, 20);
    return Duration(milliseconds: math.min(ms, max.inMilliseconds));
  }

  void reset() => _attempt = 0;

  int get attempt => _attempt;
}
