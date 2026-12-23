import 'dart:async';

import 'package:flutter/widgets.dart';

import '../core/geo.dart';
import '../core/i18n.dart';
import '../data/prefs.dart';
import '../state/courier_controller.dart';
import 'floating_platform.dart';

enum FloatingSurface { none, bubble, notice }

/// Outside the app with a route running: the window when allowed, a notification otherwise.
FloatingSurface surfaceFor({
  required bool inBackground,
  required bool routeActive,
  required bool permitted,
}) {
  if (!inBackground || !routeActive) return FloatingSurface.none;
  return permitted ? FloatingSurface.bubble : FloatingSurface.notice;
}

/// Next stop, distance and ETA from what the app knows; nothing is estimated here.
FloatingContent? floatingContent(CourierController controller, AppStrings t) {
  final stop = controller.currentStop;
  if (stop == null || !controller.authenticated || controller.blocked) return null;
  final position = controller.position;
  final eta = stop.eta;
  final order = stop.order;
  return FloatingContent(
    title: stop.label,
    detail: [
      if (position != null) formatDistance(haversineM(position, stop.point).round()),
      if (eta != null) 'ETA ${formatClock(eta)}',
    ].join(' · '),
    status: [
      controller.businessName,
      if (controller.proposal != null) t('proposal.title'),
      if (order != null) t('status.${order.status}'),
      if (!controller.sharing) t('share.short.paused'),
    ].where((part) => part.isNotEmpty).join(' · '),
  );
}

/// Follows the app lifecycle and the active route.
class FloatingModeController extends ChangeNotifier with WidgetsBindingObserver {
  FloatingModeController({
    required this.controller,
    required this.platform,
    required this.prefs,
    required this.language,
  });

  final CourierController controller;
  final FloatingPlatform platform;
  final PrefsStore prefs;
  final String Function() language;

  bool permitted = false;
  bool _background = false;
  FloatingSurface surface = FloatingSurface.none;
  FloatingContent? _shown;
  Future<void> _queue = Future<void>.value();

  /// The explanation is offered once, when a route is running without the permission.
  bool get shouldExplain =>
      !permitted && !prefs.floatingAsked && controller.currentStop != null;

  Future<void> start() async {
    WidgetsBinding.instance.addObserver(this);
    controller.addListener(_onChange);
    permitted = await platform.canDraw();
    notifyListeners();
  }

  Future<void> allow() async {
    await prefs.setFloatingAsked();
    await platform.requestNotifications();
    await platform.openPermission();
    notifyListeners();
  }

  /// Declined: the route stays visible as a notification.
  Future<void> decline() async {
    await prefs.setFloatingAsked();
    await platform.requestNotifications();
    notifyListeners();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    unawaited(handleLifecycle(state));
  }

  Future<void> handleLifecycle(AppLifecycleState state) async {
    if (state == AppLifecycleState.inactive) return;
    _background = state != AppLifecycleState.resumed;
    permitted = await platform.canDraw();
    await _apply();
    notifyListeners();
  }

  void _onChange() => unawaited(_apply());

  Future<void> _apply() => _queue = _queue.then((_) async {
    final content = floatingContent(controller, AppStrings(language()));
    final next = surfaceFor(
      inBackground: _background,
      routeActive: content != null,
      permitted: permitted,
    );
    if (next == surface && (next == FloatingSurface.none || content == _shown)) return;
    if (next != surface && surface != FloatingSurface.none) await platform.hide();
    surface = next;
    _shown = content;
    if (next == FloatingSurface.bubble) await platform.showBubble(content!);
    if (next == FloatingSurface.notice) await platform.showNotice(content!);
  });

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    controller.removeListener(_onChange);
    super.dispose();
  }
}
