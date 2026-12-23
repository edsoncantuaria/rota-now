import 'package:flutter/material.dart';

import '../core/i18n.dart';
import '../state/courier_controller.dart';
import 'common.dart';

/// Says where the driver is online after changing company, and what still failed.
class SwitchNoticeCard extends StatelessWidget {
  const SwitchNoticeCard({super.key, required this.controller, required this.notice});

  final CourierController controller;
  final SwitchNotice notice;

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    final names = {'from': notice.from, 'to': notice.to};
    final clean = !notice.offlineFailed && !notice.onlineFailed;
    return NoticeCard(
      key: const Key('switchNotice'),
      tone: clean
          ? NoticeTone.success
          : notice.onlineFailed
          ? NoticeTone.danger
          : NoticeTone.warning,
      message: clean
          ? t('company.switched', names)
          : [
              if (notice.onlineFailed)
                t('company.onlineFailed', names)
              else
                t('company.onlineOk', names),
              if (notice.offlineFailed) t('company.offlineFailed', names),
            ].join(' '),
      actionLabel: notice.onlineFailed ? t('common.retry') : null,
      onAction: notice.onlineFailed ? controller.retrySwitchOnline : null,
      onDismiss: controller.dismissSwitchNotice,
    );
  }
}
