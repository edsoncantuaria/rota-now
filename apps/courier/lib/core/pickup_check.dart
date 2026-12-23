import '../data/location.dart';
import '../models/models.dart';
import 'geo.dart';

/// Beyond this distance from the store the driver must confirm the pickup explicitly.
const pickupRadiusM = 150;

/// A fix older or rougher than this cannot tell where the driver is.
const pickupFixMaxAgeMs = 2 * 60 * 1000;
const pickupFixMaxAccuracyM = 100.0;

/// How a pickup confirmation compares with where the phone is.
class PickupCheck {
  const PickupCheck._({this.fix, this.distanceM, this.locationUnavailable = false});

  factory PickupCheck.of(Fix? fix, GeoPoint store, int now) {
    if (fix == null ||
        fix.isMocked ||
        now - fix.at > pickupFixMaxAgeMs ||
        fix.accuracy > pickupFixMaxAccuracyM) {
      return const PickupCheck._(locationUnavailable: true);
    }
    return PickupCheck._(fix: fix, distanceM: haversineM(fix.point, store).round());
  }

  /// The trustworthy fix used, or null when the location is unavailable.
  final Fix? fix;
  final int? distanceM;
  final bool locationUnavailable;

  bool get offSite => (distanceM ?? 0) > pickupRadiusM;

  bool get needsConfirmation => offSite || locationUnavailable;

  /// What travels with the pickup so the company can see it was confirmed away from the store.
  Map<String, dynamic> get fields => {
    if (offSite) ...{'offSite': true, 'distanceM': distanceM},
    if (locationUnavailable) 'locationUnavailable': true,
  };
}
