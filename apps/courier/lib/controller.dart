import 'package:flutter/foundation.dart';

import 'api.dart';
import 'location.dart';
import 'models.dart';
import 'queue.dart';
import 'storage.dart';
import 'tracking.dart';

enum Stage { loading, consent, idle, pickup, route, arrival, done }

class Receipt {
  const Receipt(this.label, this.customer, this.courier, this.receivedBy);

  final String label;
  final String customer;
  final String courier;
  final String receivedBy;
}

/// One order at a time: what the courier sees is derived from the server's answer
/// plus the two local steps ("I arrived" and the receipt).
class CourierController extends ChangeNotifier {
  CourierController({
    required this.api,
    required this.queue,
    required this.tokens,
    required LocationSource location,
  }) : tracker = Tracker(api, queue, location);

  final RodekApi api;
  final PointQueue queue;
  final TokenStore tokens;
  final Tracker tracker;

  Home? home;
  City? city;
  Fix? position;
  Receipt? receipt;
  String? error;
  String digits = '';
  bool wrongCode = false;
  bool offline = false;
  bool locationDenied = false;
  int queued = 0;
  int? _attemptsLeft;
  String? _arrivedAt;
  bool _loaded = false;

  /// Texts of the Android foreground-service notification, set by the UI language.
  String notificationTitle = 'Rodek';
  String notificationText = '';

  Order? get order => home?.orders.isEmpty ?? true ? null : home!.orders.first;

  int get attemptsLeft {
    final server = order?.attemptsLeft ?? 3;
    final local = _attemptsLeft ?? server;
    return local < server ? local : server;
  }

  Stage get stage {
    if (!_loaded) return Stage.loading;
    if (api.token == null) return Stage.consent;
    if (receipt != null) return Stage.done;
    final current = order;
    if (current == null) return Stage.idle;
    if (!current.pickedUp) return Stage.pickup;
    return _arrivedAt == current.id ? Stage.arrival : Stage.route;
  }

  Future<void> load() async {
    api.token = await tokens.read();
    _loaded = true;
    await refresh();
  }

  Future<void> refresh() async {
    try {
      city ??= await api.city();
      if (api.token != null) home = await api.home();
      offline = false;
      error = null;
    } on ApiException catch (e) {
      if (e.status == 401) {
        await _forget();
      } else {
        offline = e.offline;
        error = e.code;
      }
    }
    queued = await queue.size();
    await _syncTracking();
    notifyListeners();
  }

  /// Positions are only read while there is a picked-up order and sharing is on.
  Future<void> _syncTracking() async {
    final active = (order?.pickedUp ?? false) && (home?.sharing ?? false);
    if (!active) return tracker.stop();
    final started = await tracker.start(
      title: notificationTitle,
      text: notificationText,
      onFix: (fix) {
        position = fix;
        notifyListeners();
      },
    );
    locationDenied = !started;
  }

  Future<void> _run(Future<void> Function() action) async {
    try {
      await action();
      error = null;
    } on ApiException catch (e) {
      error = e.code;
      offline = e.offline;
      notifyListeners();
      return;
    }
    await refresh();
  }

  Future<void> enroll(String invite) => _run(() async {
    api.token = await api.enroll(invite);
    await tokens.write(api.token);
  });

  Future<void> pickUp() => _run(() => api.pickUp(order!.id));

  void arrive() {
    _arrivedAt = order?.id;
    digits = '';
    wrongCode = false;
    _attemptsLeft = null;
    notifyListeners();
  }

  void type(String digit) {
    if (digits.length >= 4 || attemptsLeft <= 0) return;
    digits += digit;
    wrongCode = false;
    notifyListeners();
  }

  void erase() {
    if (digits.isEmpty) return;
    digits = digits.substring(0, digits.length - 1);
    notifyListeners();
  }

  Future<void> deliver(String receivedBy) async {
    final current = order;
    if (current == null || digits.length != 4) return;
    try {
      await tracker.flush();
      await api.deliver(current.id, digits, receivedBy);
      receipt = Receipt(
        current.label,
        current.customer,
        home!.courierName,
        receivedBy.trim(),
      );
      error = null;
      _arrivedAt = null;
    } on ApiException catch (e) {
      wrongCode = e.code == 'wrong_code';
      if (e.code == 'locked') _attemptsLeft = 0;
      if (wrongCode) _attemptsLeft = e.attemptsLeft;
      error = wrongCode || e.code == 'locked' ? null : e.code;
    }
    digits = '';
    await refresh();
  }

  Future<void> report(String kind) => _run(() => api.report(order!.id, kind));

  Future<void> setSharing(bool on) => _run(() => api.sharing(on));

  Future<void> next() {
    receipt = null;
    return refresh();
  }

  Future<void> leave() async {
    try {
      await api.leave();
    } on ApiException {
      // Offline: the local credential is still destroyed below.
    }
    await _forget();
    notifyListeners();
  }

  Future<void> _forget() async {
    await tracker.stop();
    await queue.clear();
    await tokens.write(null);
    api.token = null;
    home = null;
    receipt = null;
  }
}
