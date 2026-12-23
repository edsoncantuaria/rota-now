import 'package:flutter/services.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';

/// Android notifications for route proposals; replaceable in tests.
abstract class ProposalNotifier {
  Future<bool> enabled();

  Future<void> requestPermission();

  Future<void> show({required String title, required String body, required Duration expiresIn});

  Future<void> cancel();
}

/// Local only: it fires while the app process is alive (docs/push.md).
class LocalProposalNotifier implements ProposalNotifier {
  LocalProposalNotifier();

  static const _id = 7201;
  static const _channel = 'rotanow_proposals';

  final _plugin = FlutterLocalNotificationsPlugin();
  Future<void>? _ready;

  AndroidFlutterLocalNotificationsPlugin? get _android =>
      _plugin.resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>();

  Future<void> _init() => _ready ??= _plugin.initialize(
    settings: const InitializationSettings(
      android: AndroidInitializationSettings('ic_launcher_monochrome'),
    ),
  );

  /// A platform without notifications leaves the in-app card as the only signal.
  Future<T?> _guard<T>(Future<T?> Function() action) async {
    try {
      await _init();
      return await action();
    } on PlatformException {
      return null;
    } on MissingPluginException {
      return null;
    }
  }

  @override
  Future<bool> enabled() async =>
      await _guard(() async => _android?.areNotificationsEnabled()) ?? false;

  @override
  Future<void> requestPermission() async {
    await _guard(() async => _android?.requestNotificationsPermission());
  }

  @override
  Future<void> show({
    required String title,
    required String body,
    required Duration expiresIn,
  }) async {
    await _guard<void>(
      () => _plugin.show(
        id: _id,
        title: title,
        body: body,
        notificationDetails: NotificationDetails(
          android: AndroidNotificationDetails(
            _channel,
            title,
            importance: Importance.high,
            priority: Priority.high,
            timeoutAfter: expiresIn.inMilliseconds,
          ),
        ),
      ),
    );
  }

  @override
  Future<void> cancel() async {
    await _guard<void>(() => _plugin.cancel(id: _id));
  }
}
