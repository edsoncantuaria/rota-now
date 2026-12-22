import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import 'common.dart';

/// Explains the floating window before Android asks for it.
class FloatingPermissionCard extends StatelessWidget {
  const FloatingPermissionCard({super.key});

  @override
  Widget build(BuildContext context) {
    final floating = AppScope.of(context).floating;
    if (floating == null) return const SizedBox.shrink();
    final t = AppStrings.of(context);
    final palette = context.palette;
    return ListenableBuilder(
      listenable: floating,
      builder: (context, _) {
        if (!floating.shouldExplain) return const SizedBox.shrink();
        return Padding(
          padding: const EdgeInsets.only(bottom: 8),
          child: SheetPanel(
            key: const Key('floatingCard'),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(t('floating.title'), style: AppText.displayStyle(context, size: 16)),
                const SizedBox(height: 4),
                Text(t('floating.body'), style: AppText.bodyStyle(context, size: 13, color: palette.soft)),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton(
                        key: const Key('floatingDecline'),
                        onPressed: floating.decline,
                        child: Text(t('floating.decline')),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: FilledButton(
                        key: const Key('floatingAllow'),
                        onPressed: floating.allow,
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

/// Permission state and the way to change it, on the account tab.
class FloatingSetting extends StatelessWidget {
  const FloatingSetting({super.key});

  @override
  Widget build(BuildContext context) {
    final floating = AppScope.of(context).floating;
    if (floating == null) return const SizedBox.shrink();
    final t = AppStrings.of(context);
    final palette = context.palette;
    return ListenableBuilder(
      listenable: floating,
      builder: (context, _) => Padding(
        padding: const EdgeInsets.only(bottom: 12),
        child: SheetPanel(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Eyebrow(t('floating.title')),
              const SizedBox(height: 4),
              Text(
                t(floating.permitted ? 'floating.on' : 'floating.off'),
                style: AppText.bodyStyle(context, size: 12.5, color: palette.soft),
              ),
              if (!floating.permitted)
                Align(
                  alignment: Alignment.centerLeft,
                  child: TextButton(
                    key: const Key('floatingEnable'),
                    onPressed: floating.allow,
                    child: Text(t('floating.allow')),
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
