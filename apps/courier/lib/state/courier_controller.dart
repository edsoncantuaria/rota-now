import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:uuid/uuid.dart';

import '../core/geo.dart';
import '../core/pickup_check.dart';
import '../data/api.dart';
import '../data/credentials.dart';
import '../data/device_platform.dart';
import '../data/external_nav.dart';
import '../data/local_store.dart';
import '../data/location.dart';
import '../data/photo_source.dart';
import '../data/prefs.dart';
import '../data/secure_store.dart';
import '../data/voice.dart';
import '../models/history.dart';
import '../models/models.dart';
import '../realtime/live_channel.dart';
import '../data/queue.dart';
import 'voice_playback.dart';
import 'risk_layer.dart';

class ActionResult {
  const ActionResult({
    required this.actionId,
    this.error,
    this.attemptsLeft,
    this.queued = false,
    this.sent = false,
  });

  final String actionId;
  final String? error;
  final int? attemptsLeft;
  final bool queued;
  final bool sent;

  bool get ok => error == null;
}

class PairingState {
  const PairingState({
    required this.busy,
    required this.enrolling,
    required this.errorCode,
    required this.info,
  });

  final bool busy;
  final bool enrolling;
  final String? errorCode;
  final PairInfo? info;
}

/// What happened when the driver moved from one company to another.
class SwitchNotice {
  const SwitchNotice({
    required this.from,
    required this.to,
    required this.offlineFailed,
    required this.onlineFailed,
  });

  final String from;
  final String to;

  /// The company left has not been told yet; it is retried when the network returns.
  final bool offlineFailed;

  /// The company entered still shows the driver offline; the driver can try again.
  final bool onlineFailed;

  SwitchNotice copyWith({bool? onlineFailed, bool? offlineFailed}) => SwitchNotice(
    from: from,
    to: to,
    offlineFailed: offlineFailed ?? this.offlineFailed,
    onlineFailed: onlineFailed ?? this.onlineFailed,
  );
}

/// Orchestrates pairing, live updates, offline queue, GPS sharing, geofence and order actions.
class CourierController extends ChangeNotifier {
  CourierController({
    required this.api,
    required this.store,
    required SecretStore secrets,
    this.deviceInfo = const NativeDeviceInfo(),
    required this.prefs,
    required this.location,
    required this.live,
    PhotoSource? photoSource,
    VoiceRecorder? recorder,
    VoicePlayer? player,
    Future<String> Function(Uint8List bytes)? photoProcessor,
    OfflineQueue? queue,
    this.launcher = const UrlNavigationLauncher(),
    int Function()? clock,
    String Function()? newId,
    this.pollEvery = const Duration(seconds: 8),
    this.pollingEnabled = true,
    double geofenceRadiusM = 80,
  }) : _clock = clock ?? (() => DateTime.now().millisecondsSinceEpoch),
       _newId = newId ?? (() => DateTime.now().microsecondsSinceEpoch.toString()),
       geofenceRadiusM = geofenceRadiusM,
       geofence = GeofenceDetector(radiusM: geofenceRadiusM),
       vault = CredentialVault(secrets),
       queue = queue ?? OfflineQueue(store: store, api: api, now: clock, newId: newId),
       photoSource = photoSource ?? DevicePhotoSource(),
       recorder = recorder ?? DeviceVoiceRecorder(),
       photoProcessor = photoProcessor ?? ((bytes) => compute(processPhoto, bytes)),
       playback = VoicePlayback(player ?? DeviceVoicePlayer());

  final CourierApi api;
  final LocalStore store;
  final DeviceInfo deviceInfo;
  final CredentialVault vault;
  final PrefsStore prefs;
  final LocationSource location;
  final LiveChannel live;
  final PhotoSource photoSource;
  final VoiceRecorder recorder;

  /// Resizes and compresses a photo away from the UI thread.
  final Future<String> Function(Uint8List bytes) photoProcessor;
  final VoicePlayback playback;
  final NavigationLauncher launcher;
  final OfflineQueue queue;
  final double geofenceRadiusM;
  final GeofenceDetector geofence;
  final int Function() _clock;
  final String Function() _newId;
  final Duration pollEvery;
  final bool pollingEnabled;

  bool booted = false;

  /// True while moving between companies.
  bool switching = false;
  SwitchNotice? switchNotice;
  bool _flushingOffline = false;
  bool loading = true;
  bool refreshing = false;
  bool syncing = false;
  bool offline = false;
  bool liveConnected = false;

  /// Grows each time the server announces that risk data changed.
  int riskRevision = 0;

  /// Risk areas drawn on the route map and the full map.
  late final RiskLayer riskLayer = RiskLayer(api, _clock);
  String? errorCode;
  CourierHome? home;
  AssignedPlan? assignedPlan;

  /// The change waiting for this driver's answer; never cached, it can end at any moment.
  RouteProposal? proposal;

  /// Set when a proposal ended without an answer from this phone: `expired` or `withdrawn`.
  String? proposalEnded;
  GeoPoint? position;
  double? positionAccuracy;
  int? positionAt;
  bool locationDenied = false;
  GeofenceEvent? geofenceNotice;
  String consentVersion = '';
  int? consentedAt;
  String notificationTitle = 'RotaNow Driver';
  String notificationText = 'Location is shared while a route is active.';

  int pendingCount = 0;
  int pendingPositionCount = 0;
  int pendingActionCount = 0;
  List<PendingAction> pendingActions = const [];
  List<PendingAction> failedActions = const [];
  List<LocalEvent> events = const [];

  ActiveRoute? plannerRoute;
  final Map<String, ChatThread> threads = {};
  final Map<String, bool> threadLoading = {};
  final Map<String, int> unread = {};
  final Map<String, String> _localStatus = {};
  final Set<String> _completedStops = {};

  /// Server of the code being redeemed; never the one of the company in use.
  String _pairingServer = '';

  /// `active`, `pending_approval` or `suspended` for the selected company.
  String access = 'active';

  /// Set when the server ended a credential, until the driver dismisses it.
  ({String code, String business})? accessEnded;

  /// Grows on every company switch: late answers of the previous one are dropped.
  int _epoch = 0;

  bool pairingBusy = false;
  bool pairingEnrolling = false;
  String? pairingError;
  PairInfo? pairingInfo;

  Timer? _timer;
  bool _disposed = false;
  int? _refreshingEpoch;
  Fix? _lastFix;
  bool _mockSeen = false;
  bool _syncing = false;
  bool _syncAgain = false;
  bool _startingTracking = false;
  StreamSubscription<Fix>? _trackingSubscription;
  StreamSubscription<LiveEvent>? _liveSub;
  StreamSubscription<bool>? _connSub;
  GeoPoint? _lastQueuedPoint;
  int? _lastQueuedAt;
  bool? _lastQueuedStopped;
  bool? _sharingOverride;
  String? _ackedPlanId;
  int? _ackedPlanAssignedAt;
  String? _seenPlanSignature;

