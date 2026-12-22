import 'dart:convert';

import 'package:flutter/foundation.dart' show visibleForTesting;

import 'package:path/path.dart' as p;
import 'package:sqflite/sqflite.dart';

import '../models/models.dart';

class PendingAction {
  const PendingAction({
    required this.clientMutationId,
    required this.kind,
    required this.method,
    required this.path,
    required this.body,
    required this.createdAt,
    required this.attempts,
    required this.status,
    required this.label,
    this.error,
    this.attemptsLeft,
    this.orderId,
  });

  factory PendingAction.fromRow(Map<String, Object?> row) => PendingAction(
    clientMutationId: row['client_mutation_id'] as String,
    kind: row['kind'] as String,
    method: row['method'] as String,
    path: row['path'] as String,
    body: row['body'] == null
        ? null
        : (jsonDecode(row['body'] as String) as Map<String, dynamic>),
    createdAt: (row['created_at'] as int?) ?? 0,
    attempts: (row['attempts'] as int?) ?? 0,
    status: (row['status'] as String?) ?? 'pending',
    error: row['error'] as String?,
    attemptsLeft: row['attempts_left'] as int?,
    orderId: row['order_id'] as String?,
    label: (row['label'] as String?) ?? '',
  );

  final String clientMutationId;
  final String kind;
  final String method;
  final String path;
  final Map<String, dynamic>? body;
  final int createdAt;
  final int attempts;
  final String status;
  final String? error;
  final int? attemptsLeft;
  final String? orderId;
  final String label;

  bool get pending => status == 'pending';

  PendingAction copyWith({
    String? clientMutationId,
    int? attempts,
    String? status,
    String? error,
    int? attemptsLeft,
  }) => PendingAction(
    clientMutationId: clientMutationId ?? this.clientMutationId,
    kind: kind,
    method: method,
    path: path,
    body: body,
    createdAt: createdAt,
    attempts: attempts ?? this.attempts,
    status: status ?? this.status,
    error: error ?? this.error,
    attemptsLeft: attemptsLeft ?? this.attemptsLeft,
    orderId: orderId,
    label: label,
  );
}

class PendingPosition {
  const PendingPosition({
    required this.id,
    required this.lat,
    required this.lng,
    required this.at,
    required this.createdAt,
    this.accuracy,
    this.isMocked = false,
    this.provider = '',
    this.speedMps,
    this.heading,
  });

  factory PendingPosition.fromRow(Map<String, Object?> row) => PendingPosition(
    id: row['id'] as String,
    lat: (row['lat'] as num).toDouble(),
    lng: (row['lng'] as num).toDouble(),
    accuracy: (row['accuracy'] as num?)?.toDouble(),
    at: (row['at'] as int?) ?? 0,
    createdAt: (row['created_at'] as int?) ?? 0,
    isMocked: row['is_mocked'] == 1,
    provider: (row['provider'] as String?) ?? '',
    speedMps: (row['speed_mps'] as num?)?.toDouble(),
    heading: (row['heading'] as num?)?.toDouble(),
  );

  final String id;
  final double lat;
  final double lng;
  final double? accuracy;
  final int at;
  final int createdAt;
  final bool isMocked;
  final String provider;
  final double? speedMps;
  final double? heading;

  Map<String, dynamic> toPointJson() => {
    'id': id,
    'lat': lat,
    'lng': lng,
    if (accuracy != null) 'accuracy': accuracy!.clamp(0, 5000),
    'at': at,
    'isMocked': isMocked,
    if (accuracy != null) 'accuracyM': accuracy!.clamp(0, 100000),
    if (provider.isNotEmpty) 'provider': provider,
    'speedMps': ?speedMps,
    'heading': ?heading,
  };
}

class PositionBatch {
  const PositionBatch({
    required this.clientMutationId,
    required this.pointIds,
    required this.body,
    required this.createdAt,
  });

  factory PositionBatch.fromRow(Map<String, Object?> row) => PositionBatch(
    clientMutationId: row['client_mutation_id'] as String,
    pointIds: (jsonDecode(row['point_ids'] as String) as List<dynamic>).cast<String>(),
    body: jsonDecode(row['body'] as String) as Map<String, dynamic>,
    createdAt: (row['created_at'] as int?) ?? 0,
  );

  final String clientMutationId;
  final List<String> pointIds;
  final Map<String, dynamic> body;
  final int createdAt;
}

/// Local SQLite-backed state: idempotent offline queue, position batches, cache and events.
abstract class LocalStore {
  Future<void> open();

  Future<void> close();

  /// Switches to the data of one company; nothing is shared between scopes.
  Future<void> useScope(String scope);

  /// Erases the data of one company. The scope must not be the open one.
  Future<void> deleteScope(String scope);

  Future<void> enqueueAction(PendingAction action);

  Future<List<PendingAction>> actionsByStatus(String status);

  Future<PendingAction?> actionById(String clientMutationId);

  Future<void> updateActionAttempts(String clientMutationId, int attempts);

  Future<void> markActionFailed(
    String clientMutationId,
    String error, {
    int? attemptsLeft,
  });

