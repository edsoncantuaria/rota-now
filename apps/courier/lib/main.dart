import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';

import 'api.dart';
import 'controller.dart';
import 'i18n.dart';
import 'location.dart';
import 'queue.dart';
import 'screens/home_page.dart';
import 'storage.dart';
import 'theme.dart';

/// Server address: `--dart-define=RODEK_API=https://…`. The default reaches a
/// `npm run dev` server from the Android emulator.
const apiUrl = String.fromEnvironment(
  'RODEK_API',
  defaultValue: 'http://10.0.2.2:8861',
);

void main() {
  runApp(
    RodekApp(
      CourierController(
        api: RodekApi(apiUrl),
        queue: PointQueue(PrefsQueueStorage()),
        tokens: SecureTokenStore(),
        location: DeviceLocation(),
      ),
    ),
  );
}

class RodekApp extends StatelessWidget {
  const RodekApp(
    this.app, {
    super.key,
    this.locale,
    this.pollEvery = const Duration(seconds: 8),
  });

  final CourierController app;
  final Locale? locale;
  final Duration pollEvery;

  @override
  Widget build(BuildContext context) => MaterialApp(
    title: 'Rodek',
    debugShowCheckedModeBanner: false,
    theme: rodekTheme(),
    locale: locale,
    supportedLocales: supportedLocales,
    localizationsDelegates: GlobalMaterialLocalizations.delegates,
    home: HomePage(app, pollEvery: pollEvery),
  );
}