  bool get authenticated => api.token != null;

  String get serverUrl => _pairingServer;

  List<Credential> get credentials => vault.items;

  String? get credentialId => vault.selected?.id;

  bool get blocked => authenticated && access != 'active';

  String get courierName => home?.courier.name ?? '';

  String get businessName => home?.business ?? vault.selected?.business ?? '';

  bool get sharing => _sharingOverride ?? home?.courier.sharing ?? false;

  /// The welcome screen shows once, and never to who already uses the app.
  bool get onboarded => prefs.onboarded || credentials.isNotEmpty;

  Future<void> completeOnboarding() async {
    await prefs.setOnboarded();
    notifyListeners();
  }

  bool get consentAccepted => consentVersion.isNotEmpty;

  bool get hasActiveOrders => home?.orders.any((order) => !statusView(order).done) ?? false;

  bool get trackingActive => _trackingSubscription != null;

  bool get shouldTrack =>
      authenticated &&
      !blocked &&
      consentAccepted &&
      sharing &&
      (hasActiveOrders || plannerRoute != null);

  int get unreadTotal => unread.values.fold(0, (a, b) => a + b);

  bool get showNewRouteCard {
    final plan = assignedPlan;
    if (plan == null || !plan.needsAck) return false;
    if (_ackedPlanId == plan.id && _ackedPlanAssignedAt == plan.assignedAt) return false;
    return !(prefs.lastAckPlanId == plan.id && prefs.lastAckPlanAssignedAt == plan.assignedAt);
  }

  CourierOrder statusView(CourierOrder order) {
    final override = _localStatus[order.id];
    return override == null ? order : order.copyWith(status: override);
  }

  String statusOf(CourierOrder order) => statusView(order).status;

  Future<void> boot() async {
    if (booted) return;
    await store.open();
    _pairingServer = prefs.serverUrl;
    api.baseUrl = prefs.serverUrl;
    await vault.load(prefs.serverUrl);
    api.deviceId = vault.deviceId;
    consentVersion = prefs.consentVersion;
    consentedAt = prefs.consentedAt;
    if (vault.selected != null && consentVersion.isEmpty) {
      consentVersion = '1';
      consentedAt = _clock();
      await prefs.recordConsent(consentVersion, consentedAt!);
    }
    _liveSub = live.events.listen(_onLiveEvent);
    _connSub = live.connection.listen(_onConnection);
    await _activate(vault.selected);
    booted = true;
    loading = false;
    notifyListeners();
  }

  // ------------------------------------------------------- company context

  /// Points the app at one credential (or none) and loads only its data.
  Future<void> _activate(Credential? credential) async {
    await queue.exclusive(() async {
      await store.useScope(credential?.scope ?? '');
      api.token = credential?.token;
      api.baseUrl = credential?.serverUrl ?? _pairingServer;
    });
    await _refreshQueueState();
    if (credential == null) return;
    await _loadCache();
    _startTimers();
    live.connect();
    await refresh();
    unawaited(_syncNow());
  }

  /// Stops everything tied to the current company before another one is opened.
  Future<void> _deactivate() async {
    _epoch += 1;
    _timer?.cancel();
    await _stopTracking();
    live.disconnect();
    access = 'active';
    _clearOperation();
    offline = false;
    liveConnected = false;
    errorCode = null;
  }

  void _clearOperation() {
    riskLayer.clear();
    home = null;
    assignedPlan = null;
    proposal = null;
    proposalEnded = null;
    plannerRoute = null;
    position = null;
    positionAccuracy = null;
    positionAt = null;
    _lastFix = null;
    _mockSeen = false;
    geofenceNotice = null;
    events = const [];
    threads.clear();
    threadLoading.clear();
    unread.clear();
    _localStatus.clear();
    _completedStops.clear();
    _sharingOverride = null;
    unawaited(playback.stop());
    _seenPlanSignature = null;
    _ackedPlanId = null;
    _ackedPlanAssignedAt = null;
    geofence.reset();
  }

  /// Moves to another company: offline in the one left, online in the one entered.
  /// Nothing is signed out and nothing of the other company is erased.
  Future<void> switchCredential(String id) async {
    final from = vault.selected;
    final to = _credential(id);
    if (to == null || id == credentialId || switching) return;
    switching = true;
    switchNotice = null;
    notifyListeners();
    try {
      final offlineOk = from == null || await _leaveOnline(from);
      await prefs.setPendingOffline(id, pending: false);
      await _deactivate();
      await vault.select(id);
      loading = true;
      notifyListeners();
      final onlineOk = await _sendSharing(to, true);
      await _activate(vault.selected);
      if (onlineOk && credentialId == id) {
        _sharingOverride = home?.courier.sharing == true ? null : true;
        await _syncTracking();
      }
      if (from != null) {
        switchNotice = SwitchNotice(
          from: from.business,
          to: to.business,
          offlineFailed: !offlineOk,
          onlineFailed: !onlineOk,
        );
      }
    } finally {
      switching = false;
      loading = false;
      notifyListeners();
    }
  }

  Credential? _credential(String id) {
    for (final item in vault.items) {
      if (item.id == id) return item;
    }
    return null;
  }

  /// Tells [company] the driver is gone, before another token takes over.
  Future<bool> _leaveOnline(Credential company) async {
    // A queued "go online" or unsent points must not revive this company later.
    for (final action in await queue.pendingActions()) {
      if (action.kind == 'sharing') await queue.dismissFailed(action.clientMutationId);
    }
    await queue.discardPositions();
    await _stopTracking();
    final ok = await _sendSharing(company, false);
    await prefs.setPendingOffline(company.id, pending: !ok);
    return ok;
  }

  /// False only when the company could not be told; a refusal leaves nothing to retry.
  Future<bool> _sendSharing(Credential company, bool on) async {
    try {
      await api.sendRaw(
        'POST',
        '/api/courier/sharing',
        {'sharing': on},
        server: company.serverUrl,
        bearer: company.token,
      );
      return true;
    } on ApiException catch (failure) {
      final temporary = failure.offline || failure.status == 429 || failure.status >= 500;
      return !temporary && !on;
    }
  }

  /// Sends the "offline" still owed to companies left without a network.
  Future<void> flushPendingOffline() async {
    if (_flushingOffline || prefs.pendingOffline.isEmpty) return;
    _flushingOffline = true;
    try {
      for (final id in prefs.pendingOffline) {
        final company = _credential(id);
        if (company != null && id != credentialId && !await _sendSharing(company, false)) continue;
        await prefs.setPendingOffline(id, pending: false);
        if (company != null && switchNotice?.from == company.business) {
          switchNotice = switchNotice?.copyWith(offlineFailed: false);
          notifyListeners();
        }
      }
    } finally {
      _flushingOffline = false;
    }
  }

