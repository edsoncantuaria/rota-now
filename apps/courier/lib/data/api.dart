import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:http/http.dart' as http;

import '../models/address.dart';
import '../models/models.dart';
import '../models/risk_models.dart';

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

  /// Installation id the token is bound to.
  String? deviceId;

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
    String? server,
    String? bearer,
  }) async {
    final uri = Uri.parse('${server == null ? _baseUrl : _trim(server)}$path');
    final request = http.Request(method.toUpperCase(), uri);
    final device = deviceId;
    if (auth && device != null) request.headers['x-device-id'] = device;
    if (auth) {
      final value = bearer ?? token;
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
        attemptsLeft: data['attemptsLeft'] is num ? (data['attemptsLeft'] as num).toInt() : null,
      );
    }
    return data;
  }

  Future<Map<String, dynamic>> _get(String path, {bool auth = true}) =>
      sendRaw('GET', path, null, auth: auth);

  Future<PairInfo> pairLookup(String code, {String? server}) async {
    final data = await sendRaw(
      'GET',
      '/api/pair/${Uri.encodeComponent(code.trim().toUpperCase())}',
      null,
      auth: false,
      server: server,
    );
    return PairInfo.fromJson(data);
  }

  Future<Enrolment> enroll(
    String code, {
    required String deviceId,
    String deviceName = '',
    String consentVersion = '1',
    String? server,
  }) async {
    final data = await sendRaw(
      'POST',
      '/api/courier/enroll',
      {
        'invite': code.trim().toUpperCase(),
        'consent': true,
        'consentVersion': consentVersion,
        'deviceId': deviceId,
        'deviceName': deviceName,
      },
      auth: false,
      server: server,
    );
    final enrolment = Enrolment.fromJson(data);
    if (enrolment.token.isEmpty || enrolment.courierId.isEmpty) {
      throw const ApiException(400, 'invalid_invite');
    }
    return enrolment;
  }

  Future<Map<String, dynamic>> meRaw() => _get('/api/courier/me');

  Future<CourierHome> me() async => CourierHome.fromJson(await meRaw());

  /// Label of an assigned load: elements to draw and the ZPL the server built.
  Future<Map<String, dynamic>> label(
    String orderId, {
    required String size,
    required String language,
  }) async {
    final data = await _get(
      '/api/courier/orders/${Uri.encodeComponent(orderId)}/label?size=$size&lang=$language',
    );
    final labels = data['labels'];
    if (labels is! List || labels.isEmpty) throw const ApiException(404, 'not_found');
    return labels.first as Map<String, dynamic>;
  }

  Future<Map<String, dynamic>> routeRaw() => _get('/api/courier/route');

  /// The answer goes straight to the server: it must not wait in the offline queue.
  Future<void> answerProposal(
    String id, {
    required bool accept,
    String? reason,
    String note = '',
  }) => sendRaw(
    'POST',
    '/api/courier/route/proposals/${Uri.encodeComponent(id)}/${accept ? 'accept' : 'decline'}',
    {if (!accept && reason != null) 'reason': reason, if (!accept && note.isNotEmpty) 'note': note},
  );

  Future<AssignedPlan?> assignedRoute() async {
    final data = await routeRaw();
    final plan = data['plan'];
    if (plan is! Map<String, dynamic>) return null;
    return AssignedPlan.fromJson(plan);
  }

  Future<PlanResult> planRoute(Map<String, dynamic> body) async =>
      PlanResult.fromJson(await sendRaw('POST', '/api/courier/route/plan', body));

  /// [suggest] is the type-ahead while the driver types; a full search tries more providers.
  Future<List<PlaceSuggestion>> geocode(String query, {bool suggest = false}) async {
    final text = query.trim();
    final data = await sendRaw(
      'GET',
      '/api/courier/geocode?q=${Uri.encodeQueryComponent(text.length > 120 ? text.substring(0, 120) : text)}'
          '${suggest ? '&suggest=1' : ''}',
      null,
      wait: const Duration(seconds: 30),
    );
    final results = data['results'];
    if (results is! List) return const [];
    return [for (final item in results) PlaceSuggestion.fromJson(item)];
  }

  /// Street, district, city and state of a postal code.
  Future<AddressParts> cep(String digits) async =>
      AddressParts.fromJson(await sendRaw('GET', '/api/courier/cep?cep=$digits', null));

  /// Address of a map point; null when the provider knows nothing there.
  Future<PlaceSuggestion?> reverseGeocode(GeoPoint point) async {
    final data = await sendRaw(
      'GET',
      '/api/courier/geocode/reverse?lat=${point.lat}&lng=${point.lng}',
      null,
    );
    final results = data['results'];
    return results is List && results.isNotEmpty ? PlaceSuggestion.fromJson(results.first) : null;
  }

  /// Every district of an area with its level for this hour, plus the areas that raise alerts.
  Future<List<RiskZone>> riskZones(String bbox) async {
    final data = await _get('/api/courier/risk/zones?bbox=$bbox');
    final zones = data['zones'];
    return zones is List ? [for (final zone in zones) RiskZone.fromJson(zone)] : const [];
  }

  /// Routing engines can take longer than the other calls.
  Future<Map<String, dynamic>> riskRouteRaw(Map<String, dynamic> body) =>
      sendRaw('POST', '/api/courier/routes/risk', body, wait: const Duration(seconds: 40));

  Future<Map<String, dynamic>> messagesRaw({String? orderId}) {
    final path = orderId == null
        ? '/api/courier/messages'
        : '/api/courier/orders/${Uri.encodeComponent(orderId)}/messages';
    return _get(path);
  }

  /// Sound of one voice message of the selected company.
  Future<Uint8List> audioBytes(String messageId) async {
    final value = token;
    if (value == null || value.isEmpty) throw const ApiException(401, 'unauthenticated');
    final request = http.Request(
      'GET',
      Uri.parse('$_baseUrl/api/courier/messages/${Uri.encodeComponent(messageId)}/audio'),
    );
    request.headers['authorization'] = 'Bearer $value';
    final device = deviceId;
    if (device != null) request.headers['x-device-id'] = device;
    final http.Response response;
    try {
      response = await http.Response.fromStream(
        await _client.send(request).timeout(const Duration(seconds: 40)),
      );
    } on Exception {
      throw const ApiException(0, 'network');
    }
    if (response.statusCode >= 400) throw ApiException(response.statusCode, 'unexpected');
    return response.bodyBytes;
  }

  Future<ChatThread> messages({String? orderId}) async =>
      ChatThread.fromJson(await messagesRaw(orderId: orderId));

  Future<void> markRead({String? orderId}) async {
    final path = orderId == null
        ? '/api/courier/messages/read'
        : '/api/courier/orders/${Uri.encodeComponent(orderId)}/messages/read';
    await sendRaw('POST', path, const <String, dynamic>{});
  }

  /// Signs a credential out on its own server, selected or not.
  Future<void> leave({String? server, String? bearer}) => sendRaw(
    'POST',
    '/api/courier/leave',
    const <String, dynamic>{},
    server: server,
    bearer: bearer,
  );

  void close() => _client.close();
}