  Future<void> deleteAction(String clientMutationId);

  Future<void> requeueFailedAction(String oldId, String newId);

  Future<void> enqueuePosition(PendingPosition position);

  Future<int> countPositions();

  Future<List<PendingPosition>> oldestPositions(int limit);

  Future<void> deletePositions(List<String> ids);

  Future<void> clearPositions();

  Future<PositionBatch?> openBatch();

  Future<void> saveBatch(PositionBatch batch);

  Future<void> deleteBatch(String clientMutationId);

  Future<void> putCache(String key, String value);

  Future<String?> getCache(String key);

  Future<void> deleteCache(String key);

  Future<void> addEvent(LocalEvent event);

  Future<List<LocalEvent>> recentEvents(int limit);

  Future<void> clearQueue();

  Future<void> clearCacheAndEvents();
}

class SqliteLocalStore implements LocalStore {
  SqliteLocalStore({this.databasePath, this.factory});

  final String? databasePath;
  final DatabaseFactory? factory;
  Database? _db;
  String _scope = '';

  Database get _database {
    final db = _db;
    if (db == null) throw StateError('LocalStore not open');
    return db;
  }

  @override
  Future<void> open() async {
    if (_db != null) return;
    final dbFactory = factory ?? databaseFactory;
    final path = await pathFor(_scope);
    _db = await dbFactory.openDatabase(
      path,
      options: OpenDatabaseOptions(
        version: 3,
        onUpgrade: (db, from, to) async {
          if (from < 2) await _addEvidenceColumns(db);
          if (from < 3) await _addMotionColumns(db);
        },
        onCreate: (db, version) async {
          await db.execute('''
            CREATE TABLE pending_actions (
              seq INTEGER PRIMARY KEY AUTOINCREMENT,
              client_mutation_id TEXT NOT NULL UNIQUE,
              kind TEXT NOT NULL,
              method TEXT NOT NULL,
              path TEXT NOT NULL,
              body TEXT,
              created_at INTEGER NOT NULL,
              attempts INTEGER NOT NULL DEFAULT 0,
              status TEXT NOT NULL DEFAULT 'pending',
              error TEXT,
              attempts_left INTEGER,
              order_id TEXT,
              label TEXT NOT NULL DEFAULT ''
            )
          ''');
          await db.execute('''
            CREATE TABLE pending_positions (
              id TEXT PRIMARY KEY,
              lat REAL NOT NULL,
              lng REAL NOT NULL,
              accuracy REAL,
              at INTEGER NOT NULL,
              created_at INTEGER NOT NULL
            )
          ''');
          await db.execute('''
            CREATE TABLE position_batches (
              client_mutation_id TEXT PRIMARY KEY,
              point_ids TEXT NOT NULL,
              body TEXT NOT NULL,
              created_at INTEGER NOT NULL
            )
          ''');
          await db.execute('''
            CREATE TABLE kv_cache (
              key TEXT PRIMARY KEY,
              value TEXT NOT NULL,
              updated_at INTEGER NOT NULL
            )
          ''');
          await db.execute('''
            CREATE TABLE local_events (
              id TEXT PRIMARY KEY,
              kind TEXT NOT NULL,
              order_id TEXT,
              detail TEXT NOT NULL,
              at INTEGER NOT NULL
            )
          ''');
          await _addEvidenceColumns(db);
          await _addMotionColumns(db);
        },
      ),
    );
  }

  static Future<void> _addMotionColumns(Database db) async {
    await db.execute('ALTER TABLE pending_positions ADD COLUMN speed_mps REAL');
    await db.execute('ALTER TABLE pending_positions ADD COLUMN heading REAL');
  }

  static Future<void> _addEvidenceColumns(Database db) async {
    await db.execute('ALTER TABLE pending_positions ADD COLUMN is_mocked INTEGER NOT NULL DEFAULT 0');
    await db.execute("ALTER TABLE pending_positions ADD COLUMN provider TEXT NOT NULL DEFAULT ''");
  }

  @visibleForTesting
  Future<String> pathFor(String scope) async {
    final base =
        databasePath ??
        p.join(await (factory ?? databaseFactory).getDatabasesPath(), 'rotanow_courier.db');
    if (scope.isEmpty || base == inMemoryDatabasePath) return base;
    final safe = scope.replaceAll(RegExp('[^A-Za-z0-9-]'), '');
    return p.join(p.dirname(base), '${p.basenameWithoutExtension(base)}_$safe.db');
  }

  @override
  Future<void> useScope(String scope) async {
    if (scope == _scope && _db != null) return;
    await close();
    _scope = scope;
    await open();
  }

  @override
  Future<void> deleteScope(String scope) async {
    final path = await pathFor(scope);
    if (path == inMemoryDatabasePath) return;
    await (factory ?? databaseFactory).deleteDatabase(path);
  }

  @override
  Future<void> close() async {
    await _db?.close();
    _db = null;
  }

