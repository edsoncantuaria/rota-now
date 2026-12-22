import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../state/courier_controller.dart';
import '../widgets/common.dart';
import 'account_tab.dart';
import 'chat_screen.dart';
import 'planner_tab.dart';
import 'route_tab.dart';

class HomeShell extends StatefulWidget {
  const HomeShell({super.key});

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  int _index = 0;

  Future<void> _toggleSharing(CourierController controller) async {
    final t = AppStrings.of(context);
    if (!controller.sharing) {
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

  @override
  Widget build(BuildContext context) {
    final controller = AppScope.of(context).controller;
    final t = AppStrings.of(context);
    final palette = context.palette;
    return Scaffold(
      body: Column(
        children: [
          Material(
            color: palette.paper,
            child: SafeArea(
              bottom: false,
              child: ListenableBuilder(
                listenable: controller,
                builder: (context, _) {
                  final sharing = controller.sharing;
                  final active = controller.trackingActive;
                  final label = !sharing
                      ? t('share.short.paused')
                      : active
                          ? t('share.short.on')
                          : t('share.short.idle');
                  final color = !sharing
                      ? palette.warn
                      : active
                          ? palette.route
                          : palette.soft;
                  return Container(
                    height: 54,
                    padding: const EdgeInsets.symmetric(horizontal: 12),
                    decoration: BoxDecoration(
                      border: Border(
                        bottom: BorderSide(color: palette.line, width: AppText.hairline),
                      ),
                    ),
                    child: Row(
                      children: [
                        Text(
                          'RotaNow',
                          style: AppText.displayStyle(context, size: 18),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: SingleChildScrollView(
                            scrollDirection: Axis.horizontal,
                            child: SyncStatusChips(controller: controller),
                          ),
                        ),
                        const SizedBox(width: 6),
                        InkWell(
                          key: const Key('sharingToggle'),
                          borderRadius: BorderRadius.circular(AppText.radius),
                          onTap: () => _toggleSharing(controller),
                          child: Container(
                            padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 5),
                            decoration: BoxDecoration(
                              color: palette.sheet,
                              borderRadius: BorderRadius.circular(AppText.radius),
                              border: Border.all(color: color.withValues(alpha: 0.55)),
                            ),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(
                                  sharing ? Icons.location_on : Icons.location_off,
                                  size: 14,
                                  color: color,
                                ),
                                const SizedBox(width: 4),
                                Text(
                                  label,
                                  style: AppText.bodyStyle(
                                    context,
                                    size: 11,
                                    weight: FontWeight.w600,
                                    color: color,
                                    height: 1.1,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ],
                    ),
                  );
                },
              ),
            ),
          ),
          Expanded(
            child: ListenableBuilder(
              listenable: controller,
              builder: (context, _) {
                return switch (_index) {
                  0 => const RouteTab(),
                  1 => PlannerTab(onStartNavigation: () => setState(() => _index = 0)),
                  2 => const ChatTab(),
                  _ => const AccountTab(),
                };
              },
            ),
          ),
        ],
      ),
      bottomNavigationBar: ListenableBuilder(
        listenable: controller,
        builder: (context, _) {
          final unread = controller.unreadTotal;
          return Container(
            decoration: BoxDecoration(
              border: Border(
                top: BorderSide(color: palette.line, width: AppText.hairline),
              ),
            ),
            child: NavigationBar(
              height: 64,
              selectedIndex: _index,
              onDestinationSelected: (index) => setState(() => _index = index),
              destinations: [
                NavigationDestination(
                  key: const Key('navRoute'),
                  icon: const Icon(Icons.map_outlined),
                  selectedIcon: const Icon(Icons.map),
                  label: t('tab.route'),
                ),
                NavigationDestination(
                  key: const Key('navPlanner'),
                  icon: const Icon(Icons.alt_route_outlined),
                  selectedIcon: const Icon(Icons.alt_route),
                  label: t('tab.planner'),
                ),
                NavigationDestination(
                  key: const Key('navChat'),
                  icon: Badge(
                    isLabelVisible: unread > 0,
                    label: Text('$unread'),
                    child: const Icon(Icons.chat_bubble_outline),
                  ),
                  selectedIcon: Badge(
                    isLabelVisible: unread > 0,
                    label: Text('$unread'),
                    child: const Icon(Icons.chat_bubble),
                  ),
                  label: t('tab.chat'),
                ),
                NavigationDestination(
                  key: const Key('navAccount'),
                  icon: const Icon(Icons.person_outline),
                  selectedIcon: const Icon(Icons.person),
                  label: t('tab.account'),
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}