  Future<void> retrySwitchOnline() async {
    final current = vault.selected;
    if (current == null) return;
    if (!await _sendSharing(current, true)) return;
    _sharingOverride = true;
    switchNotice = switchNotice?.copyWith(onlineFailed: false);
    notifyListeners();
    await _syncTracking();
    await refresh(silent: true);
  }

  void dismissSwitchNotice() {
    switchNotice = null;
    notifyListeners();
  }

  /// Online state of each company, asked with its own token; null when it cannot be known.
  Future<Map<String, bool?>> companyStatuses() async {
    final entries = await Future.wait([for (final company in vault.items) _companyStatus(company)]);
    return Map.fromEntries(entries);
  }

  Future<MapEntry<String, bool?>> _companyStatus(Credential company) async {
    if (company.id == credentialId) return MapEntry(company.id, sharing);
    try {
      final data = await api.sendRaw(
        'GET',
        '/api/courier/me',
        null,
        server: company.serverUrl,
        bearer: company.token,
      );
      return MapEntry(company.id, CourierHome.fromJson(data).courier.sharing);
    } on ApiException {
      return MapEntry(company.id, null);
    }
  }

  /// One page of what was done for [company] since [from].
  Future<HistoryPage> historyPage(
    Credential company, {
    required int from,
    String status = 'all',
    String? cursor,
    int limit = 30,
  }) async {
    final query = Uri(
      queryParameters: {'from': '$from', 'status': status, 'limit': '$limit', 'cursor': ?cursor},
    ).query;
    final data = await api.sendRaw(
      'GET',
      '/api/courier/history?$query',
      null,
      server: company.serverUrl,
      bearer: company.token,
    );
    return HistoryPage.fromJson(data, company.business);
  }

  int get now => _clock();

  /// Leaves one company and erases its data; the others are untouched.
  Future<void> removeCredential(String id, {bool tellServer = true}) async {
    Credential? target;
    for (final item in vault.items) {
      if (item.id == id) target = item;
    }
    if (target == null) return;
    final current = id == credentialId;
    if (tellServer) {
      try {
        await api.leave(server: target.serverUrl, bearer: target.token);
      } on ApiException {
        // Offline, waiting or already revoked: the local credential is still destroyed.
      }
    }
    if (current) {
      await _deactivate();
      // The legacy database is the default file, so it is emptied instead of deleted.
      await queue.exclusive(() async {
        await store.clearQueue();
        await store.clearCacheAndEvents();
      });
    }
    await vault.remove(id);
    if (current) {
      await _activate(vault.selected);
      if (vault.selected == null) {
        await prefs.clearConsent();
        consentVersion = '';
        consentedAt = null;
      }
    }
    if (target.scope.isNotEmpty) await store.deleteScope(target.scope);
    notifyListeners();
  }

  void dismissAccessEnded() {
    accessEnded = null;
    notifyListeners();
  }

  /// The company suspended this driver or has not approved this phone yet.
  Future<void> _block(String code) async {
    access = code;
    await _stopTracking();
    live.disconnect();
    _clearOperation();
    await store.clearCacheAndEvents();
    notifyListeners();
  }

  void _startTimers() {
    _timer?.cancel();
    if (!pollingEnabled) return;
    _timer = Timer.periodic(pollEvery, (_) async {
      if (authenticated && (blocked || !liveConnected)) {
        await refresh(silent: true);
      }
      if (pendingCount > 0 || pendingPositionCount > 0) {
        unawaited(_syncNow());
      }
      unawaited(flushPendingOffline());
    });
  }

  Future<void> _loadCache() async {
    try {
      final rawHome = await store.getCache('home');
      if (rawHome != null) {
        home = CourierHome.fromJson(jsonDecode(rawHome));
      }
      final rawRoute = await store.getCache('route');
      if (rawRoute != null) {
        assignedPlan = AssignedPlan.fromJson(jsonDecode(rawRoute));
        _seenPlanSignature = '${assignedPlan!.id}:${assignedPlan!.assignedAt}';
      }
      events = await store.recentEvents(40);
      _reconcileStatuses();
      await _syncTracking();
    } on FormatException {
      // Corrupted cache entries are simply ignored; the server is the source of truth.
    }
  }

  // ---------------------------------------------------------------- pairing

  Future<bool> setServerUrl(String raw) async {
    final normalized = normalizeServerUrl(raw);
    if (normalized == null) return false;
    _pairingServer = normalized;
    if (!authenticated) api.baseUrl = normalized;
    await prefs.setServerUrl(normalized);
    notifyListeners();
    return true;
  }

  Future<PairInfo?> validatePairCode(String code) async {
    final trimmed = code.trim().toUpperCase();
    if (!RegExp(r'^[A-Z0-9]{8}$').hasMatch(trimmed)) {
      pairingError = 'invalid_pairing';
      pairingInfo = null;
      notifyListeners();
      return null;
    }
    pairingBusy = true;
    pairingError = null;
    notifyListeners();
    try {
      pairingInfo = await api.pairLookup(trimmed, server: _pairingServer);
      return pairingInfo;
    } on ApiException catch (failure) {
      pairingInfo = null;
      pairingError = failure.code;
      return null;
    } finally {
      pairingBusy = false;
      notifyListeners();
    }
  }

  void clearPairingError() {
    if (pairingError == null) return;
    pairingError = null;
    notifyListeners();
  }

  void resetPairingValidation() {
    if (pairingError == null && pairingInfo == null) return;
    pairingError = null;
    pairingInfo = null;
    notifyListeners();
  }

  /// Redeems a code and adds that company next to the ones already credentialed.
  Future<bool> pairDevice(String code, {String? serverUrl, bool consent = false}) async {
    if (!consent) {
      pairingError = 'consent_required';
      notifyListeners();
      return false;
    }
    if (serverUrl != null && !await setServerUrl(serverUrl)) {
      pairingError = 'invalid_server';
      notifyListeners();
      return false;
    }
    pairingEnrolling = true;
    pairingError = null;
    notifyListeners();
    try {
      final enrolment = await api.enroll(
        code,
        deviceId: vault.deviceId,
        deviceName: await deviceInfo.name(),
        server: _pairingServer,
      );
      consentVersion = '1';
      consentedAt = _clock();
      await prefs.recordConsent(consentVersion, consentedAt!);
      pairingInfo = null;
      accessEnded = null;
      final previous = vault.selected;
      if (previous != null && previous.id != enrolment.courierId) await _leaveOnline(previous);
      await _deactivate();
      await vault.put(
        Credential(
          id: enrolment.courierId,
          token: enrolment.token,
          serverUrl: _pairingServer,
          business: enrolment.business,
          courierName: enrolment.courierName,
        ),
      );
      if (enrolment.pending) access = 'pending_approval';
      await _activate(vault.selected);
      return true;
    } on ApiException catch (failure) {
      pairingError = failure.code;
      return false;
    } finally {
      pairingEnrolling = false;
      notifyListeners();
    }
  }

