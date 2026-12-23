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
import 'screens/pairing_screen.dart';
import 'state/app_settings.dart';
import 'state/courier_controller.dart';
import 'state/planner_controller.dart';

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
  @override
  void initState() {
    super.initState();
    unawaited(widget.controller.boot());
    final floating = widget.floating;
    if (floating != null) unawaited(floating.start());
    final alerts = widget.alerts;
    if (alerts != null) unawaited(alerts.start());
  }

  @override
  Widget build(BuildContext context) {
    return ListenableBuilder(
      listenable: Listenable.merge([widget.settings, widget.controller]),
      builder: (context, _) {
        return AppScope(
          controller: widget.controller,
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
            home: _home(context),
          ),
        );
      },
    );
  }

  Widget _home(BuildContext context) {
    final controller = widget.controller;
    if (!controller.booted) {
      final palette = context.palette;
      return Scaffold(
        body: Center(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text('RotaNow', style: AppText.displayStyle(context, size: 28)),
              const SizedBox(height: 4),
              Text(
                'Driver',
                style: AppText.bodyStyle(context, size: 12, color: palette.soft),
              ),
              const SizedBox(height: 18),
              const SizedBox(width: 22, height: 22, child: CircularProgressIndicator(strokeWidth: 2)),
            ],
          ),
        ),
      );
    }
    if (!controller.authenticated) return const PairingScreen();
    if (controller.blocked) return const AccessScreen();
    // Keyed by company: switching rebuilds every screen state from zero.
    return HomeShell(key: ValueKey(controller.credentialId));
  }
}
