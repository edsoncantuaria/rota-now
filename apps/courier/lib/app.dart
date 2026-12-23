import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';

import 'app_scope.dart';
import 'core/i18n.dart';
import 'core/theme.dart';
import 'notify/proposal_alerts.dart';
import 'overlay/floating_mode.dart';
import 'print/system_print.dart';
import 'print/zebra_net.dart';
import 'screens/access_screen.dart';
import 'screens/home_shell.dart';
import 'screens/onboarding_screen.dart';
import 'screens/pairing_screen.dart';
import 'state/app_settings.dart';
import 'state/courier_controller.dart';
import 'state/planner_controller.dart';
import 'widgets/truck_loader.dart';

class RotaNowApp extends StatefulWidget {
  const RotaNowApp({
    super.key,
    required this.controller,
    required this.planner,
    required this.settings,
    this.enableMapTiles = true,
    this.scannerEnabled = true,
    this.floating,
    this.alerts,
    this.zebra = const ZebraNet(),
    this.systemPrint = printWithSystem,
  });

  final CourierController controller;
  final PlannerController planner;
  final AppSettingsController settings;
  final bool enableMapTiles;
  final bool scannerEnabled;
  final FloatingModeController? floating;
  final ProposalAlerts? alerts;
  final ZebraNet zebra;
  final SystemPrint systemPrint;

  @override
  State<RotaNowApp> createState() => _RotaNowAppState();
}

class _RotaNowAppState extends State<RotaNowApp> {
  late final Listenable _sources = Listenable.merge([widget.settings, widget.controller]);
  late Object _shown;

  @override
  void initState() {
    super.initState();
    _shown = _signature();
    _sources.addListener(_onChange);
    unawaited(widget.controller.boot());
    final floating = widget.floating;
    if (floating != null) unawaited(floating.start());
    final alerts = widget.alerts;
    if (alerts != null) unawaited(alerts.start());
  }

  @override
  void dispose() {
    _sources.removeListener(_onChange);
    super.dispose();
  }

  /// Everything the root depends on. A GPS fix changes none of it, so it must not
  /// rebuild the whole app: screens listen to the controller themselves.
  Object _signature() {
    final controller = widget.controller;
    return (
      controller.booted,
      controller.authenticated,
      controller.blocked,
      controller.access,
      controller.credentialId,
      controller.businessName,
      controller.courierName,
      controller.booted && controller.onboarded,
      controller.switching,
      widget.settings.theme,
      widget.settings.language,
    );
  }

  void _onChange() {
    final next = _signature();
    if (next != _shown) setState(() => _shown = next);
  }

  @override
  Widget build(BuildContext context) {
    final controller = widget.controller;
    return AppScope(
      controller: controller,
      planner: widget.planner,
      settings: widget.settings,
      enableMapTiles: widget.enableMapTiles,
      scannerEnabled: widget.scannerEnabled,
      floating: widget.floating,
      alerts: widget.alerts,
      zebra: widget.zebra,
      systemPrint: widget.systemPrint,
      child: MaterialApp(
        title: 'RotaNow Driver',
        debugShowCheckedModeBanner: false,
        theme: buildAppTheme(dark: false),
        darkTheme: buildAppTheme(dark: true),
        themeMode: widget.settings.themeMode,
        locale: widget.settings.locale,
        supportedLocales: supportedLocales,
        localizationsDelegates: const [
          AppStringsDelegate(),
          GlobalMaterialLocalizations.delegate,
          GlobalWidgetsLocalizations.delegate,
          GlobalCupertinoLocalizations.delegate,
        ],
        builder: (context, child) => Stack(
          children: [
            ?child,
            if (controller.switching)
              Positioned.fill(
                child: TruckOverlay(message: AppStrings.of(context)('company.switching')),
              ),
          ],
        ),
        home: _home(),
      ),
    );
  }

  Widget _home() {
    final controller = widget.controller;
    if (!controller.booted) {
      return const Scaffold(body: TruckLoading(message: 'RotaNow'));
    }
    if (!controller.onboarded) return const OnboardingScreen();
    if (!controller.authenticated) return const PairingScreen();
    if (controller.blocked) return const AccessScreen();
    // Keyed by company: switching rebuilds every screen state from zero.
    return HomeShell(key: ValueKey(controller.credentialId));
  }
}