  Future<void> leaveDevice() async {
    final id = credentialId;
    if (id != null) await removeCredential(id);
  }

  Future<void> _handleUnauthorized(String code) async {
    final current = vault.selected;
    if (current == null) return;
    accessEnded = (code: code, business: current.business);
    await removeCredential(current.id, tellServer: false);
  }

  // --------------------------------------------------------------- refresh

  /// Never awaited by the screen: the route shows first, the areas join it when they arrive.
  Future<void> _loadRiskLayer() async {
    if (await riskLayer.load(riskRevision) && !_disposed) notifyListeners();
  }

  Future<void> refresh({bool silent = false}) async {
    final epoch = _epoch;
    if (!authenticated || _refreshingEpoch == epoch) return;
    _refreshingEpoch = epoch;
    if (!silent) loading = loading && home == null;
    try {
      final rawHome = await api.meRaw();
      final parsedHome = CourierHome.fromJson(rawHome);
      final rawRoute = await api.routeRaw();
      if (epoch != _epoch) return;
      final rawPlan = rawRoute['plan'];
      final parsedPlan = rawPlan is Map<String, dynamic> ? AssignedPlan.fromJson(rawPlan) : null;
      final restored = blocked;
      access = 'active';
      home = parsedHome;
      assignedPlan = parsedPlan;
      await _receiveProposal(RouteProposal.fromJson(rawRoute['proposal']));
      offline = false;
      errorCode = null;
      final current = vault.selected;
      if (current != null &&
          (current.business != parsedHome.business ||
              current.courierName != parsedHome.courier.name)) {
        await vault.update(current.named(parsedHome.business, parsedHome.courier.name));
      }
      await store.putCache('home', jsonEncode(rawHome));
      if (parsedPlan != null) {
        await store.putCache('route', jsonEncode(parsedPlan.toJson()));
      } else {
        await store.deleteCache('route');
      }
      _reconcileStatuses();
      await _announcePlanIfNew(parsedPlan);
      await _syncTracking();
      if (restored) {
        live.connect();
        unawaited(_syncNow());
      }
      unawaited(flushPendingOffline());
      unawaited(_loadRiskLayer());
    } on ApiException catch (failure) {
      if (epoch != _epoch) return;
      if (failure.status == 401) {
        await _handleUnauthorized(failure.code);
      } else if (failure.code == 'suspended' || failure.code == 'pending_approval') {
        await _block(failure.code);
      } else if (failure.offline) {
        offline = true;
      } else {
        errorCode = failure.code;
      }
    } finally {
      if (_refreshingEpoch == epoch) _refreshingEpoch = null;
      if (!silent) loading = false;
      notifyListeners();
    }
  }

  void _reconcileStatuses() {
    final orders = home?.orders ?? const <CourierOrder>[];
    final byId = {for (final order in orders) order.id: order};
    _localStatus.removeWhere((orderId, override) {
      final server = byId[orderId];
      if (server == null) return true;
      return _lifecycleIndex(server.status) >= _lifecycleIndex(override) ||
          server.status == 'delivered' ||
          server.status == 'failed' ||
          server.status == 'canceled';
    });
    final activeIds = {
      for (final order in orders)
        if (!statusView(order).done) order.id,
    };
    final activeKeys = {
      for (final order in orders)
        if (activeIds.contains(order.id)) ...['${order.id}:pickup', '${order.id}:dropoff'],
    };
    _completedStops.removeWhere((key) => key.startsWith('order:') && !activeKeys.contains(key));
    for (final order in orders) {
      final view = statusView(order);
      if (view.done) geofence.clearOrder(order.id);
    }
    final sharingServer = home?.courier.sharing;
    if (_sharingOverride != null && sharingServer == _sharingOverride) {
      _sharingOverride = null;
    }
  }

  int _lifecycleIndex(String status) {
    const order = [
      'assigned',
      'en_route_pickup',
      'picked_up',
      'en_route_dropoff',
      'arrived',
      'delivered',
    ];
    final idx = order.indexOf(status);
    if (idx >= 0) return idx;
    if (status == 'failed' || status == 'canceled') return 6;
    return 0;
  }

  Future<void> _announcePlanIfNew(AssignedPlan? plan) async {
    if (plan == null) return;
    final signature = '${plan.id}:${plan.assignedAt}';
    if (_seenPlanSignature == signature) return;
    _seenPlanSignature = signature;
    _completedStops.removeWhere((key) => key.startsWith('plan:'));
    if (plan.needsAck) {
      await _addLocalEvent('route_assigned', plan.name, orderId: null);
    }
  }

  Future<void> _receiveProposal(RouteProposal? next) async {
    final previous = proposal;
    proposal = next;
    if (next != null) {
      proposalEnded = null;
      if (previous?.id != next.id) {
        await _addLocalEvent('route_proposed', next.orderLabel ?? '', orderId: null);
      }
    } else if (previous != null) {
      proposalEnded = previous.expiresAt <= _clock() ? 'expired' : 'withdrawn';
    }
  }

  void dismissProposalEnded() {
    proposalEnded = null;
    notifyListeners();
  }

  /// Returns null when the answer was recorded, otherwise the error code.
  Future<String?> answerProposal({required bool accept, String? reason, String note = ''}) async {
    final current = proposal;
    if (current == null) return 'proposal_closed';
    String? failure;
    try {
      await api.answerProposal(current.id, accept: accept, reason: reason, note: note);
    } on ApiException catch (error) {
      // Offline keeps the card: the driver can try again before it expires.
      if (error.offline) return 'network';
      failure = error.code;
    }
    proposal = null;
    if (failure == null) {
      await _addLocalEvent(
        accept ? 'route_accepted' : 'route_declined',
        current.orderLabel ?? '',
        orderId: null,
      );
    }
    notifyListeners();
    await refresh(silent: true);
    return failure;
  }

  Future<void> acceptNewRoute() async {
    final plan = assignedPlan;
    if (plan == null) return;
    _ackedPlanId = plan.id;
    _ackedPlanAssignedAt = plan.assignedAt;
    await prefs.setLastAckPlan(plan.id, plan.assignedAt);
    await queue.enqueueAction(
      kind: 'route_ack',
      method: 'POST',
      path: '/api/courier/route/ack',
      body: {'planId': plan.id},
      label: plan.name,
    );
    notifyListeners();
    await _syncNow();
  }

  // ------------------------------------------------------------- live hub

  void _onConnection(bool connected) {
    liveConnected = connected;
    if (connected) {
      unawaited(refresh(silent: true));
      unawaited(_syncNow());
      unawaited(flushPendingOffline());
    }
    notifyListeners();
  }

