import 'dart:io' show Platform;

import 'package:battery_plus/battery_plus.dart';
import 'package:geolocator/geolocator.dart';

import '../models/models.dart';

class Fix {
  const Fix(this.point, this.accuracy, this.at);

  final GeoPoint point;
  final double accuracy;
  final int at;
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
  DeviceLocation({Battery? battery}) : _battery = battery ?? Battery();

  final Battery _battery;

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
            distanceFilter: 5,
            intervalDuration: const Duration(seconds: 5),
            foregroundNotificationConfig: ForegroundNotificationConfig(
              notificationTitle: title,
              notificationText: text,
              setOngoing: true,
            ),
          )
        : AppleSettings(
            accuracy: LocationAccuracy.high,
            distanceFilter: 5,
            activityType: ActivityType.automotiveNavigation,
            allowBackgroundLocationUpdates: true,
            showBackgroundLocationIndicator: true,
          );
    return Geolocator.getPositionStream(locationSettings: settings).map(
      (position) => Fix(
        GeoPoint(position.latitude, position.longitude),
        position.accuracy,
        position.timestamp.millisecondsSinceEpoch,
      ),
    );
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
      return Fix(
        GeoPoint(position.latitude, position.longitude),
        position.accuracy,
        position.timestamp.millisecondsSinceEpoch,
      );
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
