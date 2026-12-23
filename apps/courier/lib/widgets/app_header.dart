import 'package:flutter/material.dart';

import '../core/i18n.dart';
import '../core/theme.dart';
import '../state/courier_controller.dart';
import 'common.dart';
import 'listenable_selector.dart';

/// Which company the driver is in, whether they are online there, and the sync state.
class AppHeader extends StatelessWidget {
  const AppHeader({
    super.key,
    required this.controller,
    required this.onSwitchCompany,
    this.onToggleSharing,
  });

  final CourierController controller;
  final VoidCallback onSwitchCompany;

  /// Null where the screen already has the sharing switch.
  final VoidCallback? onToggleSharing;

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    return DecoratedBox(
      decoration: BoxDecoration(
        border: Border(
          bottom: BorderSide(color: palette.line, width: AppText.hairline),
        ),
      ),
      child: ListenableSelector(
        listenable: controller,
        selector: () => (
          controller.businessName,
          controller.sharing,
          controller.trackingActive,
          controller.offline,
          controller.syncing,
          controller.pendingCount,
          controller.failedActions.length,
          controller.liveConnected,
        ),
        builder: (context, _) {
          final t = AppStrings.of(context);
          final sharing = controller.sharing;
          final active = controller.trackingActive;
          final label = !sharing
              ? t('share.short.paused')
              : active
              ? t('share.short.on')
              : t('share.short.idle');
          final color = !sharing
              ? palette.warnInk
              : active
              ? palette.route
              : palette.soft;
          final hasSync =
              controller.offline ||
              controller.syncing ||
              controller.pendingCount > 0 ||
              controller.failedActions.isNotEmpty;
          return Padding(
            padding: const EdgeInsets.fromLTRB(AppSpace.sm, AppSpace.xs, AppSpace.sm, AppSpace.xs),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Semantics(
                        button: true,
                        hint: t('company.title'),
                        child: InkWell(
                          key: const Key('companySwitcher'),
                          onTap: onSwitchCompany,
                          borderRadius: BorderRadius.circular(AppText.radiusControl),
                          child: ConstrainedBox(
                            constraints: const BoxConstraints(minHeight: AppSpace.touch),
                            child: Padding(
                              padding: const EdgeInsets.symmetric(horizontal: AppSpace.sm),
                              child: Row(
                                children: [
                                  Flexible(
                                    child: Text(
                                      controller.businessName,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: AppText.displayStyle(context, size: 17),
                                    ),
                                  ),
                                  const SizedBox(width: AppSpace.xs),
                                  Icon(Icons.unfold_more, size: 18, color: palette.soft),
                                ],
                              ),
                            ),
                          ),
                        ),
                      ),
                    ),
                    if (onToggleSharing != null)
                      InkWell(
                        key: const Key('sharingToggle'),
                        borderRadius: BorderRadius.circular(AppText.radiusControl),
                        onTap: onToggleSharing,
                        child: ConstrainedBox(
                          constraints: const BoxConstraints(
                            minHeight: AppSpace.touch,
                            minWidth: AppSpace.touch,
                          ),
                          child: Padding(
                            padding: const EdgeInsets.symmetric(horizontal: AppSpace.sm),
                            child: Row(
                              mainAxisSize: MainAxisSize.min,
                              children: [
                                Icon(
                                  sharing ? Icons.location_on : Icons.location_off,
                                  size: 18,
                                  color: color,
                                ),
                                const SizedBox(width: AppSpace.xs),
                                Text(
                                  label,
                                  style: AppText.bodyStyle(
                                    context,
                                    size: 13,
                                    weight: FontWeight.w600,
                                    color: color,
                                  ),
                                ),
                              ],
                            ),
                          ),
                        ),
                      ),
                  ],
                ),
                // The line only exists when there is something to say about the network.
                if (hasSync)
                  Padding(
                    padding: const EdgeInsets.only(left: AppSpace.sm),
                    child: SingleChildScrollView(
                      scrollDirection: Axis.horizontal,
                      child: SyncStatusChips(controller: controller),
                    ),
                  ),
              ],
            ),
          );
        },
      ),
    );
  }
}