  void _onLiveEvent(LiveEvent event) {
    switch (event.type) {
      case 'chat':
        final raw = event.data['message'];
        if (raw is Map<String, dynamic>) {
          _applyIncomingMessage(ChatMessage.fromJson(raw));
        }
      case 'risk':
        riskRevision += 1;
        unawaited(_loadRiskLayer());
        notifyListeners();
      case 'credential':
      case 'assignment':
      case 'route_reordered':
      case 'route_ack':
      case 'route_proposal':
      case 'order':
      case 'courier':
      case 'order_assigned':
      case 'order_canceled':
      case 'pod':
      case 'occurrence':
      case 'geofence':
        unawaited(refresh(silent: true));
      default:
        break;
    }
  }

  void _applyIncomingMessage(ChatMessage message) {
    final key = message.orderId ?? '';
    final thread = threads[key];
    if (thread != null) {
      if (thread.messages.any((m) => m.id == message.id)) return;
      threads[key] = ChatThread(messages: [...thread.messages, message], unread: thread.unread);
    }
    if (!message.fromCourier) {
      unread[key] = (unread[key] ?? 0) + 1;
    }
    notifyListeners();
  }

  // --------------------------------------------------------------- tracking

  Future<void> _syncTracking() async {
    if (_disposed) return;
    final should = shouldTrack;
    if (!should) {
      await _stopTracking();
      return;
    }
    if (_trackingSubscription != null || _startingTracking) return;
    _startingTracking = true;
    final epoch = _epoch;
    final permitted = await location.allowed();
    _startingTracking = false;
    if (_disposed || epoch != _epoch || !shouldTrack) return;
    if (!permitted) {
      locationDenied = true;
      notifyListeners();
      return;
    }
    locationDenied = false;
    _trackingSubscription = location
        .fixes(title: notificationTitle, text: notificationText)
        .listen(
          _onFix,
          onError: (_) {
            locationDenied = true;
            notifyListeners();
          },
        );
    notifyListeners();
  }

  Future<void> requestLocationPermission() async {
    final permitted = await location.allowed();
    if (!permitted) {
      await location.openSettings();
    }
    await _syncTracking();
    notifyListeners();
  }

  Future<void> _stopTracking() async {
    // Delivery stops at once; waiting for the platform side would only delay the switch.
    final subscription = _trackingSubscription;
    _trackingSubscription = null;
    unawaited(subscription?.cancel());
    _lastQueuedPoint = null;
    _lastQueuedAt = null;
    _lastQueuedStopped = null;
  }

  void _onFix(Fix fix) {
    position = fix.point;
    positionAccuracy = fix.accuracy;
    positionAt = fix.at;
    _lastFix = fix;
    if (fix.isMocked) _mockSeen = true;
    _checkGeofence(fix);
    // Stopping and setting off are sent at once, not at the next distance or time mark.
    final stopped = fix.speedMps == null ? _lastQueuedStopped : fix.speedMps! < 1;
    final flipped = _lastQueuedStopped != null && stopped != _lastQueuedStopped;
    if (flipped || worthSending(_lastQueuedPoint, fix.point, fix.at, _lastQueuedAt)) {
      _lastQueuedStopped = stopped;
      _lastQueuedPoint = fix.point;
      _lastQueuedAt = fix.at;
      unawaited(_queuePosition(fix));
    }
    notifyListeners();
  }

  Future<void> _queuePosition(Fix fix) async {
    await queue.enqueuePosition(
      lat: fix.point.lat,
      lng: fix.point.lng,
      accuracy: fix.accuracy.clamp(0, 5000).toDouble(),
      at: fix.at,
      isMocked: fix.isMocked,
      provider: fix.provider,
      speedMps: fix.speedMps,
      heading: fix.heading,
    );
    await _refreshQueueState();
    notifyListeners();
    _requestSync();
  }

  void _checkGeofence(Fix fix) {
    final orders = home?.orders ?? const <CourierOrder>[];
    for (final order in orders) {
      final view = statusView(order);
      final events = geofence.check(view, fix.point, fix.at);
      for (final event in events) {
        geofenceNotice = event;
        unawaited(
          _addLocalEvent(
            'geofence',
            event.kind == 'arrived_pickup'
                ? 'arrived_pickup:${event.label}'
                : 'arrived_dropoff:${event.label}',
            orderId: event.orderId,
          ),
        );
      }
    }
  }

  void dismissGeofenceNotice() {
    geofenceNotice = null;
    notifyListeners();
  }

  Future<void> setSharing(bool on) async {
    if (!authenticated) return;
    _sharingOverride = on;
    if (!on) {
      // Privacy: pausing stops uploads and discards unsent points immediately.
      await queue.discardPositions();
    }
    await queue.enqueueAction(
      kind: 'sharing',
      method: 'POST',
      path: '/api/courier/sharing',
      body: {'sharing': on},
      label: '',
    );
    notifyListeners();
    await _syncNow();
    await _syncTracking();
    notifyListeners();
  }

  // ------------------------------------------------------------ order actions

  Future<ActionResult> _submitAction({
    required String kind,
    required String method,
    required String path,
    Map<String, dynamic>? body,
    String? orderId,
    String label = '',
  }) async {
    final id = await queue.enqueueAction(
      kind: kind,
      method: method,
      path: path,
      body: body,
      orderId: orderId,
      label: label,
    );
    await _syncNow();
    final stored = await store.actionById(id);
    await _refreshQueueState();
    final ActionResult result;
    if (stored == null) {
      result = ActionResult(actionId: id, sent: true);
    } else if (stored.status == 'failed') {
      result = ActionResult(actionId: id, error: stored.error, attemptsLeft: stored.attemptsLeft);
    } else {
      result = ActionResult(actionId: id, queued: true);
    }
    notifyListeners();
    return result;
  }

  /// Where the phone was at a check-in, when a recent fix exists. Never a guessed point.
  Map<String, dynamic> _checkinBody() {
    final fix = _lastFix;
    if (fix == null || _clock() - fix.at > _fixFreshMs) return const <String, dynamic>{};
    return {'lat': fix.point.lat, 'lng': fix.point.lng, 'capturedAt': fix.at, ...fix.evidence};
  }

  /// After a mocked fix the server waits for a real position before accepting a delivery.
  Future<void> _sendRealPosition(Fix fix) async {
    await queue.enqueuePosition(
      lat: fix.point.lat,
      lng: fix.point.lng,
      accuracy: fix.accuracy.clamp(0, 5000).toDouble(),
      at: fix.at,
      isMocked: false,
      provider: fix.provider,
      speedMps: fix.speedMps,
      heading: fix.heading,
    );
    await _syncNow();
  }

  Future<ActionResult> startToPickup(CourierOrder order) async {
    final result = await _submitAction(
      kind: 'en_route_pickup',
      method: 'POST',
      path: '/api/courier/orders/${order.id}/en-route-pickup',
      body: _checkinBody(),
      orderId: order.id,
      label: order.label,
    );
    if (result.ok) {
      _localStatus[order.id] = 'en_route_pickup';
      notifyListeners();
    }
    return result;
  }

