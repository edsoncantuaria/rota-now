import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../models/risk_models.dart';
import '../widgets/common.dart';

/// Big floating shortcut shown over the map while a route is active.
class DetourButton extends StatelessWidget {
  const DetourButton({super.key});

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    return FilledButton.icon(
      key: const Key('detourButton'),
      onPressed: () => showDetourSheet(context),
      style: FilledButton.styleFrom(
        backgroundColor: palette.warn,
        foregroundColor: const Color(0xFF1A1000),
        minimumSize: const Size(132, 58),
        textStyle: const TextStyle(
          fontFamily: AppText.body,
          fontSize: 16,
          fontWeight: FontWeight.w700,
        ),
      ),
      icon: const Icon(Icons.fork_right, size: 26),
      label: Text(AppStrings.of(context)('detour.button')),
    );
  }
}

Future<void> showDetourSheet(BuildContext context) =>
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (_) => const DetourSheet(),
    );

const _categoryIcons = {
  DetourCategory.traffic: Icons.traffic_outlined,
  DetourCategory.danger: Icons.warning_amber_outlined,
  DetourCategory.restricted: Icons.do_not_disturb_on_outlined,
  DetourCategory.other: Icons.edit_note,
};

enum _Phase { choose, sending, noGps, done }

/// Two taps: the category, then the reason, which sends the report right away.
class DetourSheet extends StatefulWidget {
  const DetourSheet({super.key});

  @override
  State<DetourSheet> createState() => _DetourSheetState();
}

