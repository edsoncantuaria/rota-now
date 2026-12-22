import 'package:flutter/material.dart';

import 'app.dart';
import 'data/api.dart';
import 'data/local_store.dart';
import 'data/location.dart';
import 'data/prefs.dart';
import 'data/secure_store.dart';
import 'realtime/live_channel.dart';
import 'state/app_settings.dart';
import 'state/courier_controller.dart';
import 'state/planner_controller.dart';
import 'widgets/app_map.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  AppTiles.initCache();
  final prefs = await PrefsStore.open();
  final api = CourierApi(baseUrl: prefs.serverUrl);
  final store = SqliteLocalStore();
  final controller = CourierController(
    api: api,
    store: store,
    tokens: const SecureTokenStore(),
    prefs: prefs,
    location: DeviceLocation(),
    live: WebSocketLiveChannel(
      baseUrl: () => api.baseUrl,
      token: () => api.token,
    ),
  );
  final planner = PlannerController(api: api);
  final settings = AppSettingsController(prefs);
  runApp(
    RotaNowApp(
      controller: controller,
      planner: planner,
      settings: settings,
    ),
  );
}
