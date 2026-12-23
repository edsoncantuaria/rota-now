import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../data/local_store.dart';
import '../models/models.dart';
import '../state/courier_controller.dart';
import 'appear.dart';
import 'truck_loader.dart';

class SheetPanel extends StatelessWidget {
  const SheetPanel({
    super.key,
    required this.child,
    this.padding = const EdgeInsets.all(14),
    this.margin = EdgeInsets.zero,
    this.background,
  });

  final Widget child;
  final EdgeInsetsGeometry padding;
  final EdgeInsetsGeometry margin;
  final Color? background;

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    return Container(
      margin: margin,
      padding: padding,
      decoration: BoxDecoration(
        color: background ?? palette.sheet,
        borderRadius: BorderRadius.circular(AppText.radius),
        border: Border.all(color: palette.line, width: AppText.hairline),
      ),
      child: Material(type: MaterialType.transparency, child: child),
    );
  }
}

class Eyebrow extends StatelessWidget {
  const Eyebrow(this.text, {super.key, this.color});

  final String text;
  final Color? color;

  @override
  Widget build(BuildContext context) =>
      Text(text.toUpperCase(), style: AppText.eyebrow(context).copyWith(color: color));
}

enum NoticeTone { info, warning, danger, success }

class NoticeCard extends StatelessWidget {
  const NoticeCard({
    super.key,
    required this.message,
    this.title,
    this.tone = NoticeTone.info,
    this.icon,
    this.actionLabel,
    this.onAction,
    this.onDismiss,
  });

  final String message;
  final String? title;
  final NoticeTone tone;
  final IconData? icon;
  final String? actionLabel;
  final VoidCallback? onAction;
  final VoidCallback? onDismiss;

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final (Color accent, Color background, IconData defaultIcon) = switch (tone) {
      NoticeTone.info => (palette.select, palette.wash, Icons.info_outline),
      NoticeTone.warning => (palette.warn, palette.wash, Icons.warning_amber_outlined),
      NoticeTone.danger => (palette.danger, palette.wash, Icons.error_outline),
      NoticeTone.success => (palette.route, palette.wash, Icons.check_circle_outline),
    };
    return Appear(
      child: Container(
        decoration: BoxDecoration(
          color: background,
          borderRadius: BorderRadius.circular(AppText.radius),
          border: Border.all(color: accent.withValues(alpha: 0.55), width: AppText.hairline),
        ),
        padding: const EdgeInsets.all(10),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Icon(icon ?? defaultIcon, size: 18, color: accent),
            const SizedBox(width: 8),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (title != null)
                    Text(
                      title!,
                      style: AppText.bodyStyle(context, size: 13, weight: FontWeight.w600),
                    ),
                  Text(message, style: AppText.bodyStyle(context, size: 12.5, color: palette.soft)),
                  if (actionLabel != null && onAction != null)
                    Padding(
                      padding: const EdgeInsets.only(top: 4),
                      child: TextButton(
                        onPressed: onAction,
                        style: TextButton.styleFrom(
                          foregroundColor: accent,
                          padding: EdgeInsets.zero,
                          minimumSize: const Size(AppSpace.touch, AppSpace.touch),
                        ),
                        child: Text(actionLabel!),
                      ),
                    ),
                ],
              ),
            ),
            if (onDismiss != null)
              IconButton(onPressed: onDismiss, icon: const Icon(Icons.close, size: 18)),
          ],
        ),
      ),
    );
  }
}

class StatusPill extends StatelessWidget {
  const StatusPill({
    super.key,
    required this.label,
    required this.color,
    this.icon,
    this.onTap,
    this.filled = false,
  });

