import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../core/geo.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../models/models.dart';
import '../widgets/common.dart';
import '../widgets/floating_card.dart';
import '../widgets/vehicles.dart';
import 'printer_screen.dart';

class AccountTab extends StatelessWidget {
  const AccountTab({super.key});

  Future<void> _toggleSharing(BuildContext context, bool next) async {
    final controller = AppScope.of(context).controller;
    final t = AppStrings.of(context);
    if (next) {
      await controller.setSharing(true);
      return;
    }
    final confirmed = await confirmDialog(
      context,
      title: t('share.pauseTitle'),
      body: t('share.pauseBody'),
      cancelLabel: t('share.pauseKeep'),
      confirmLabel: t('share.pauseConfirm'),
    );
    if (confirmed) await controller.setSharing(false);
  }

  Future<void> _leave(BuildContext context) async {
    final controller = AppScope.of(context).controller;
    final t = AppStrings.of(context);
    final confirmed = await confirmDialog(
      context,
      title: t('account.leaveTitle'),
      body: t('account.leaveBody'),
      cancelLabel: t('common.cancel'),
      confirmLabel: t('account.leaveConfirm'),
      destructive: true,
    );
    if (confirmed) await controller.leaveDevice();
  }

  @override
  Widget build(BuildContext context) {
    final scope = AppScope.of(context);
    final controller = scope.controller;
    final settings = scope.settings;
    final t = AppStrings.of(context);
    final palette = context.palette;
    return ListenableBuilder(
      listenable: Listenable.merge([controller, settings]),
      builder: (context, _) {
        final profile = controller.home?.courier;
        final consentAt = controller.consentedAt;
        return SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(AppSpace.lg, AppSpace.md, AppSpace.lg, AppSpace.xxl),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(t('account.title'), style: AppText.displayStyle(context, size: 22)),
              const SizedBox(height: AppSpace.sm),
              _Section(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Eyebrow(t('account.courier')),
                    const SizedBox(height: 2),
                    Text(
                      controller.courierName.isEmpty ? '—' : controller.courierName,
                      style: AppText.displayStyle(context, size: 18),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      controller.businessName,
                      style: AppText.bodyStyle(context, size: 13, color: palette.soft),
                    ),
                    if (profile != null) ...[
                      const SizedBox(height: 8),
                      Row(
                        children: [
                          Icon(vehicleIcon(profile.vehicle), size: 16, color: palette.soft),
                          const SizedBox(width: 6),
                          Text(
                            t('vehicle.${profile.vehicle}'),
                            style: AppText.bodyStyle(context, size: 12.5, color: palette.soft),
                          ),
                          const Spacer(),
                          if (profile.phone.isNotEmpty)
                            Text(
                              profile.phone,
                              style: AppText.monoStyle(
                                context,
                                size: 11,
                                weight: FontWeight.w400,
                                color: palette.soft,
                              ),
                            ),
                        ],
                      ),
                    ],
                    if (consentAt != null && controller.consentVersion.isNotEmpty) ...[
                      const SizedBox(height: 8),
                      Text(
                        t('account.consent', {
                          'v': controller.consentVersion,
                          'time': formatDateTime(consentAt),
                        }),
                        style: AppText.bodyStyle(context, size: 11.5, color: palette.soft),
                      ),
                    ],
                    const SizedBox(height: 4),
                    Text(
                      t('account.version', {'version': '1.0.0'}),
                      style: AppText.monoStyle(
                        context,
                        size: 10,
                        weight: FontWeight.w400,
                        color: palette.soft,
                      ),
                    ),
                  ],
                ),
              ),
              _Section(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Eyebrow(t('account.appearance')),
                    const SizedBox(height: 6),
                    Text(
                      t('account.theme'),
                      style: AppText.bodyStyle(context, size: 13, weight: FontWeight.w600),
                    ),
                    const SizedBox(height: 4),
                    SegmentedButton<ThemeChoice>(
                      showSelectedIcon: false,
                      segments: [
                        for (final (choice, key, label) in [
                          (ThemeChoice.light, 'themeLight', t('account.themeLight')),
                          (ThemeChoice.dark, 'themeDark', t('account.themeDark')),
                          (ThemeChoice.system, 'themeSystem', t('account.themeSystem')),
                        ])
                          ButtonSegment(
                            value: choice,
                            label: Text(label, key: Key(key)),
                          ),
                      ],
                      selected: {settings.theme},
                      onSelectionChanged: (value) => settings.setTheme(value.first),
                    ),
                    const SizedBox(height: 10),
                    Text(
                      t('account.language'),
                      style: AppText.bodyStyle(context, size: 13, weight: FontWeight.w600),
                    ),
                    const SizedBox(height: 4),
                    for (final entry in languageNames.entries)
                      ListTile(
                        key: Key('lang-${entry.key}'),
                        contentPadding: EdgeInsets.zero,
                        title: Text(entry.value, style: AppText.bodyStyle(context, size: 15)),
                        trailing: settings.language == entry.key
                            ? Icon(Icons.check, color: palette.route)
                            : null,
                        selected: settings.language == entry.key,
                        onTap: () => settings.setLanguage(entry.key),
                      ),
                  ],
                ),
              ),
              _Section(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Eyebrow(t('account.sharing')),
                              const SizedBox(height: 2),
                              Text(
                                controller.sharing ? t('share.on') : t('share.paused'),
                                style: AppText.bodyStyle(
                                  context,
                                  size: 13,
                                  weight: FontWeight.w600,
                                  color: controller.sharing ? palette.route : palette.warn,
                                ),
                              ),
                            ],
                          ),
                        ),
                        Switch(
                          key: const Key('accountSharingSwitch'),
                          value: controller.sharing,
                          onChanged: (value) => _toggleSharing(context, value),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      t('account.sharingRules'),
                      style: AppText.bodyStyle(context, size: 12, color: palette.soft),
                    ),
                  ],
                ),
              ),
              _Section(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Eyebrow(t('account.events')),
                    const SizedBox(height: 6),
                    if (controller.events.isEmpty)
                      Text(
                        t('account.noEvents'),
                        style: AppText.bodyStyle(context, size: 12, color: palette.soft),
                      )
                    else
                      for (final event in controller.events.take(10))
                        Padding(
                          padding: const EdgeInsets.only(bottom: 8),
                          child: Row(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Icon(
                                switch (event.kind) {
                                  'route_assigned' || 'route_proposed' => Icons.alt_route,
                                  'geofence' => Icons.place_outlined,
                                  _ => Icons.circle,
                                },
                                size: 15,
                                color: event.kind == 'geofence' ? palette.select : palette.route,
                              ),
                              const SizedBox(width: 8),
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      switch (event.kind) {
                                        'route_assigned' => t('route.newPlanTitle'),
                                        'route_proposed' => t('proposal.title'),
                                        'route_accepted' => t('proposal.accepted'),
                                        'route_declined' => t('proposal.declined'),
                                        'geofence' => t('route.geofencePickup'),
                                        _ => event.kind,
                                      },
                                      style: AppText.bodyStyle(
                                        context,
                                        size: 12.5,
                                        weight: FontWeight.w600,
                                      ),
                                    ),
                                    Text(
                                      event.detail,
                                      style: AppText.bodyStyle(
                                        context,
                                        size: 12,
                                        color: palette.soft,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              Text(
                                formatClock(event.at),
                                style: AppText.monoStyle(
                                  context,
                                  size: 10.5,
                                  weight: FontWeight.w400,
                                  color: palette.soft,
                                ),
                              ),
                            ],
                          ),
                        ),
                  ],
                ),
              ),
              _Section(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Eyebrow(t('account.printer')),
                    const SizedBox(height: 6),
                    OutlinedButton.icon(
                      key: const Key('openPrinter'),
                      onPressed: () => openPrinterScreen(context),
                      icon: const Icon(Icons.print_outlined, size: 18),
                      label: Text(t('printer.title')),
                    ),
                  ],
                ),
              ),
              const SizedBox(height: AppSpace.md),
              const FloatingSetting(),
              OutlinedButton.icon(
                key: const Key('leaveButton'),
                onPressed: () => _leave(context),
                icon: Icon(Icons.logout, size: 18, color: palette.danger),
                label: Text(t('account.leave')),
                style: OutlinedButton.styleFrom(
                  foregroundColor: palette.danger,
                  side: BorderSide(color: palette.danger.withValues(alpha: 0.5)),
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

/// A group of the account screen, set apart by a hairline and space, not by a card.
class _Section extends StatelessWidget {
  const _Section({required this.child});

  final Widget child;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(vertical: AppSpace.lg),
    decoration: BoxDecoration(
      border: Border(bottom: BorderSide(color: context.palette.line)),
    ),
    child: child,
  );
}
