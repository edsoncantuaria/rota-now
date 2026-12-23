import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import 'common.dart';

/// Explains the route change notification before Android asks for it.
class ProposalAlertCard extends StatelessWidget {
  const ProposalAlertCard({super.key});

  @override
  Widget build(BuildContext context) {
    final scope = AppScope.of(context);
    final alerts = scope.alerts;
    if (alerts == null) return const SizedBox.shrink();
    final t = AppStrings.of(context);
    final palette = context.palette;
    return ListenableBuilder(
      listenable: Listenable.merge([alerts, scope.floating]),
      builder: (context, _) {
        // One question at a time: the floating window one already asks for notifications.
        if (!alerts.shouldExplain || (scope.floating?.shouldExplain ?? false)) {
          return const SizedBox.shrink();
        }
        return Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: SheetPanel(
            key: const Key('alertCard'),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(t('alerts.title'), style: AppText.displayStyle(context, size: 16)),
                const SizedBox(height: 4),
                Text(t('alerts.body'), style: AppText.bodyStyle(context, size: 13, color: palette.soft)),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton(
                        key: const Key('alertDecline'),
                        onPressed: alerts.decline,
                        child: Text(t('floating.decline')),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: FilledButton(
                        key: const Key('alertAllow'),
                        onPressed: alerts.allow,
                        child: Text(t('floating.allow')),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}