  final String label;
  final Color color;
  final IconData? icon;
  final VoidCallback? onTap;
  final bool filled;

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final content = Container(
      padding: const EdgeInsets.symmetric(horizontal: 7, vertical: 4),
      decoration: BoxDecoration(
        color: filled ? color : palette.sheet,
        borderRadius: BorderRadius.circular(AppText.radius),
        border: Border.all(color: filled ? color : palette.line, width: AppText.hairline),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icon != null) ...[
            Icon(icon, size: 12, color: filled ? palette.sheet : color),
            const SizedBox(width: 4),
          ],
          Text(
            label,
            style: AppText.bodyStyle(
              context,
              size: 11,
              weight: FontWeight.w600,
              color: filled ? palette.sheet : color,
              height: 1.1,
            ),
          ),
        ],
      ),
    );
    if (onTap == null) return content;
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(AppText.radius),
      child: ConstrainedBox(
        constraints: const BoxConstraints(minWidth: AppSpace.touch, minHeight: AppSpace.touch),
        child: Center(widthFactor: 1, heightFactor: 1, child: content),
      ),
    );
  }
}

Future<bool> confirmDialog(
  BuildContext context, {
  required String title,
  required String body,
  required String cancelLabel,
  required String confirmLabel,
  bool destructive = false,
}) async {
  final palette = context.palette;
  final result = await showDialog<bool>(
    context: context,
    builder: (context) => AlertDialog(
      title: Text(title),
      content: Text(body),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context, false), child: Text(cancelLabel)),
        FilledButton(
          onPressed: () => Navigator.pop(context, true),
          style: destructive
              ? FilledButton.styleFrom(
                  backgroundColor: palette.danger,
                  foregroundColor: palette.dangerInk,
                )
              : null,
          child: Text(confirmLabel),
        ),
      ],
    ),
  );
  return result ?? false;
}

void showSnack(BuildContext context, String message) {
  final messenger = ScaffoldMessenger.maybeOf(context);
  if (messenger == null) return;
  messenger.hideCurrentSnackBar();
  messenger.showSnackBar(SnackBar(content: Text(message)));
}

/// A snack bar that says how something ended, with the icon of that state.
SnackBar stateSnackBar(IconData icon, String message) => SnackBar(
  content: Row(
    children: [
      Builder(builder: (context) => Icon(icon, size: 18, color: context.palette.paper)),
      const SizedBox(width: 8),
      Expanded(child: Text(message)),
    ],
  ),
);

/// Top status chips: live connection and pending queue indicator.
class SyncStatusChips extends StatelessWidget {
  const SyncStatusChips({super.key, required this.controller});

  final CourierController controller;

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final t = AppStrings.of(context);
    final failed = controller.failedActions.length;
    final pending = controller.pendingCount;
    final syncing = controller.syncing;
    final live = controller.liveConnected;
    final label = controller.offline
        ? t('live.offline')
        : live
        ? t('live.connected')
        : t('live.polling');
    final color = controller.offline
        ? palette.danger
        : live
        ? palette.route
        : palette.warn;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        StatusPill(
          key: const Key('liveStatus'),
          label: label,
          color: color,
          icon: controller.offline
              ? Icons.wifi_off
              : live
              ? Icons.sensors
              : Icons.sync,
        ),
        if (pending > 0 || failed > 0 || syncing) ...[
          const SizedBox(width: 6),
          StatusPill(
            key: const Key('pendingChip'),
            label: syncing
                ? t('sync.syncing', {'n': pending})
                : pending > 0
                ? t('sync.pending', {'n': pending})
                : t('sync.failed'),
            color: failed > 0 ? palette.danger : palette.warn,
            icon: failed > 0 ? Icons.error_outline : Icons.cloud_upload_outlined,
            filled: false,
            onTap: () => showPendingQueue(context, controller),
          ),
        ],
      ],
    );
  }
}

