import 'dart:io' show Platform;

import 'package:battery_plus/battery_plus.dart';
import 'package:geolocator/geolocator.dart';

import '../models/models.dart';
import 'device_platform.dart';

class Fix {
  const Fix(
    this.point,
    this.accuracy,
    this.at, {
    this.isMocked = false,
    this.provider = '',
    this.speedMps,
    this.heading,
  });

  final GeoPoint point;
  final double accuracy;
  final int at;

  /// Android marks the fix as simulated by a mock location app.
  final bool isMocked;
  final String provider;

  /// The receiver's own ground speed and course; null when it does not know.
  final double? speedMps;
  final double? heading;

  /// GPS evidence the server asks for on positions, check-ins and proof of delivery.
  Map<String, dynamic> get evidence => {
    'isMocked': isMocked,
    'accuracyM': accuracy.clamp(0, 100000).toDouble(),
    if (provider.isNotEmpty) 'provider': provider,
  };
}

/// Speed of a platform reading. Receivers report zero with no accuracy, or a negative value,
/// when they have no speed: that is "unknown", not "stopped".
double? knownSpeed(double speed, double speedAccuracy) {
  if (!speed.isFinite || speed < 0 || (speed == 0 && speedAccuracy <= 0)) return null;
  return speed > 150 ? 150 : speed;
}

/// A course only means something while moving (about walking pace and above).
double? knownHeading(double heading, double? speedMps) {
  if (speedMps == null || speedMps < 1) return null;
  if (!heading.isFinite || heading < 0 || heading > 360) return null;
  return heading;
}

/// Device location, replaceable in tests.
abstract class LocationSource {
  Future<bool> allowed();

  Future<bool> openSettings();

  Stream<Fix> fixes({required String title, required String text});

  Future<int?> battery();

  /// One fresh fix, or null when permission or signal is missing.
  Future<Fix?> current();
}

class DeviceLocation implements LocationSource {
  DeviceLocation({Battery? battery, this.info = const NativeDeviceInfo()})
    : _battery = battery ?? Battery();

  final Battery _battery;
  final DeviceInfo info;
  String _provider = '';

  Fix _fix(Position position) {
    final speed = knownSpeed(position.speed, position.speedAccuracy);
    return Fix(
      GeoPoint(position.latitude, position.longitude),
      position.accuracy,
      position.timestamp.millisecondsSinceEpoch,
      isMocked: position.isMocked,
      provider: _provider,
      speedMps: speed,
      heading: knownHeading(position.heading, speed),
    );
  }

  @override
  Future<bool> allowed() async {
    if (!await Geolocator.isLocationServiceEnabled()) return false;
    var permission = await Geolocator.checkPermission();
    if (permission == LocationPermission.denied) {
      permission = await Geolocator.requestPermission();
    }
    return permission == LocationPermission.whileInUse ||
        permission == LocationPermission.always;
  }

  @override
  Future<bool> openSettings() => Geolocator.openAppSettings();

  /// Android keeps tracking with a visible foreground notification, so "always" is never requested.
  @override
  Stream<Fix> fixes({required String title, required String text}) {
    final LocationSettings settings = Platform.isAndroid
        ? AndroidSettings(
            accuracy: LocationAccuracy.high,
            // A parked vehicle must keep reporting, so dispatch can tell "stopped" from
            // "out of signal"; what gets uploaded is decided by worthSending.
            distanceFilter: 0,
            intervalDuration: const Duration(seconds: 5),
            foregroundNotificationConfig: ForegroundNotificationConfig(
              notificationTitle: title,
              notificationText: text,
              setOngoing: true,
            ),
          )
        : AppleSettings(
            accuracy: LocationAccuracy.high,
            distanceFilter: 0,
            activityType: ActivityType.automotiveNavigation,
            allowBackgroundLocationUpdates: true,
            showBackgroundLocationIndicator: true,
          );
    return Stream.fromFuture(info.locationProvider()).asyncExpand((provider) {
      _provider = provider;
      return Geolocator.getPositionStream(locationSettings: settings).map(_fix);
    });
  }

  @override
  Future<Fix?> current() async {
    try {
      if (!await allowed()) return null;
      final position = await Geolocator.getCurrentPosition(
        locationSettings: const LocationSettings(
          accuracy: LocationAccuracy.high,
          timeLimit: Duration(seconds: 12),
        ),
      );
      _provider = await info.locationProvider();
      return _fix(position);
    } on Exception {
      return null;
    }
  }

  @override
  Future<int?> battery() async {
    try {
      return await _battery.batteryLevel;
    } on Exception {
      return null;
    }
  }
}
