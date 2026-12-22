import 'package:flutter/services.dart';

/// Facts about the phone that the plugins in use do not expose.
abstract class DeviceInfo {
  Future<String> name();

  /// Where Android takes the position from: `fused` with Play services, `gps` without.
  Future<String> locationProvider();
}

class NativeDeviceInfo implements DeviceInfo {
  const NativeDeviceInfo();

  static const _channel = MethodChannel('rotanow/device');

  Future<String> _text(String method, String fallback) async {
    try {
      return await _channel.invokeMethod<String>(method) ?? fallback;
    } on PlatformException {
      return fallback;
    } on MissingPluginException {
      return fallback;
    }
  }

  @override
  Future<String> name() => _text('deviceName', '');

  @override
  Future<String> locationProvider() => _text('locationProvider', '');
}
