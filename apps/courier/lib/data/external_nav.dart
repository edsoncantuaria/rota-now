import 'package:url_launcher/url_launcher.dart';

import '../models/models.dart';

abstract class NavigationLauncher {
  Future<bool> openGoogle(GeoPoint point);

  Future<bool> openWaze(GeoPoint point);

  Future<bool> openDial(String phone);
}

class UrlNavigationLauncher implements NavigationLauncher {
  const UrlNavigationLauncher();

  Future<bool> _launch(Uri uri) async {
    try {
      return await launchUrl(uri, mode: LaunchMode.externalApplication);
    } on Exception {
      return false;
    }
  }

  static Uri googleUri(GeoPoint point) => Uri.parse(
    'https://www.google.com/maps/dir/?api=1&destination=${point.lat},${point.lng}&travelmode=driving',
  );

  static Uri wazeUri(GeoPoint point) =>
      Uri.parse('waze://?ll=${point.lat},${point.lng}&navigate=yes');

  static Uri wazeWebUri(GeoPoint point) =>
      Uri.parse('https://waze.com/ul?ll=${point.lat},${point.lng}&navigate=yes');

  @override
  Future<bool> openGoogle(GeoPoint point) => _launch(googleUri(point));

  @override
  Future<bool> openWaze(GeoPoint point) async =>
      await _launch(wazeUri(point)) || await _launch(wazeWebUri(point));

  @override
  Future<bool> openDial(String phone) => _launch(Uri.parse('tel:$phone'));
}