Future<void> showPendingQueue(BuildContext context, CourierController controller) async {
  await showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    builder: (sheetContext) => ListenableBuilder(
      listenable: controller,
      builder: (context, _) {
        final t = AppStrings.of(context);
        final palette = context.palette;
        final pending = controller.pendingActions;
        final failed = controller.failedActions;
        final positions = controller.pendingPositionCount;
        return SafeArea(
          child: ConstrainedBox(
            constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.75),
            child: SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(16, 12, 16, 20),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          t('sync.showQueue'),
                          style: AppText.displayStyle(context, size: 20),
                        ),
                      ),
                      IconButton(
                        onPressed: () => Navigator.pop(sheetContext),
                        icon: const Icon(Icons.close),
                        tooltip: t('common.close'),
                      ),
                    ],
                  ),
                  if (pending.isEmpty && failed.isEmpty && positions == 0)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 16),
                      child: Text(
                        t('sync.none'),
                        style: AppText.bodyStyle(context, color: palette.soft),
                      ),
                    ),
                  if (positions > 0)
                    _QueueRow(
                      icon: Icons.my_location,
                      title: t('sync.positions', {'n': positions}),
                    ),
                  for (final PendingAction action in pending)
                    _QueueRow(
                      icon: Icons.schedule,
                      title: t(controller.actionLabelKey(action)),
                      subtitle: action.label.isEmpty ? null : action.label,
                    ),
                  for (final PendingAction action in failed)
                    Container(
                      margin: const EdgeInsets.only(bottom: 8),
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: palette.wash,
                        borderRadius: BorderRadius.circular(AppText.radius),
                        border: Border.all(color: palette.danger.withValues(alpha: 0.5)),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Icon(Icons.error_outline, size: 18, color: palette.danger),
                              const SizedBox(width: 8),
                              Expanded(
                                child: Text(
                                  [
                                    t(controller.actionLabelKey(action)),
                                    if (action.label.isNotEmpty) action.label,
                                  ].join(' · '),
                                  style: AppText.bodyStyle(
                                    context,
                                    size: 13,
                                    weight: FontWeight.w600,
                                  ),
                                ),
                              ),
                            ],
                          ),
                          const SizedBox(height: 4),
                          Text(
                            t.errorText(action.error),
                            style: AppText.bodyStyle(context, size: 12, color: palette.danger),
                          ),
                          const SizedBox(height: 6),
                          Row(
                            children: [
                              OutlinedButton(
                                onPressed: () async {
                                  await controller.retryFailedAction(action.clientMutationId);
                                  if (context.mounted) Navigator.pop(sheetContext);
                                },
                                child: Text(t('common.retry')),
                              ),
                              const SizedBox(width: 8),
                              TextButton(
                                onPressed: () =>
                                    controller.dismissFailedAction(action.clientMutationId),
                                child: Text(t('common.dismiss')),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  if (pending.isNotEmpty || positions > 0)
                    Padding(
                      padding: const EdgeInsets.only(top: 8),
                      child: FilledButton.icon(
                        onPressed: controller.syncing ? null : () => controller.syncNow(),
                        icon: const Icon(Icons.sync, size: 18),
                        label: Text(t('common.retry')),
                      ),
                    ),
                ],
              ),
            ),
          ),
        );
      },
    ),
  );
}

class _QueueRow extends StatelessWidget {
  const _QueueRow({required this.icon, required this.title, this.subtitle});

  final IconData icon;
  final String title;
  final String? subtitle;

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: palette.wash,
        borderRadius: BorderRadius.circular(AppText.radius),
      ),
      child: Row(
        children: [
          Icon(icon, size: 18, color: palette.soft),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: AppText.bodyStyle(context, size: 13, weight: FontWeight.w600)),
                if (subtitle != null)
                  Text(subtitle!, style: AppText.bodyStyle(context, size: 12, color: palette.soft)),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

Future<void> chooseLanguage(BuildContext context) async {
  final settings = AppScope.of(context).settings;
  final t = AppStrings.of(context);
  await showModalBottomSheet<void>(
    context: context,
    builder: (sheetContext) => SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(t('account.language'), style: AppText.displayStyle(sheetContext, size: 18)),
            const SizedBox(height: 6),
            for (final entry in languageNames.entries)
              ListTile(
                key: Key('language-${entry.key}'),
                leading: Icon(
                  settings.language == entry.key
                      ? Icons.radio_button_checked
                      : Icons.radio_button_off,
                  color: sheetContext.palette.route,
                ),
                title: Text(entry.value),
                onTap: () async {
                  await settings.setLanguage(entry.key);
                  if (sheetContext.mounted) Navigator.pop(sheetContext);
                },
              ),
          ],
        ),
      ),
    ),
  );
}