  @override
  Future<void> enqueueAction(PendingAction action) async {
    await _database.insert('pending_actions', {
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

  @override
  Future<List<PendingAction>> actionsByStatus(String status) async {
    final rows = await _database.query(
      'pending_actions',
      where: 'status = ?',
      whereArgs: [status],
      orderBy: 'seq ASC',
    );
    return rows.map(PendingAction.fromRow).toList();
  }

  @override
  Future<PendingAction?> actionById(String clientMutationId) async {
    final rows = await _database.query(
      'pending_actions',
      where: 'client_mutation_id = ?',
      whereArgs: [clientMutationId],
      limit: 1,
    );
    return rows.isEmpty ? null : PendingAction.fromRow(rows.first);
  }

  @override
  Future<void> updateActionAttempts(String clientMutationId, int attempts) async {
    await _database.update(
      'pending_actions',
      {'attempts': attempts},
      where: 'client_mutation_id = ?',
      whereArgs: [clientMutationId],
    );
  }

  @override
  Future<void> markActionFailed(
    String clientMutationId,
    String error, {
    int? attemptsLeft,
  }) async {
    await _database.update(
      'pending_actions',
      {'status': 'failed', 'error': error, 'attempts_left': attemptsLeft},
      where: 'client_mutation_id = ?',
      whereArgs: [clientMutationId],
    );
  }

  @override
  Future<void> deleteAction(String clientMutationId) async {
    await _database.delete(
      'pending_actions',
      where: 'client_mutation_id = ?',
      whereArgs: [clientMutationId],
    );
  }

  @override
  Future<void> requeueFailedAction(String oldId, String newId) async {
    await _database.update(
      'pending_actions',
      {
        'client_mutation_id': newId,
        'status': 'pending',
        'error': null,
        'attempts_left': null,
        'attempts': 0,
      },
      where: 'client_mutation_id = ?',
      whereArgs: [oldId],
    );
  }

  @override
  Future<void> enqueuePosition(PendingPosition position) async {
    await _database.insert('pending_positions', {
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
  Future<int> countPositions() async {
    final value = Sqflite.firstIntValue(
      await _database.rawQuery('SELECT COUNT(*) FROM pending_positions'),
    );
    return value ?? 0;
  }

  @override
  Future<List<PendingPosition>> oldestPositions(int limit) async {
    final rows = await _database.query(
      'pending_positions',
      orderBy: 'at ASC, created_at ASC',
      limit: limit,
    );
    return rows.map(PendingPosition.fromRow).toList();
  }

  @override
  Future<void> deletePositions(List<String> ids) async {
    if (ids.isEmpty) return;
    final placeholders = List.filled(ids.length, '?').join(',');
    await _database.delete(
      'pending_positions',
      where: 'id IN ($placeholders)',
      whereArgs: ids,
    );
  }

  @override
  Future<void> clearPositions() async {
    await _database.delete('pending_positions');
    await _database.delete('position_batches');
  }

  @override
  Future<PositionBatch?> openBatch() async {
    final rows = await _database.query('position_batches', orderBy: 'created_at ASC', limit: 1);
    return rows.isEmpty ? null : PositionBatch.fromRow(rows.first);
  }

  @override
  Future<void> saveBatch(PositionBatch batch) async {
    await _database.insert('position_batches', {
      'client_mutation_id': batch.clientMutationId,
      'point_ids': jsonEncode(batch.pointIds),
      'body': jsonEncode(batch.body),
      'created_at': batch.createdAt,
    });
  }

  @override
  Future<void> deleteBatch(String clientMutationId) async {
    await _database.delete(
      'position_batches',
      where: 'client_mutation_id = ?',
      whereArgs: [clientMutationId],
    );
  }

  @override
  Future<void> putCache(String key, String value) async {
    await _database.insert(
      'kv_cache',
      {'key': key, 'value': value, 'updated_at': DateTime.now().millisecondsSinceEpoch},
      conflictAlgorithm: ConflictAlgorithm.replace,
    );
  }

  @override
  Future<String?> getCache(String key) async {
    final rows = await _database.query(
      'kv_cache',
      where: 'key = ?',
      whereArgs: [key],
      limit: 1,
    );
    return rows.isEmpty ? null : rows.first['value'] as String?;
  }

  @override
  Future<void> deleteCache(String key) async {
    await _database.delete('kv_cache', where: 'key = ?', whereArgs: [key]);
  }

  @override
  Future<void> addEvent(LocalEvent event) async {
    await _database.insert('local_events', {
      'id': event.id,
      'kind': event.kind,
      'order_id': event.orderId,
      'detail': event.detail,
      'at': event.at,
    }, conflictAlgorithm: ConflictAlgorithm.replace);
  }

  @override
  Future<List<LocalEvent>> recentEvents(int limit) async {
    final rows = await _database.query('local_events', orderBy: 'at DESC', limit: limit);
    return rows.map(LocalEvent.fromRow).toList();
  }

  @override
  Future<void> clearQueue() async {
    await _database.delete('pending_actions');
    await _database.delete('pending_positions');
    await _database.delete('position_batches');
  }

  @override
  Future<void> clearCacheAndEvents() async {
    await _database.delete('kv_cache');
    await _database.delete('local_events');
  }
}
