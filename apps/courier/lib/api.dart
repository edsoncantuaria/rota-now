import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

import 'models.dart';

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

/// The courier side of the HTTP contract. The device token authenticates every call
/// except enrolment and the public city description.
class RodekApi {
  RodekApi(this.baseUrl, {http.Client? client})
    : _client = client ?? http.Client();

  final String baseUrl;
  final http.Client _client;
  String? token;

  Future<Map<String, dynamic>> _send(
    String method,
    String path, [
    Map<String, dynamic>? body,
  ]) async {
    final request = http.Request(method, Uri.parse('$baseUrl$path'));
    if (token != null) request.headers['authorization'] = 'Bearer $token';
    if (body != null) {
      request.headers['content-type'] = 'application/json';
      request.body = jsonEncode(body);
    }
    final http.Response response;
    try {
      response = await http.Response.fromStream(
        await _client.send(request).timeout(const Duration(seconds: 12)),
      );
    } on Exception {
      throw const ApiException(0, 'network');
    }
    Map<String, dynamic> data = {};
    try {
      data =
          jsonDecode(utf8.decode(response.bodyBytes)) as Map<String, dynamic>;
    } on FormatException {
      // An error page from a proxy: the status code below is what matters.
    }
    if (response.statusCode >= 400) {
      throw ApiException(
        response.statusCode,
        data['error'] as String? ?? 'error',
        attemptsLeft: data['attemptsLeft'] as int?,
      );
    }
    return data;
  }

  Future<City> city() async => City.fromJson(await _send('GET', '/api/city'));

  Future<String> enroll(String invite) async {
    final data = await _send('POST', '/api/courier/enroll', {
      'invite': invite.trim().toUpperCase(),
      'consent': true,
      'consentVersion': '1',
    });
    return data['token'] as String;
  }

  Future<Home> home() async =>
      Home.fromJson(await _send('GET', '/api/courier/me'));

  Future<void> positions(
    List<Map<String, dynamic>> points, {
    int? battery,
  }) async {
    await _send('POST', '/api/courier/positions', {
      'points': points,
      'battery': ?battery,
    });
  }

  Future<void> sharing(bool on) =>
      _send('POST', '/api/courier/sharing', {'sharing': on});

  Future<void> leave() => _send('POST', '/api/courier/leave', {});

  Future<void> pickUp(String orderId) =>
      _send('POST', '/api/courier/orders/$orderId/pickup', {});

  Future<void> deliver(String orderId, String code, String receivedBy) => _send(
    'POST',
    '/api/courier/orders/$orderId/deliver',
    {'code': code, 'receivedBy': receivedBy.trim()},
  );

  Future<void> report(String orderId, String kind) =>
      _send('POST', '/api/courier/orders/$orderId/issue', {'kind': kind});
}