Future<void> chooseTheme(BuildContext context) async {
  final settings = AppScope.of(context).settings;
  final t = AppStrings.of(context);
  await showModalBottomSheet<void>(
    context: context,
    builder: (sheetContext) => SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(t('account.theme'), style: AppText.displayStyle(sheetContext, size: 18)),
            const SizedBox(height: 6),
            for (final entry in {
              ThemeChoice.system: t('account.themeSystem'),
              ThemeChoice.light: t('account.themeLight'),
              ThemeChoice.dark: t('account.themeDark'),
            }.entries)
              ListTile(
                key: Key('theme-${entry.key.name}'),
                leading: Icon(
                  settings.theme == entry.key ? Icons.radio_button_checked : Icons.radio_button_off,
                  color: sheetContext.palette.route,
                ),
                title: Text(entry.value),
                onTap: () async {
                  await settings.setTheme(entry.key);
                  if (sheetContext.mounted) Navigator.pop(sheetContext);
                },
              ),
          ],
        ),
      ),
    ),
  );
}

class SettingsButtons extends StatelessWidget {
  const SettingsButtons({super.key, this.compact = false});

  final bool compact;

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    final dark = context.isDark;
    final settings = AppScope.of(context).settings;
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        IconButton(
          key: const Key('languageButton'),
          tooltip: t('account.language'),
          onPressed: () => chooseLanguage(context),
          icon: Text(
            settings.language == 'pt'
                ? 'PT'
                : settings.language == 'es'
                ? 'ES'
                : 'EN',
            style: AppText.monoStyle(context, size: 11, weight: FontWeight.w700),
          ),
        ),
        IconButton(
          key: const Key('themeButton'),
          tooltip: t('account.theme'),
          onPressed: () => chooseTheme(context),
          icon: Icon(dark ? Icons.light_mode_outlined : Icons.dark_mode_outlined, size: 20),
        ),
      ],
    );
  }
}

class EmptyState extends StatelessWidget {
  const EmptyState({
    super.key,
    required this.icon,
    required this.title,
    required this.body,
    this.actionLabel,
    this.onAction,
  });

  final IconData icon;
  final String title;
  final String body;
  final String? actionLabel;
  final VoidCallback? onAction;

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    return Center(
      child: Padding(
        padding: const EdgeInsets.all(24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Icon(icon, size: 30, color: palette.soft),
            const SizedBox(height: 10),
            Text(
              title,
              style: AppText.displayStyle(context, size: 18),
              textAlign: TextAlign.center,
            ),
            const SizedBox(height: 4),
            Text(
              body,
              style: AppText.bodyStyle(context, size: 13, color: palette.soft),
              textAlign: TextAlign.center,
            ),
            if (actionLabel != null && onAction != null) ...[
              const SizedBox(height: 12),
              OutlinedButton(onPressed: onAction, child: Text(actionLabel!)),
            ],
          ],
        ),
      ),
    );
  }
}

class LoadingButton extends StatelessWidget {
  const LoadingButton({
    super.key,
    required this.label,
    required this.onPressed,
    this.busy = false,
    this.icon,
    this.busyLabel,
  });

  final String label;
  final VoidCallback? onPressed;
  final bool busy;
  final IconData? icon;
  final String? busyLabel;

  @override
  Widget build(BuildContext context) {
    final child = busy
        ? Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              TruckLoader.inline(color: context.palette.soft),
              const SizedBox(width: AppSpace.sm),
              Flexible(child: Text(busyLabel ?? label, overflow: TextOverflow.ellipsis)),
            ],
          )
        : Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (icon != null) ...[Icon(icon, size: 18), const SizedBox(width: 6)],
              Flexible(child: Text(label, maxLines: 2, textAlign: TextAlign.center)),
            ],
          );
    return FilledButton(onPressed: busy ? null : onPressed, child: child);
  }
}

