import 'package:flutter/widgets.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rotanow_courier/notify/proposal_alerts.dart';
import 'package:rotanow_courier/notify/proposal_notifier.dart';
import 'package:rotanow_courier/realtime/live_channel.dart';

import 'fakes.dart';

class FakeNotifier implements ProposalNotifier {
  bool allowed = true;
  final shown = <String>[];
  int cancels = 0;

  @override
  Future<bool> enabled() async => allowed;

  @override
  Future<void> requestPermission() async => allowed = true;

  @override
  Future<void> show({
    required String title,
    required String body,
    required Duration expiresIn,
  }) async => shown.add('$title | $body');

  @override
  Future<void> cancel() async => cancels += 1;
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  late Harness h;
  late FakeNotifier notifier;
  late ProposalAlerts alerts;

  Future<void> settle() async {
    for (var i = 0; i < 20; i += 1) {
      await Future<void>.delayed(const Duration(milliseconds: 5));
    }
  }

  Future<void> propose() async {
    h.backend.proposalJson = FakeBackend.routeProposalJson();
    h.live.emit(const LiveEvent('route_proposal', {'proposalId': 'prop-1'}));
    await settle();
  }

  setUp(() async {
    h = Harness();
    await h.init();
    await h.controller.boot();
    notifier = FakeNotifier();
    alerts = ProposalAlerts(
      controller: h.controller,
      notifier: notifier,
      prefs: h.prefs,
      language: () => 'en',
      clock: () => 1700000200000,
    );
    await alerts.start();
  });

  tearDown(() async {
    alerts.dispose();
    await h.dispose();
  });

  test('notifies once a proposal that arrives in the background', () async {
    await alerts.handleLifecycle(AppLifecycleState.paused);
    await propose();
    await propose();
    expect(notifier.shown, hasLength(1));
    expect(notifier.shown.single, startsWith('Route change proposed | RN-0007 · Answer until'));

    await alerts.handleLifecycle(AppLifecycleState.resumed);
    await settle();
    expect(notifier.cancels, 1);
  });

  test('stays quiet in the foreground, also after leaving', () async {
    await propose();
    await alerts.handleLifecycle(AppLifecycleState.paused);
    await settle();
    expect(notifier.shown, isEmpty);
  });

  test('cancels the notification when dispatch withdraws', () async {
    await alerts.handleLifecycle(AppLifecycleState.paused);
    await propose();
    h.backend.proposalJson = null;
    h.live.emit(const LiveEvent('route_proposal', {'proposalId': 'prop-1'}));
    await settle();
    expect(notifier.cancels, 1);
  });

  test('without permission nothing is shown and the card still has the proposal', () async {
    notifier.allowed = false;
    await alerts.handleLifecycle(AppLifecycleState.paused);
    await propose();
    expect(notifier.shown, isEmpty);
    expect(h.controller.proposal, isNotNull);
  });
}
