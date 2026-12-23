import 'package:flutter/widgets.dart';

import 'notify/proposal_alerts.dart';
import 'overlay/floating_mode.dart';
import 'print/system_print.dart';
import 'print/zebra_net.dart';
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
    this.floating,
    this.alerts,
    this.zebra = const ZebraNet(),
    this.systemPrint = printWithSystem,
    required super.child,
  });

  final CourierController controller;
  final PlannerController planner;
  final AppSettingsController settings;
  final bool enableMapTiles;
  final bool scannerEnabled;

  /// Null where the platform has no floating window.
  final FloatingModeController? floating;

  /// Null where the platform has no local notifications.
  final ProposalAlerts? alerts;

  final ZebraNet zebra;
  final SystemPrint systemPrint;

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
