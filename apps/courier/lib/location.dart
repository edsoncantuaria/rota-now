import 'dart:io' show Platform;

import 'package:battery_plus/battery_plus.dart';
import 'package:geolocator/geolocator.dart';

import 'geo.dart';
import 'models.dart';

class Fix {
  const Fix(this.point, this.accuracy, this.at);

  final GeoPoint point;
  final double accuracy;
  final DateTime at;
}

/// A fix is stored when the courier moved 15 m, or every 30 s while standing still.
bool worthKeeping(Fix? last, Fix next) =>
    last == null ||
    distanceM(last.point, next.point) >= 15 ||
    next.at.difference(last.at) >= const Duration(seconds: 30);

/// The device side of tracking, replaceable in tests.
abstract class LocationSource {
  /// Asks for "while in use" permission. False when refused or GPS is off.
  Future<bool> allowed();
  Stream<Fix> fixes({required String title, required String text});
  Future<int?> battery();
}

class DeviceLocation implements LocationSource {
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

  /// Android keeps tracking in the background through a foreground service with a
  /// visible notification, so "allow all the time" is never requested.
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
      (p) => Fix(GeoPoint(p.latitude, p.longitude), p.accuracy, p.timestamp),
    );
  }

  @override
  Future<int?> battery() async {
    try {
      return await Battery().batteryLevel;
    } on Exception {
      return null;
    }
  }
}
