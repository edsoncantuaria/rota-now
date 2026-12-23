import 'dart:async';

import 'package:flutter/widgets.dart';

import '../core/geo.dart';
import '../core/i18n.dart';
import '../data/prefs.dart';
import '../models/models.dart';
import '../state/courier_controller.dart';
import 'proposal_notifier.dart';

/// Only a proposal the driver has not had on screen, arriving while the app is away.
bool shouldAnnounce({
  required bool inBackground,
  required RouteProposal? proposal,
  required String? seenId,
  required int now,
}) => inBackground && proposal != null && proposal.id != seenId && proposal.expiresAt > now;

/// Turns a route proposal received in the background into a local notification.
class ProposalAlerts extends ChangeNotifier with WidgetsBindingObserver {
  ProposalAlerts({
    required this.controller,
    required this.notifier,
    required this.prefs,
    required this.language,
    int Function()? clock,
  }) : _clock = clock ?? (() => DateTime.now().millisecondsSinceEpoch);

  final CourierController controller;
  final ProposalNotifier notifier;
  final PrefsStore prefs;
  final String Function() language;
  final int Function() _clock;

  bool permitted = false;
  bool _background = false;
  bool _announced = false;
  String? _seenId;
  Future<void> _queue = Future<void>.value();

  /// Offered once, when a route is running and notifications are off.
  bool get shouldExplain => !permitted && !prefs.alertsAsked && controller.currentStop != null;

  Future<void> start() async {
    WidgetsBinding.instance.addObserver(this);
    controller.addListener(_onChange);
    permitted = await notifier.enabled();
    notifyListeners();
  }

  Future<void> allow() async {
    await prefs.setAlertsAsked();
    await notifier.requestPermission();
    permitted = await notifier.enabled();
    notifyListeners();
  }

  Future<void> decline() async {
    await prefs.setAlertsAsked();
    notifyListeners();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    unawaited(handleLifecycle(state));
  }

  Future<void> handleLifecycle(AppLifecycleState state) async {
    if (state == AppLifecycleState.inactive) return;
    _background = state != AppLifecycleState.resumed;
    await _apply();
    if (!_background) {
      // The permission may have changed in the system settings.
      permitted = await notifier.enabled();
      notifyListeners();
    }
  }

  void _onChange() => unawaited(_apply());

  Future<void> _apply() => _queue = _queue.then((_) async {
    final proposal = controller.proposal;
    final now = _clock();
    if (shouldAnnounce(
      inBackground: _background,
      proposal: proposal,
      seenId: _seenId,
      now: now,
    )) {
      _seenId = proposal!.id;
      if (!await notifier.enabled()) return;
      final t = AppStrings(language());
      await notifier.show(
        title: t('proposal.title'),
        body: [
          if (proposal.orderLabel != null) proposal.orderLabel!,
          t('proposal.until', {'time': formatClock(proposal.expiresAt)}),
        ].join(' · '),
        expiresIn: Duration(milliseconds: proposal.expiresAt - now),
      );
      _announced = true;
      return;
    }
    if (!_background && proposal != null) _seenId = proposal.id;
    // Answered, withdrawn, expired or now on screen: the notification has nothing left to say.
    if (_announced && (!_background || proposal == null)) {
      _announced = false;
      await notifier.cancel();
    }
  });

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    controller.removeListener(_onChange);
    super.dispose();
  }
}
