import 'package:flutter/material.dart';

import '../core/i18n.dart';
import '../core/theme.dart';

bool sameDay(int a, int b) {
  final first = DateTime.fromMillisecondsSinceEpoch(a);
  final second = DateTime.fromMillisecondsSinceEpoch(b);
  return first.year == second.year && first.month == second.month && first.day == second.day;
}

/// "Today", "Yesterday" or the date, for the day [at] belongs to.
String dayLabel(AppStrings t, int at, int now) {
  if (sameDay(at, now)) return t('chat.today');
  final today = DateTime.fromMillisecondsSinceEpoch(now);
  // Calendar arithmetic, so a day with a clock change is still one day back.
  final yesterday = DateTime(today.year, today.month, today.day - 1, 12);
  if (sameDay(at, yesterday.millisecondsSinceEpoch)) return t('chat.yesterday');
  final date = DateTime.fromMillisecondsSinceEpoch(at);
  return '${date.day.toString().padLeft(2, '0')}/${date.month.toString().padLeft(2, '0')}/${date.year}';
}

class DaySeparator extends StatelessWidget {
  const DaySeparator({super.key, required this.at, required this.now});

  final int at;
  final int now;

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final line = Expanded(child: Divider(height: 1, color: palette.line));
    return Semantics(
      header: true,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: AppSpace.lg, vertical: AppSpace.sm),
        child: Row(
          children: [
            line,
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: AppSpace.md),
              child: Text(
                dayLabel(AppStrings.of(context), at, now),
                style: AppText.bodyStyle(
                  context,
                  size: 12,
                  weight: FontWeight.w600,
                  color: palette.soft,
                ),
              ),
            ),
            line,
          ],
        ),
      ),
    );
  }
}
