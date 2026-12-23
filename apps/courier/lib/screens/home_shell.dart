import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../state/courier_controller.dart';
import '../widgets/app_header.dart';
import '../widgets/appear.dart';
import '../widgets/common.dart';
import '../widgets/listenable_selector.dart';
import '../widgets/switch_notice.dart';
import 'account_tab.dart';
import 'chat_screen.dart';
import 'company_sheet.dart';
import 'history_tab.dart';
import 'planner_tab.dart';
import 'route_tab.dart';

class HomeShell extends StatefulWidget {
  const HomeShell({super.key});

  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> {
  static const _accountIndex = 4;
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

  void _open(int index) => setState(() => _index = index);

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
              child: AppHeader(
                controller: controller,
                onSwitchCompany: () => showCompanySheet(context),
                // The account tab has the switch itself; one control per state on screen.
                onToggleSharing: _index == _accountIndex ? null : () => _toggleSharing(controller),
              ),
            ),
          ),
          ListenableSelector(
            listenable: controller,
            selector: () => controller.switchNotice,
            builder: (context, notice) => notice == null
                ? const SizedBox.shrink()
                : Padding(
                    padding: const EdgeInsets.fromLTRB(AppSpace.md, AppSpace.sm, AppSpace.md, 0),
                    child: SwitchNoticeCard(controller: controller, notice: notice),
                  ),
          ),
          ListenableSelector(
            listenable: controller,
            selector: () => controller.accessEnded,
            builder: (context, ended) => ended == null
                ? const SizedBox.shrink()
                : Padding(
                    padding: const EdgeInsets.fromLTRB(AppSpace.md, AppSpace.sm, AppSpace.md, 0),
                    child: AccessEndedNotice(controller: controller),
                  ),
          ),
          // Away from the route tab, a pending change stays in sight with one way to it.
          ListenableSelector(
            listenable: controller,
            selector: () => controller.proposal != null,
            builder: (context, pending) => _index == 0 || !pending
                ? const SizedBox.shrink()
                : Padding(
                    padding: const EdgeInsets.fromLTRB(AppSpace.md, AppSpace.sm, AppSpace.md, 0),
                    child: NoticeCard(
                      key: const Key('proposalBanner'),
                      tone: NoticeTone.warning,
                      icon: Icons.alt_route,
                      title: t('proposal.title'),
                      message: t('proposal.pendingBody'),
                      actionLabel: t('proposal.review'),
                      onAction: () => _open(0),
                    ),
                  ),
          ),
          Expanded(
            // The tab left is dropped at once; only the one chosen comes in.
            child: Appear(
              key: ValueKey(_index),
              child: switch (_index) {
                0 => const RouteTab(),
                1 => PlannerTab(onStartNavigation: () => _open(0)),
                2 => const ChatTab(),
                3 => const HistoryTab(),
                _ => const AccountTab(),
              },
            ),
          ),
        ],
      ),
      bottomNavigationBar: ListenableSelector(
        listenable: controller,
        selector: () => (controller.unreadTotal, controller.proposal != null),
        builder: (context, state) {
          final (unread, pending) = state;
          Widget chat(IconData icon) =>
              Badge(isLabelVisible: unread > 0, label: Text('$unread'), child: Icon(icon));
          Widget route(IconData icon) => Badge(isLabelVisible: pending, child: Icon(icon));
          return DecoratedBox(
            decoration: BoxDecoration(
              border: Border(
                top: BorderSide(color: palette.line, width: AppText.hairline),
              ),
            ),
            child: NavigationBar(
              height: 64,
              selectedIndex: _index,
              onDestinationSelected: _open,
              destinations: [
                NavigationDestination(
                  key: const Key('navRoute'),
                  icon: route(Icons.map_outlined),
                  selectedIcon: route(Icons.map),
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
                  icon: chat(Icons.chat_bubble_outline),
                  selectedIcon: chat(Icons.chat_bubble),
                  label: t('tab.chat'),
                ),
                NavigationDestination(
                  key: const Key('navHistory'),
                  icon: const Icon(Icons.receipt_long_outlined),
                  selectedIcon: const Icon(Icons.receipt_long),
                  label: t('tab.history'),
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