class _DetourSheetState extends State<DetourSheet> {
  final _note = TextEditingController();
  _Phase _phase = _Phase.choose;
  DetourCategory? _category;
  String _reason = '';
  bool _queued = false;
  String? _error;
  bool _noteMissing = false;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _send(String reason) async {
    if (_phase == _Phase.sending) return;
    final category = _category!;
    final note = _note.text.trim();
    if (reason == 'free_note' && note.isEmpty) {
      setState(() => _noteMissing = true);
      return;
    }
    final controller = AppScope.of(context).controller;
    setState(() {
      _phase = _Phase.sending;
      _reason = reason;
      _error = null;
    });
    final fix = await controller.currentFix();
    if (!mounted) return;
    if (fix == null) {
      setState(() => _phase = _Phase.noGps);
      return;
    }
    final result = await controller.reportDetour(
      category: category.name,
      reason: reason,
      note: category == DetourCategory.other ? note : '',
      fix: fix,
    );
    if (!result.ok) await controller.dismissFailedAction(result.actionId);
    if (!mounted) return;
    setState(() {
      _queued = result.queued;
      _error = result.error;
      _phase = result.ok ? _Phase.done : _Phase.choose;
    });
  }

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    final palette = context.palette;
    final category = _category;
    return SafeArea(
      child: Padding(
        padding: EdgeInsets.fromLTRB(
          16,
          12,
          16,
          16 + MediaQuery.viewInsetsOf(context).bottom,
        ),
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Row(
                children: [
                  if (category != null && _phase == _Phase.choose)
                    IconButton(
                      key: const Key('detourBack'),
                      tooltip: t('common.back'),
                      onPressed: () => setState(() {
                        _category = null;
                        _error = null;
                        _noteMissing = false;
                      }),
                      icon: const Icon(Icons.arrow_back),
                    ),
                  Expanded(
                    child: Text(
                      category == null || _phase != _Phase.choose
                          ? t('detour.title')
                          : t('detour.pick', {
                              'category': t('detour.category.${category.name}'),
                            }),
                      style: AppText.displayStyle(context, size: 19),
                    ),
                  ),
                  IconButton(
                    tooltip: t('common.close'),
                    onPressed: () => Navigator.pop(context),
                    icon: const Icon(Icons.close),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              if (_error != null && _phase == _Phase.choose) ...[
                NoticeCard(
                  tone: NoticeTone.danger,
                  message: t.errorText(_error),
                ),
                const SizedBox(height: 8),
              ],
              ..._body(context, t, palette),
            ],
          ),
        ),
      ),
    );
  }

  List<Widget> _body(BuildContext context, AppStrings t, AppPalette palette) {
    switch (_phase) {
      case _Phase.sending:
        return [
          const SizedBox(height: 20),
          const Center(child: CircularProgressIndicator()),
          const SizedBox(height: 12),
          Text(t('detour.sending'), textAlign: TextAlign.center),
          const SizedBox(height: 24),
        ];
      case _Phase.noGps:
        return [
          NoticeCard(
            key: const Key('detourNoGps'),
            tone: NoticeTone.danger,
            icon: Icons.gps_off,
            title: t('detour.noGpsTitle'),
            message: t('detour.noGpsBody'),
          ),
          const SizedBox(height: 12),
          FilledButton(
            key: const Key('detourRetry'),
            onPressed: () => _send(_reason),
            child: Text(t('common.retry')),
          ),
        ];
      case _Phase.done:
        return [
          Column(
            key: const Key('detourDone'),
            children: [
              Icon(
                _queued ? Icons.cloud_upload_outlined : Icons.check_circle_outline,
                size: 56,
                color: _queued ? palette.warn : palette.route,
              ),
              const SizedBox(height: 10),
              Text(
                t(_queued ? 'detour.queuedTitle' : 'detour.sentTitle'),
                style: AppText.displayStyle(context, size: 21),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 4),
              Text(
                '${t('detour.reason.$_reason')} · ${t(_queued ? 'detour.queuedBody' : 'detour.sentBody')}',
                style: AppText.bodyStyle(context, color: palette.soft),
                textAlign: TextAlign.center,
              ),
            ],
          ),
          const SizedBox(height: 16),
          FilledButton(
            key: const Key('detourClose'),
            onPressed: () => Navigator.pop(context),
            child: Text(t('common.done')),
          ),
        ];
      case _Phase.choose:
        final category = _category;
        if (category == null) {
          return [
            for (var row = 0; row < 2; row += 1) ...[
              Row(
                children: [
                  for (final item
                      in DetourCategory.values.skip(row * 2).take(2)) ...[
                    if (item.index.isOdd) const SizedBox(width: 10),
                    Expanded(child: _categoryTile(context, t, item)),
                  ],
                ],
              ),
              const SizedBox(height: 10),
            ],
            _gpsNote(context, t, palette),
          ];
        }
        if (category == DetourCategory.other) {
          return [
            TextField(
              key: const Key('detourNote'),
              controller: _note,
              autofocus: true,
              maxLength: 200,
              minLines: 2,
              maxLines: 3,
              decoration: InputDecoration(
                labelText: t('detour.noteLabel'),
                errorText: _noteMissing ? t('detour.noteRequired') : null,
              ),
              onChanged: (_) {
                if (_noteMissing) setState(() => _noteMissing = false);
              },
            ),
            const SizedBox(height: 8),
            FilledButton.icon(
              key: const Key('detourReason-free_note'),
              onPressed: () => _send('free_note'),
              style: FilledButton.styleFrom(minimumSize: const Size(48, 56)),
              icon: const Icon(Icons.send_outlined, size: 20),
              label: Text(t('detour.send')),
            ),
            const SizedBox(height: 8),
            _gpsNote(context, t, palette),
          ];
        }
        return [
          for (final reason in category.reasons) ...[
            OutlinedButton(
              key: Key('detourReason-$reason'),
              onPressed: () => _send(reason),
              style: OutlinedButton.styleFrom(
                minimumSize: const Size(48, 60),
                alignment: Alignment.centerLeft,
                textStyle: const TextStyle(
                  fontFamily: AppText.body,
                  fontSize: 16,
                  fontWeight: FontWeight.w600,
                ),
              ),
              child: Text(t('detour.reason.$reason')),
            ),
            const SizedBox(height: 8),
          ],
          _gpsNote(context, t, palette),
        ];
    }
  }

  Widget _gpsNote(BuildContext context, AppStrings t, AppPalette palette) =>
      Text(
        t('detour.gpsNote'),
        style: AppText.bodyStyle(context, size: 12, color: palette.soft),
      );

  Widget _categoryTile(
    BuildContext context,
    AppStrings t,
    DetourCategory category,
  ) => OutlinedButton(
    key: Key('detourCategory-${category.name}'),
    onPressed: () => setState(() {
      _category = category;
      _error = null;
    }),
    style: OutlinedButton.styleFrom(minimumSize: const Size(48, 104)),
    child: Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Icon(
          _categoryIcons[category],
          size: 32,
          color: category == DetourCategory.danger
              ? context.palette.danger
              : null,
        ),
        const SizedBox(height: 8),
        Text(
          t('detour.category.${category.name}'),
          textAlign: TextAlign.center,
          style: AppText.bodyStyle(context, size: 14, weight: FontWeight.w600),
        ),
      ],
    ),
  );
}