  void _markPlanStops(String orderId, {required String type}) {
    for (final stop in assignedPlan?.stops ?? const <PlanStop>[]) {
      if (stop.orderId == orderId && stop.type == type) {
        _completedStops.add('plan:${stop.id}');
      }
    }
  }

  /// Where the phone is compared with the store of [order].
  Future<PickupCheck> checkPickup(CourierOrder order) async =>
      PickupCheck.of(await currentFix(), order.store, _clock());

  Future<ActionResult> confirmPickup(CourierOrder order, {PickupCheck? check}) async {
    final fix = check?.fix;
    final result = await _submitAction(
      kind: 'pickup',
      method: 'POST',
      path: '/api/courier/orders/${order.id}/pickup',
      body: {
        ..._checkinBody(),
        if (fix != null) ...{
          'lat': fix.point.lat,
          'lng': fix.point.lng,
          'capturedAt': fix.at,
          ...fix.evidence,
        },
        ...?check?.fields,
      },
      orderId: order.id,
      label: order.label,
    );
    if (result.ok) {
      _localStatus[order.id] = 'picked_up';
      _completedStops.add('order:${order.id}:pickup');
      _markPlanStops(order.id, type: 'pickup');
      geofence.clearOrder(order.id);
      notifyListeners();
    }
    return result;
  }

  Future<ActionResult> startDelivery(CourierOrder order) async {
    final result = await _submitAction(
      kind: 'en_route_dropoff',
      method: 'POST',
      path: '/api/courier/orders/${order.id}/en-route-dropoff',
      body: _checkinBody(),
      orderId: order.id,
      label: order.label,
    );
    if (result.ok) {
      _localStatus[order.id] = 'en_route_dropoff';
      notifyListeners();
    }
    return result;
  }

  Future<ActionResult> confirmArrival(CourierOrder order) async {
    final result = await _submitAction(
      kind: 'arrive',
      method: 'POST',
      path: '/api/courier/orders/${order.id}/arrive',
      body: _checkinBody(),
      orderId: order.id,
      label: order.label,
    );
    if (result.ok) {
      _localStatus[order.id] = 'arrived';
      notifyListeners();
    }
    return result;
  }

  Future<ActionResult> submitPod(
    CourierOrder order, {
    required String pin,
    required String receivedBy,
    required String photo,
    required String signature,
    double? lat,
    double? lng,
    int? capturedAt,
  }) async {
    var fix = await currentFix();
    if (_mockSeen) {
      // The tracked fix may still be the mocked one: ask the phone again.
      final fresh = await location.current();
      if (fresh != null) fix = fresh;
      if (fix != null && !fix.isMocked) await _sendRealPosition(fix);
    }
    final result = await _submitAction(
      kind: 'pod',
      method: 'POST',
      path: '/api/courier/orders/${order.id}/pod',
      body: {
        'pin': pin,
        'receivedBy': receivedBy.trim(),
        'photo': photo,
        'signature': signature,
        if (lat != null && lng != null) ...{'lat': lat, 'lng': lng},
        'capturedAt': capturedAt ?? _clock(),
        ...?fix?.evidence,
      },
      orderId: order.id,
      label: order.label,
    );
    if (result.error == 'mock_gps') _mockSeen = true;
    if (result.ok) {
      _mockSeen = false;
      for (final old in failedActions.toList()) {
        if (old.kind == 'pod' && old.orderId == order.id) {
          await queue.dismissFailed(old.clientMutationId);
        }
      }
      await _refreshQueueState();
      _localStatus[order.id] = 'delivered';
      _completedStops.add('order:${order.id}:dropoff');
      _markPlanStops(order.id, type: 'dropoff');
      geofence.clearOrder(order.id);
      await _syncTracking();
      notifyListeners();
    }
    return result;
  }

  Future<ActionResult> reportIssue(
    CourierOrder order, {
    required String reason,
    required String note,
    String? photo,
    double? lat,
    double? lng,
  }) async {
    final result = await _submitAction(
      kind: 'issue',
      method: 'POST',
      path: '/api/courier/orders/${order.id}/issue',
      body: {
        'reason': reason,
        'note': note.trim(),
        'photo': ?photo,
        if (lat != null && lng != null) ...{'lat': lat, 'lng': lng},
      },
      orderId: order.id,
      label: order.label,
    );
    return result;
  }

  Future<ActionResult> failDelivery(
    CourierOrder order, {
    required String reason,
    required String reasonText,
    required String note,
    String? photo,
    double? lat,
    double? lng,
  }) async {
    final issueId = await queue.enqueueAction(
      kind: 'issue',
      method: 'POST',
      path: '/api/courier/orders/${order.id}/issue',
      body: {
        'reason': reason,
        'note': note.trim(),
        'photo': ?photo,
        if (lat != null && lng != null) ...{'lat': lat, 'lng': lng},
      },
      orderId: order.id,
      label: order.label,
    );
    final failReason = note.trim().isEmpty ? reasonText : '$reasonText: ${note.trim()}';
    final failId = await queue.enqueueAction(
      kind: 'fail',
      method: 'POST',
      path: '/api/courier/orders/${order.id}/fail',
      body: {
        'reason': failReason.length > 200 ? failReason.substring(0, 200) : failReason,
        'code': reason,
      },
      orderId: order.id,
      label: order.label,
    );
    await _syncNow();
    final issueStored = await store.actionById(issueId);
    final failStored = await store.actionById(failId);
    await _refreshQueueState();
    ActionResult outcome;
    if (failStored?.status == 'failed') {
      outcome = ActionResult(
        actionId: failId,
        error: failStored!.error,
        attemptsLeft: failStored.attemptsLeft,
      );
    } else if (issueStored?.status == 'failed') {
      outcome = ActionResult(
        actionId: issueId,
        error: issueStored!.error,
        attemptsLeft: issueStored.attemptsLeft,
      );
    } else {
      _localStatus[order.id] = 'failed';
      _completedStops.add('order:${order.id}:dropoff');
      _markPlanStops(order.id, type: 'dropoff');
      geofence.clearOrder(order.id);
      outcome = ActionResult(
        actionId: failId,
        sent: failStored == null,
        queued: failStored != null,
      );
      await _syncTracking();
    }
    notifyListeners();
    return outcome;
  }

  Future<void> dismissFailedAction(String actionId) async {
    await queue.dismissFailed(actionId);
    await _refreshQueueState();
    notifyListeners();
  }

  Future<void> retryFailedAction(String actionId) async {
    final action = await store.actionById(actionId);
    if (action != null && action.error == 'mock_gps') {
      // Resending the old body would repeat the mocked evidence.
      final fix = await location.current();
      if (fix == null || fix.isMocked) return;
      await _sendRealPosition(fix);
      await queue.dismissFailed(actionId);
      await queue.enqueueAction(
        kind: action.kind,
        method: action.method,
        path: action.path,
        body: {...?action.body, ...fix.evidence},
        orderId: action.orderId,
        label: action.label,
      );
    } else {
      await queue.retryFailed(actionId);
    }
    await _syncNow();
  }

