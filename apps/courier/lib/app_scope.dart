import 'package:flutter/widgets.dart';

import 'state/app_settings.dart';
import 'state/courier_controller.dart';
import 'state/planner_controller.dart';

/// Shared app dependencies for screens below the root.
class AppScope extends InheritedWidget {
  const AppScope({
    super.key,
    required this.controller,
    required this.planner,
    required this.settings,
    required this.enableMapTiles,
    required this.scannerEnabled,
    required super.child,
  });

  final CourierController controller;
  final PlannerController planner;
  final AppSettingsController settings;
  final bool enableMapTiles;
  final bool scannerEnabled;

  static AppScope of(BuildContext context) {
    final scope = context.dependOnInheritedWidgetOfExactType<AppScope>();
    assert(scope != null, 'AppScope not found');
    return scope!;
  }

  @override
  bool updateShouldNotify(AppScope oldWidget) =>
      controller != oldWidget.controller ||
      planner != oldWidget.planner ||
      settings != oldWidget.settings ||
      enableMapTiles != oldWidget.enableMapTiles ||
      scannerEnabled != oldWidget.scannerEnabled;
}