/// Shared helper to pick an external navigation app (Google Maps / Waze).
Future<void> openExternalNavigation(
  BuildContext context,
  CourierController controller,
  GeoPoint point,
) async {
  final t = AppStrings.of(context);
  final palette = context.palette;
  final choice = await showModalBottomSheet<String>(
    context: context,
    builder: (sheetContext) => SafeArea(
      child: Padding(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(t('route.navigateTitle'), style: AppText.displayStyle(sheetContext, size: 18)),
            const SizedBox(height: 4),
            Text(
              '${point.lat.toStringAsFixed(5)}, ${point.lng.toStringAsFixed(5)}',
              style: AppText.monoStyle(sheetContext, size: 12, color: palette.soft),
            ),
            const SizedBox(height: 10),
            OutlinedButton.icon(
              key: const Key('navGoogle'),
              onPressed: () => Navigator.pop(sheetContext, 'google'),
              icon: const Icon(Icons.map_outlined),
              label: Text(t('route.navigateGoogle')),
            ),
            const SizedBox(height: 8),
            OutlinedButton.icon(
              key: const Key('navWaze'),
              onPressed: () => Navigator.pop(sheetContext, 'waze'),
              icon: const Icon(Icons.navigation_outlined),
              label: Text(t('route.navigateWaze')),
            ),
          ],
        ),
      ),
    ),
  );
  if (choice == null || !context.mounted) return;
  final ok = choice == 'google'
      ? await controller.launcher.openGoogle(point)
      : await controller.launcher.openWaze(point);
  if (!ok && context.mounted) showSnack(context, t('route.navigateFailed'));
}

/// Simple place text field with address search (used by pairing server dialog and planner forms).
class TextInputDialog extends StatefulWidget {
  const TextInputDialog({
    super.key,
    required this.title,
    required this.initialValue,
    required this.label,
    required this.hint,
    required this.helperError,
    required this.confirmLabel,
    required this.cancelLabel,
  });

  final String title;
  final String initialValue;
  final String label;
  final String hint;
  final String helperError;
  final String confirmLabel;
  final String cancelLabel;

  @override
  State<TextInputDialog> createState() => _TextInputDialogState();
}

class _TextInputDialogState extends State<TextInputDialog> {
  late final TextEditingController _controller = TextEditingController(text: widget.initialValue);
  String? _error;

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _submit() {
    final value = _controller.text.trim();
    if (value.isEmpty) {
      setState(() => _error = widget.helperError);
      return;
    }
    Navigator.pop(context, value);
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(widget.title),
    content: TextField(
      controller: _controller,
      autofocus: true,
      keyboardType: TextInputType.url,
      decoration: InputDecoration(
        labelText: widget.label,
        hintText: widget.hint,
        errorText: _error,
      ),
      onSubmitted: (_) => _submit(),
    ),
    actions: [
      TextButton(onPressed: () => Navigator.pop(context), child: Text(widget.cancelLabel)),
      FilledButton(onPressed: _submit, child: Text(widget.confirmLabel)),
    ],
  );
}

/// Tells the driver why a company disappeared from the app.
class AccessEndedNotice extends StatelessWidget {
  const AccessEndedNotice({super.key, required this.controller});

  final CourierController controller;

  @override
  Widget build(BuildContext context) {
    final ended = controller.accessEnded;
    if (ended == null) return const SizedBox.shrink();
    final t = AppStrings.of(context);
    return NoticeCard(
      key: const Key('accessEnded'),
      tone: NoticeTone.danger,
      title: ended.business.isEmpty ? null : ended.business,
      message: t.errorText(ended.code),
      onDismiss: controller.dismissAccessEnded,
    );
  }
}
