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

  @override
  Future<bool> openGoogle(GeoPoint point) => _launch(
    Uri.parse(
      'https://www.google.com/maps/dir/?api=1&destination=${point.lat},${point.lng}&travelmode=driving',
    ),
  );

  @override
  Future<bool> openWaze(GeoPoint point) async {
    final deep = Uri.parse('waze://?ll=${point.lat},${point.lng}&navigate=yes');
    if (await _launch(deep)) return true;
    return _launch(
      Uri.parse('https://waze.com/ul?ll=${point.lat},${point.lng}&navigate=yes'),
    );
  }

  @override
  Future<bool> openDial(String phone) => _launch(Uri.parse('tel:$phone'));
}