  // ----------------------------------------------------------------- detour

  static const _fixFreshMs = 2 * 60 * 1000;
  static const chatRetentionMs = 7 * 24 * 60 * 60 * 1000;
  static final _uuidPattern = RegExp(
    r'^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
    caseSensitive: false,
  );

  /// The tracked position when recent, otherwise a new fix. Never a stored or guessed point.
  Future<Fix?> currentFix() async {
    final last = _lastFix;
    if (last != null && _clock() - last.at <= _fixFreshMs) return last;
    return location.current();
  }

  Future<ActionResult> reportDetour({
    required String category,
    required String reason,
    required Fix fix,
    String note = '',
  }) {
    final orderId = currentStop?.orderId;
    final planId = activeRoute?.planId;
    return _submitAction(
      kind: 'detour',
      method: 'POST',
      path: '/api/courier/detours',
      body: {
        'clientId': const Uuid().v4(),
        'category': category,
        'reason': reason,
        if (note.trim().isNotEmpty) 'note': note.trim(),
        'lat': fix.point.lat,
        'lng': fix.point.lng,
        'accuracy': fix.accuracy.clamp(0, 5000).toDouble(),
        if (orderId != null && _uuidPattern.hasMatch(orderId)) 'orderId': orderId,
        if (planId != null && _uuidPattern.hasMatch(planId)) 'routeId': planId,
        'at': _clock(),
      },
      orderId: orderId,
    );
  }

  // -------------------------------------------------------------------- chat

  List<ChatMessage> messagesFor(String? orderId) {
    final key = orderId ?? '';
    final server = threads[key]?.messages ?? const <ChatMessage>[];
    final pending = <ChatMessage>[];
    for (final action in pendingActions) {
      final isOrderChat = action.kind == 'chat_order' && action.orderId == orderId;
      final isShiftChat = action.kind == 'chat_shift' && orderId == null;
      if (!isOrderChat && !isShiftChat) continue;
      final body = action.body?['body'];
      final audio = action.body?['audio'];
      if (body is! String && audio is! String) continue;
      pending.add(
        ChatMessage(
          id: action.clientMutationId,
          orderId: orderId,
          courierId: '',
          sender: 'courier',
          body: body is String ? body : '',
          at: action.createdAt,
          pending: true,
          kind: audio is String ? 'audio' : 'text',
          durationMs: (action.body?['durationMs'] as num?)?.toInt() ?? 0,
          localAudio: audio is String ? audio : null,
        ),
      );
    }
    // Cached threads may still hold days the server has already erased.
    final cutoff = _clock() - chatRetentionMs;
    return [...server.where((message) => message.at >= cutoff), ...pending];
  }

  bool isThreadLoading(String? orderId) => threadLoading[orderId ?? ''] ?? false;

  int unreadFor(String? orderId) => unread[orderId ?? ''] ?? 0;

  Future<void> loadThread(String? orderId, {bool silent = false}) async {
    if (!authenticated) return;
    final key = orderId ?? '';
    if (!silent) threadLoading[key] = true;
    notifyListeners();
    final epoch = _epoch;
    try {
      final raw = await api.messagesRaw(orderId: orderId);
      if (epoch != _epoch) return;
      final thread = ChatThread.fromJson(raw);
      threads[key] = thread;
      unread[key] = thread.unread;
      await store.putCache('chat:$key', jsonEncode(raw));
    } on ApiException catch (failure) {
      if (epoch != _epoch) return;
      if (failure.status == 401) {
        await _handleUnauthorized(failure.code);
      } else if (failure.code == 'suspended' || failure.code == 'pending_approval') {
        await _block(failure.code);
      } else {
        final cached = await store.getCache('chat:$key');
        if (cached != null) {
          try {
            final thread = ChatThread.fromJson(jsonDecode(cached));
            threads[key] = thread;
            unread[key] = thread.unread;
          } on FormatException {
            // Ignore corrupted cache.
          }
        }
        errorCode = failure.offline ? errorCode : failure.code;
      }
    } finally {
      threadLoading[key] = false;
      notifyListeners();
    }
  }

  Future<void> markThreadRead(String? orderId) async {
    final key = orderId ?? '';
    unread[key] = 0;
    notifyListeners();
    if (!authenticated) return;
    try {
      await api.markRead(orderId: orderId);
    } on ApiException {
      // Read receipts are best-effort; the server catches up on the next open.
    }
  }

  Future<ActionResult> sendChat({String? orderId, required String body}) async {
    final text = body.trim();
    if (text.isEmpty) {
      return const ActionResult(actionId: '', error: 'invalid_data');
    }
    return _sendMessage(orderId, {'body': text});
  }

  /// Sends a recorded message; without a network it waits in the offline queue.
  Future<ActionResult> sendVoice({String? orderId, required VoiceClip clip}) =>
      _sendMessage(orderId, {
        'audio': 'data:${clip.mime};base64,${base64Encode(clip.bytes)}',
        'durationMs': clip.durationMs.clamp(voiceMinMs, voiceMaxMs),
      });

  Future<ActionResult> _sendMessage(String? orderId, Map<String, dynamic> content) async {
    final isOrder = orderId != null;
    final result = await _submitAction(
      kind: isOrder ? 'chat_order' : 'chat_shift',
      method: 'POST',
      path: isOrder ? '/api/courier/orders/$orderId/messages' : '/api/courier/messages',
      body: content,
      orderId: orderId,
      label: '',
    );
    if (result.ok && result.sent) {
      await loadThread(orderId, silent: true);
    }
    return result;
  }

  /// Sound of a message: from the queue while pending, from the server afterwards.
  Future<Uint8List?> voiceBytes(ChatMessage message) async {
    final local = message.localAudio;
    if (local != null) return base64Decode(local.substring(local.indexOf(',') + 1));
    try {
      return await api.audioBytes(message.id);
    } on ApiException {
      return null;
    }
  }

  // ------------------------------------------------------------------ events

  Future<void> _addLocalEvent(String kind, String detail, {String? orderId}) async {
    final event = LocalEvent(
      id: _newId(),
      kind: kind,
      orderId: orderId,
      detail: detail,
      at: _clock(),
    );
    await store.addEvent(event);
    events = [event, ...events].take(50).toList();
    notifyListeners();
  }

  // ------------------------------------------------------------ planner nav

  void startPlannerNavigation(PlanResult result) {
    final stops = <RouteStop>[];
    var number = 1;
    for (final stop in result.operationalStops) {
      stops.add(
        RouteStop(
          key: 'planner:${stop.id}:$number',
          number: number,
          kind: stop.type == 'single' ? 'single' : stop.type,
          label: stop.label,
          point: stop.point,
          orderId: stop.orderId,
          planStopId: stop.id,
          parts: stop.parts,
          eta: stop.eta,
          dueBy: stop.dueBy,
          feasible: stop.feasible,
          reason: stop.reason,
        ),
      );
      number += 1;
    }
    plannerRoute = ActiveRoute(
      title: '',
      stops: stops,
      geometry: result.geometry.points,
      fromPlanner: true,
      distanceM: result.distanceM,
      durationS: result.durationS,
    );
    notifyListeners();
    unawaited(_syncTracking());
  }

