import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

import '../models/models.dart';

class ApiException implements Exception {
  const ApiException(this.status, this.code, {this.attemptsLeft});

  /// 0 means the server could not be reached.
  final int status;
  final String code;
  final int? attemptsLeft;

  bool get offline => status == 0;

  @override
  String toString() => 'ApiException($status, $code)';
}

/// HTTP client for the courier device-token API.
class CourierApi {
  CourierApi({
    required String baseUrl,
    http.Client? client,
    this.timeout = const Duration(seconds: 14),
  }) : _baseUrl = _trim(baseUrl),
       _client = client ?? http.Client();

  final http.Client _client;
  final Duration timeout;
  String _baseUrl;
  String? token;

  String get baseUrl => _baseUrl;

  set baseUrl(String value) => _baseUrl = _trim(value);

  static String _trim(String value) {
    var out = value.trim();
    while (out.endsWith('/')) {
      out = out.substring(0, out.length - 1);
    }
    return out;
  }

  Future<Map<String, dynamic>> sendRaw(
    String method,
    String path,
    Map<String, dynamic>? body, {
    String? clientMutationId,
    bool auth = true,
    Duration? wait,
  }) async {
    final uri = Uri.parse('$_baseUrl$path');
    final request = http.Request(method.toUpperCase(), uri);
    if (auth) {
      final value = token;
      if (value == null || value.isEmpty) {
        throw const ApiException(401, 'unauthenticated');
      }
      request.headers['authorization'] = 'Bearer $value';
    }
    if (clientMutationId != null && clientMutationId.isNotEmpty) {
      request.headers['x-client-mutation-id'] = clientMutationId;
    }
    request.headers['accept'] = 'application/json';
    if (body != null) {
      request.headers['content-type'] = 'application/json';
      request.body = jsonEncode(body);
    }
    final http.Response response;
    try {
      response = await http.Response.fromStream(
        await _client.send(request).timeout(wait ?? timeout),
      );
    } on Exception {
      throw const ApiException(0, 'network');
    }
    Map<String, dynamic> data = <String, dynamic>{};
    if (response.bodyBytes.isNotEmpty) {
      try {
        final decoded = jsonDecode(utf8.decode(response.bodyBytes));
        if (decoded is Map<String, dynamic>) data = decoded;
      } on FormatException {
        data = <String, dynamic>{};
      }
    }
    if (response.statusCode >= 400) {
      throw ApiException(
        response.statusCode,
        data['error'] as String? ?? 'unexpected',
        attemptsLeft: data['attemptsLeft'] is num
            ? (data['attemptsLeft'] as num).toInt()
            : null,
      );
    }
    return data;
  }

  Future<Map<String, dynamic>> _get(
    String path, {
    bool auth = true,
  }) => sendRaw('GET', path, null, auth: auth);

  Future<PairInfo> pairLookup(String code) async {
    final data = await _get('/api/pair/${Uri.encodeComponent(code.trim().toUpperCase())}', auth: false);
    return PairInfo.fromJson(data);
  }

  Future<String> enroll(String code, {String consentVersion = '1'}) async {
    final data = await sendRaw(
      'POST',
      '/api/courier/enroll',
      {
        'invite': code.trim().toUpperCase(),
        'consent': true,
        'consentVersion': consentVersion,
      },
      auth: false,
    );
    final issued = data['token'];
    if (issued is! String || issued.isEmpty) {
      throw const ApiException(400, 'invalid_invite');
    }
    return issued;
  }

  Future<Map<String, dynamic>> meRaw() => _get('/api/courier/me');

  Future<CourierHome> me() async => CourierHome.fromJson(await meRaw());

  Future<Map<String, dynamic>> routeRaw() => _get('/api/courier/route');

  Future<AssignedPlan?> assignedRoute() async {
    final data = await routeRaw();
    final plan = data['plan'];
    if (plan is! Map<String, dynamic>) return null;
    return AssignedPlan.fromJson(plan);
  }

  Future<PlanResult> planRoute(Map<String, dynamic> body) async =>
      PlanResult.fromJson(await sendRaw('POST', '/api/courier/route/plan', body));

  Future<List<PlaceSuggestion>> geocode(String query) async {
    final data = await _get('/api/courier/geocode?q=${Uri.encodeQueryComponent(query.trim())}');
    final results = data['results'];
    if (results is! List) return const [];
    return [for (final item in results) PlaceSuggestion.fromJson(item)];
  }

  /// Routing engines can take longer than the other calls.
  Future<Map<String, dynamic>> riskRouteRaw(Map<String, dynamic> body) => sendRaw(
    'POST',
    '/api/courier/routes/risk',
    body,
    wait: const Duration(seconds: 40),
  );

  Future<Map<String, dynamic>> messagesRaw({String? orderId}) {
    final path = orderId == null
        ? '/api/courier/messages'
        : '/api/courier/orders/${Uri.encodeComponent(orderId)}/messages';
    return _get(path);
  }

  Future<ChatThread> messages({String? orderId}) async =>
      ChatThread.fromJson(await messagesRaw(orderId: orderId));

  Future<void> markRead({String? orderId}) async {
    final path = orderId == null
        ? '/api/courier/messages/read'
        : '/api/courier/orders/${Uri.encodeComponent(orderId)}/messages/read';
    await sendRaw('POST', path, const <String, dynamic>{});
  }

  Future<void> leave() => sendRaw('POST', '/api/courier/leave', const <String, dynamic>{});

  void close() => _client.close();
}
