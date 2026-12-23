import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../core/geo.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../models/models.dart';
import 'common.dart';

/// What the dispatcher wants to change, shown in full before the driver decides.
class ProposalCard extends StatefulWidget {
  const ProposalCard({super.key, required this.proposal});

  final RouteProposal proposal;

  @override
  State<ProposalCard> createState() => _ProposalCardState();
}

class _ProposalCardState extends State<ProposalCard> {
  bool _busy = false;

  Future<void> _accept() async {
    if (_busy) return;
    setState(() => _busy = true);
    final controller = AppScope.of(context).controller;
    final messenger = ScaffoldMessenger.maybeOf(context);
    final t = AppStrings.of(context);
    final error = await controller.answerProposal(accept: true);
    messenger?.showSnackBar(
      error == null
          ? stateSnackBar(Icons.check_circle_outline, t('proposal.accepted'))
          : stateSnackBar(Icons.error_outline, t.errorText(error)),
    );
    if (mounted) setState(() => _busy = false);
  }

  Future<void> _decline() => showModalBottomSheet<void>(
    context: context,
    isScrollControlled: true,
    builder: (_) => const _DeclineSheet(),
  );

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    final palette = context.palette;
    final proposal = widget.proposal;
    final soft = AppText.bodyStyle(context, size: 12.5, color: palette.soft);
    final distance = proposal.distanceDeltaM;
    final duration = proposal.durationDeltaS;
    String signed(int value, String text) => '${value < 0 ? '−' : '+'}$text';
    return SheetPanel(
      key: const Key('proposalCard'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Icon(Icons.alt_route, size: 22, color: palette.warn),
              const SizedBox(width: 8),
              Expanded(
                child: Text(t('proposal.title'), style: AppText.displayStyle(context, size: 16)),
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            t('proposal.kind.${proposal.titleKind}', {'label': proposal.orderLabel ?? ''}),
            style: AppText.bodyStyle(context, size: 14, weight: FontWeight.w600),
          ),
          if (proposal.added.isNotEmpty)
            Text(t('proposal.adds', {'list': proposal.added.join(', ')}), style: soft),
          if (proposal.removed.isNotEmpty)
            Text(t('proposal.removes', {'list': proposal.removed.join(', ')}), style: soft),
          if (distance != null && duration != null)
            Text(
              t('proposal.impact', {
                    'distance': signed(distance, formatDistance(distance.abs())),
                    'duration': signed(duration, formatDuration(duration.abs())),
                  }) +
                  (proposal.straightEstimate ? ' (${t('proposal.straight')})' : ''),
              style: soft,
            ),
          if (proposal.stops.isNotEmpty) ...[
            const SizedBox(height: 8),
            Text(
              t('proposal.order'),
              style: AppText.bodyStyle(context, size: 11.5, weight: FontWeight.w600),
            ),
            for (final (index, stop) in proposal.stops.indexed)
              Text(
                '${index + 1}. ${stop.label}'
                '${stop.change.isEmpty ? '' : ' · ${t('proposal.stop.${stop.change}')}'}',
                style: AppText.bodyStyle(
                  context,
                  size: 12.5,
                  weight: stop.change.isEmpty ? FontWeight.w400 : FontWeight.w600,
                ),
              ),
          ],
          const SizedBox(height: 8),
          Text(t('proposal.until', {'time': formatClock(proposal.expiresAt)}), style: soft),
          if (proposal.proposedByName.isNotEmpty)
            Text(t('proposal.from', {'name': proposal.proposedByName}), style: soft),
          const SizedBox(height: 10),
          LoadingButton(
            key: const Key('acceptProposal'),
            label: t('proposal.accept'),
            busyLabel: t('proposal.sending'),
            icon: Icons.check,
            busy: _busy,
            onPressed: _accept,
          ),
          const SizedBox(height: 6),
          OutlinedButton(
            key: const Key('declineProposal'),
            onPressed: _busy ? null : _decline,
            child: Text(t('proposal.decline')),
          ),
        ],
      ),
    );
  }
}

/// Reason and note are optional; what was typed survives a failed send.
class _DeclineSheet extends StatefulWidget {
  const _DeclineSheet();

  @override
  State<_DeclineSheet> createState() => _DeclineSheetState();
}

class _DeclineSheetState extends State<_DeclineSheet> {
  final _note = TextEditingController();
  String? _reason;
  String? _error;
  bool _busy = false;

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  Future<void> _send() async {
    setState(() {
      _busy = true;
      _error = null;
    });
    final controller = AppScope.of(context).controller;
    final messenger = ScaffoldMessenger.maybeOf(context);
    final navigator = Navigator.of(context);
    final t = AppStrings.of(context);
    final error = await controller.answerProposal(
      accept: false,
      reason: _reason,
      note: _note.text.trim(),
    );
    if (!mounted) return;
    if (error == 'network') {
      setState(() {
        _busy = false;
        _error = t.errorText(error);
      });
      return;
    }
    navigator.pop();
    messenger?.showSnackBar(
      error == null
          ? stateSnackBar(Icons.cancel_outlined, t('proposal.declined'))
          : stateSnackBar(Icons.error_outline, t.errorText(error)),
    );
  }

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    final palette = context.palette;
    return SafeArea(
      child: Padding(
        padding: EdgeInsets.fromLTRB(16, 14, 16, 16 + MediaQuery.viewInsetsOf(context).bottom),
        child: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(t('proposal.declineTitle'), style: AppText.displayStyle(context, size: 18)),
              const SizedBox(height: 6),
              Text(
                t('proposal.declineBody'),
                style: AppText.bodyStyle(context, size: 12.5, color: palette.soft),
              ),
              Wrap(
                spacing: 8,
                children: [
                  for (final reason in declineReasons)
                    ChoiceChip(
                      key: Key('reason-$reason'),
                      label: Text(t('proposal.reason.$reason')),
                      selected: _reason == reason,
                      onSelected: (selected) =>
                          setState(() => _reason = selected ? reason : null),
                    ),
                ],
              ),
              const SizedBox(height: 8),
              TextField(
                key: const Key('declineNote'),
                controller: _note,
                maxLength: 140,
                decoration: InputDecoration(labelText: t('proposal.note')),
              ),
              if (_error != null) ...[
                NoticeCard(tone: NoticeTone.danger, message: _error!),
                const SizedBox(height: 8),
              ],
              LoadingButton(
                key: const Key('sendDecline'),
                label: t('proposal.declineSend'),
                busyLabel: t('proposal.sending'),
                busy: _busy,
                onPressed: _send,
              ),
              TextButton(
                onPressed: _busy ? null : () => Navigator.of(context).pop(),
                child: Text(t('common.back')),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