  void completePlannerStop(RouteStop stop) {
    final route = plannerRoute;
    if (route == null) return;
    final updated = [
      for (final item in route.stops)
        if (item.key == stop.key) item.copyWith(completed: true) else item,
    ];
    plannerRoute = route.copyWith(stops: updated);
    notifyListeners();
  }

  void finishPlannerRoute() {
    plannerRoute = null;
    geofence.reset();
    notifyListeners();
    unawaited(_syncTracking());
  }

  ActiveRoute? get activeRoute {
    if (plannerRoute != null) return plannerRoute;
    final plan = assignedPlan;
    if (plan != null) {
      final operational = plan.operationalStops;
      final stops = <RouteStop>[];
      for (var i = 0; i < operational.length; i += 1) {
        final stop = operational[i];
        final rawOrder = planStopOrder(stop);
        final view = rawOrder == null ? null : statusView(rawOrder);
        var completed = stop.completed || _completedStops.contains('plan:${stop.id}');
        if (stop.type == 'pickup' && view != null && view.pickedUp) completed = true;
        if (stop.type == 'dropoff' && view != null && view.status == 'delivered') completed = true;
        stops.add(
          RouteStop(
            key: 'plan:${stop.id}',
            number: i + 1,
            kind: stop.type,
            label: stop.label,
            point: stop.point,
            orderId: stop.orderId,
            planStopId: stop.id,
            parts: stop.parts,
            order: view,
            // Stops added on the road have no estimate.
            eta: stop.eta > 0 ? stop.eta : null,
            dueBy: stop.dueBy,
            feasible: stop.feasible,
            reason: stop.reason,
            completed: completed,
          ),
        );
      }
      final geometry = plan.geometry?.points ?? const <GeoPoint>[];
      return ActiveRoute(
        title: plan.name,
        stops: stops,
        geometry: geometry.isNotEmpty ? geometry : [for (final s in stops) s.point],
        fromPlanner: false,
        planId: plan.id,
        distanceM: plan.distanceM,
        durationS: plan.durationS,
      );
    }
    final orders = home?.orders.map(statusView).where((o) => !o.done).toList() ?? const [];
    if (orders.isEmpty) return null;
    final stops = <RouteStop>[];
    var number = 1;
    for (final order in orders) {
      if (order.atPickup) {
        stops.add(
          RouteStop(
            key: 'order:${order.id}:pickup',
            number: number,
            kind: 'pickup',
            label: order.storeName,
            point: order.store,
            orderId: order.id,
            order: order,
            dueBy: order.dueAt,
            completed: _completedStops.contains('order:${order.id}:pickup'),
          ),
        );
        number += 1;
      }
      if (order.atDropoff) {
        stops.add(
          RouteStop(
            key: 'order:${order.id}:dropoff',
            number: number,
            kind: 'dropoff',
            label: '${order.label} · ${order.customer}',
            point: order.dest,
            orderId: order.id,
            order: order,
            dueBy: order.dueAt,
            completed: _completedStops.contains('order:${order.id}:dropoff'),
          ),
        );
        number += 1;
      }
    }
    if (stops.isEmpty) return null;
    final geometry = <GeoPoint>[];
    for (final order in orders) {
      for (final point in order.route) {
        if (geometry.isEmpty || geometry.last != point) geometry.add(point);
      }
    }
    return ActiveRoute(
      title: '',
      stops: stops,
      geometry: geometry.isNotEmpty ? geometry : [for (final s in stops) s.point],
      fromPlanner: false,
    );
  }

  CourierOrder? planStopOrder(PlanStop stop) {
    if (stop.orderId == null) return null;
    final raw = home?.orderById(stop.orderId);
    if (raw == null) return null;
    return statusView(raw);
  }

  RouteStop? get currentStop {
    final route = activeRoute;
    if (route == null) return null;
    for (final stop in route.stops) {
      if (!stop.completed) return stop;
    }
    return null;
  }

  // --------------------------------------------------------------------- sync

  void _requestSync() {
    if (_syncing) {
      _syncAgain = true;
      return;
    }
    unawaited(_syncNow());
  }

  Future<void> syncNow() => _syncNow();

  Future<void> _syncNow() async {
    if (_syncing || !authenticated || blocked) return;
    _syncing = true;
    syncing = true;
    notifyListeners();
    final epoch = _epoch;
    SyncReport? report;
    try {
      final battery = await location.battery();
      if (epoch != _epoch) return;
      report = await queue.sync(battery: battery);
      if (epoch != _epoch) return;
      if (report.unauthorized) {
        await _handleUnauthorized(report.code ?? 'unauthenticated');
        return;
      }
      if (report.code != null) {
        await _block(report.code!);
        return;
      }
      if (report.offline) {
        offline = true;
      } else if (report.sentActions + report.sentPositions > 0) {
        offline = false;
      }
      await _refreshQueueState();
      if (report.sentActions > 0) {
        await _reloadLoadedThreads();
        await refresh(silent: true);
      } else if (report.sentPositions > 0) {
        // Home state is unchanged by positions; labels/ETA update on the next poll.
      }
    } finally {
      _syncing = false;
      syncing = false;
      notifyListeners();
      if (_syncAgain) {
        _syncAgain = false;
        if (report == null || report.code == null) _requestSync();
      }
    }
  }

  Future<void> _reloadLoadedThreads() async {
    for (final key in threads.keys.toList()) {
      await loadThread(key.isEmpty ? null : key, silent: true);
    }
  }

  Future<void> _refreshQueueState({bool skipStore = false}) async {
    if (skipStore) {
      pendingCount = 0;
      pendingPositionCount = 0;
      pendingActionCount = 0;
      pendingActions = const [];
      failedActions = const [];
      return;
    }
    final actions = await queue.pendingActions();
    final failed = await queue.failedActions();
    final positions = await queue.pendingPositionCount();
    pendingActions = actions;
    failedActions = failed;
    pendingActionCount = actions.length;
    pendingPositionCount = positions;
    pendingCount = actions.length + positions;
  }

  /// Used by screens to show a localized action name for queued items.
  String actionLabelKey(PendingAction action) => 'action.${action.kind}';

  /// Requests in flight may answer after the app is gone.
  @override
  void notifyListeners() {
    if (!_disposed) super.notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    _timer?.cancel();
    _trackingSubscription?.cancel();
    _liveSub?.cancel();
    _connSub?.cancel();
    unawaited(live.dispose());
    unawaited(recorder.dispose());
    playback.dispose();
    super.dispose();
  }
}
