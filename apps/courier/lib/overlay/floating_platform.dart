import 'package:flutter/services.dart';

/// What the floating window and the fallback notification show.
class FloatingContent {
  const FloatingContent({required this.title, required this.detail, required this.status});

  /// Next stop.
  final String title;

  /// Distance and ETA.
  final String detail;
  final String status;

  Map<String, String> toMap() => {'title': title, 'detail': detail, 'status': status};

  @override
  bool operator ==(Object other) =>
      other is FloatingContent &&
      other.title == title &&
      other.detail == detail &&
      other.status == status;

  @override
  int get hashCode => Object.hash(title, detail, status);
}

/// Android surfaces drawn outside the app; replaceable in tests.
abstract class FloatingPlatform {
  Future<bool> canDraw();

  Future<void> openPermission();

  Future<void> requestNotifications();

  Future<void> showBubble(FloatingContent content);

  Future<void> showNotice(FloatingContent content);

  Future<void> hide();
}

class NativeFloatingPlatform implements FloatingPlatform {
  const NativeFloatingPlatform();

  static const _channel = MethodChannel('rotanow/device');

  Future<T?> _call<T>(String method, [Object? arguments]) async {
    try {
      return await _channel.invokeMethod<T>(method, arguments);
    } on PlatformException {
      return null;
    } on MissingPluginException {
      return null;
    }
  }

  @override
  Future<bool> canDraw() async => await _call<bool>('canDrawOverlays') ?? false;

  @override
  Future<void> openPermission() => _call<void>('openOverlaySettings');

  @override
  Future<void> requestNotifications() => _call<void>('requestNotifications');

  @override
  Future<void> showBubble(FloatingContent content) => _call<void>('showBubble', content.toMap());

  @override
  Future<void> showNotice(FloatingContent content) => _call<void>('showNotice', content.toMap());

  @override
  Future<void> hide() => _call<void>('hideFloating');
}
