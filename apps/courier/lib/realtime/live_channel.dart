import 'dart:async';
import 'dart:convert';

import 'package:web_socket_channel/io.dart';
import 'package:web_socket_channel/web_socket_channel.dart';

import '../data/queue.dart';

class LiveEvent {
  const LiveEvent(this.type, this.data);

  final String type;
  final Map<String, dynamic> data;
}

/// LiveHub courier channel with automatic reconnect; replaceable in tests.
abstract class LiveChannel {
  Stream<LiveEvent> get events;

  Stream<bool> get connection;

  bool get connected;

  void connect();

  void disconnect();

  Future<void> dispose();
}

class WebSocketLiveChannel implements LiveChannel {
  WebSocketLiveChannel({
    required this.baseUrl,
    required this.token,
    this.pingEvery = const Duration(seconds: 20),
    ReconnectBackoff? backoff,
    WebSocketChannel Function(Uri uri, Map<String, String> headers)? connector,
  }) : _backoff = backoff ?? ReconnectBackoff(),
       _connector = connector ?? _defaultConnector;

  static WebSocketChannel _defaultConnector(Uri uri, Map<String, String> headers) =>
      IOWebSocketChannel.connect(uri, headers: headers, connectTimeout: const Duration(seconds: 10));

  final String Function() baseUrl;
  final String? Function() token;
  final Duration pingEvery;
  final ReconnectBackoff _backoff;
  final WebSocketChannel Function(Uri uri, Map<String, String> headers) _connector;

  final _events = StreamController<LiveEvent>.broadcast();
  final _connection = StreamController<bool>.broadcast();
  WebSocketChannel? _channel;
  StreamSubscription<dynamic>? _subscription;
  Timer? _retry;
  Timer? _ping;
  bool _disposed = false;
  bool _connecting = false;
  bool _connected = false;

  @override
  Stream<LiveEvent> get events => _events.stream;

  @override
  Stream<bool> get connection => _connection.stream;

  @override
  bool get connected => _connected;

  Uri _socketUri() {
    final base = Uri.parse(baseUrl());
    final scheme = base.scheme == 'https' ? 'wss' : 'ws';
    return base.replace(scheme: scheme, path: '/api/courier/live', query: null, fragment: null);
  }

  @override
  void connect() {
    if (_disposed || _connecting || _connected) return;
    final deviceToken = token();
    if (deviceToken == null || deviceToken.isEmpty) return;
    _connecting = true;
    _retry?.cancel();
    try {
      final channel = _connector(_socketUri(), {'authorization': 'Bearer $deviceToken'});
      _channel = channel;
      _subscription = channel.stream.listen(
        _onData,
        onDone: _onDisconnected,
        onError: (_) => _onDisconnected(),
        cancelOnError: true,
      );
    } on Exception {
      _connecting = false;
      _scheduleReconnect();
    }
  }

  void _onData(dynamic raw) {
    if (raw is! String) return;
    if (raw == 'pong') return;
    Map<String, dynamic> data;
    try {
      final decoded = jsonDecode(raw);
      if (decoded is! Map<String, dynamic>) return;
      data = decoded;
    } on FormatException {
      return;
    }
    final type = data['type'];
    if (type is! String) return;
    if (type == 'hello') {
      _connecting = false;
      _connected = true;
      _backoff.reset();
      _connection.add(true);
      _startPing();
    } else if (type == 'pong' || type == 'ping') {
      if (type == 'ping') _sendPing();
    }
    if (type != 'hello') _events.add(LiveEvent(type, data));
  }

  void _startPing() {
    _ping?.cancel();
    _ping = Timer.periodic(pingEvery, (_) => _sendPing());
  }

  void _sendPing() {
    try {
      _channel?.sink.add('ping');
    } on Exception {
      // The stream error handler schedules a reconnect.
    }
  }

  void _onDisconnected() {
    final wasConnected = _connected;
    _connected = false;
    _connecting = false;
    _ping?.cancel();
    _ping = null;
    _subscription?.cancel();
    _subscription = null;
    _channel = null;
    if (wasConnected) _connection.add(false);
    _scheduleReconnect();
  }

  @override
  void disconnect() {
    _retry?.cancel();
    _ping?.cancel();
    _ping = null;
    _subscription?.cancel();
    _subscription = null;
    final channel = _channel;
    _channel = null;
    _connecting = false;
    if (_connected) {
      _connected = false;
      _connection.add(false);
    }
    if (channel != null) {
      try {
        channel.sink.close();
      } on Exception {
        // Already closed.
      }
    }
  }

  void _scheduleReconnect() {
    if (_disposed) return;
    if (token() == null) return;
    _retry?.cancel();
    final delay = _backoff.next();
    _retry = Timer(delay, connect);
  }

  /// Lets the controller trigger an immediate reconnect attempt after a network change.
  void retryNow() {
    if (_disposed || _connected || _connecting) return;
    _retry?.cancel();
    _backoff.reset();
    connect();
  }

  @override
  Future<void> dispose() async {
    _disposed = true;
    _retry?.cancel();
    _ping?.cancel();
    await _subscription?.cancel();
    try {
      await _channel?.sink.close();
    } on Exception {
      // Already closed.
    }
    await _events.close();
    await _connection.close();
  }
}
