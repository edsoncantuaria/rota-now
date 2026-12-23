import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../core/geo.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../models/history.dart';
import '../state/history_loader.dart';
import '../widgets/chat_days.dart';
import '../widgets/common.dart';
import '../widgets/truck_loader.dart';

/// What the driver did, and what the company did, in a period.
class HistoryTab extends StatefulWidget {
  const HistoryTab({super.key});

  @override
  State<HistoryTab> createState() => _HistoryTabState();
}

class _HistoryTabState extends State<HistoryTab> {
  HistoryLoader? _loader;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _loader ??= HistoryLoader(AppScope.of(context).controller)..load();
  }

  @override
  void dispose() {
    _loader?.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final loader = _loader!;
    final controller = AppScope.of(context).controller;
    final t = AppStrings.of(context);
    final palette = context.palette;
    return ListenableBuilder(
      listenable: loader,
      builder: (context, _) {
        final items = loader.items;
        return RefreshIndicator.noSpinner(
          onRefresh: loader.load,
          child: ListView.builder(
            key: const Key('historyList'),
            physics: const AlwaysScrollableScrollPhysics(),
            padding: const EdgeInsets.only(bottom: AppSpace.xl),
            itemCount: items.length + 2,
            itemBuilder: (context, index) {
              if (index == 0) {
                return _Filters(loader: loader, several: controller.credentials.length > 1);
              }
              if (index <= items.length) {
                final item = items[index - 1];
                final newDay = index == 1 || !sameDay(items[index - 2].at, item.at);
                return Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (newDay) DaySeparator(at: item.at, now: controller.now),
                    _HistoryRow(item: item, showBusiness: loader.allCompanies),
                  ],
                );
              }
              if (loader.loading) {
                return const Padding(
                  padding: EdgeInsets.only(top: AppSpace.lg),
                  child: TruckLoading(width: 96),
                );
              }
              if (loader.failed) {
                return EmptyState(
                  key: const Key('historyError'),
                  icon: Icons.cloud_off_outlined,
                  title: t('history.loadFailed'),
                  body: t('history.loadFailedBody'),
                  actionLabel: t('common.retry'),
                  onAction: loader.load,
                );
              }
              if (items.isEmpty) {
                return EmptyState(
                  key: const Key('historyEmpty'),
                  icon: Icons.receipt_long_outlined,
                  title: t('history.emptyTitle'),
                  body: t('history.emptyBody'),
                );
              }
              return loader.hasMore
                  ? Padding(
                      padding: const EdgeInsets.all(AppSpace.lg),
                      child: OutlinedButton(
                        key: const Key('historyMore'),
                        onPressed: loader.loadMore,
                        child: Text(t('history.more')),
                      ),
                    )
                  : Divider(height: 1, color: palette.line);
            },
          ),
        );
      },
    );
  }
}

class _Filters extends StatelessWidget {
  const _Filters({required this.loader, required this.several});

  final HistoryLoader loader;
  final bool several;

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    final palette = context.palette;
    final mine = loader.mine;
    final company = loader.company;
    return Padding(
      padding: const EdgeInsets.fromLTRB(AppSpace.lg, AppSpace.md, AppSpace.lg, 0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(t('history.title'), style: AppText.displayStyle(context, size: 22)),
          const SizedBox(height: AppSpace.sm),
          if (several) ...[
            SegmentedButton<bool>(
              key: const Key('historyScope'),
              showSelectedIcon: false,
              segments: [
                ButtonSegment(value: false, label: Text(t('history.current'))),
                ButtonSegment(value: true, label: Text(t('history.allCompanies'))),
              ],
              selected: {loader.allCompanies},
              onSelectionChanged: (value) => loader.setAllCompanies(value.first),
            ),
            const SizedBox(height: AppSpace.sm),
          ],
          SegmentedButton<HistoryPeriod>(
            key: const Key('historyPeriod'),
            showSelectedIcon: false,
            segments: [
              ButtonSegment(value: HistoryPeriod.today, label: Text(t('history.today'))),
              ButtonSegment(value: HistoryPeriod.week, label: Text(t('history.week'))),
              ButtonSegment(value: HistoryPeriod.month, label: Text(t('history.month'))),
            ],
            selected: {loader.period},
            onSelectionChanged: (value) => loader.setPeriod(value.first),
          ),
          const SizedBox(height: AppSpace.md),
          // The counters are the status filter: tapping one narrows the list.
          Row(
            children: [
              for (final (status, label, value) in [
                ('delivered', t('history.delivered'), mine.delivered),
                ('failed', t('history.failed'), mine.failed),
                ('pickup', t('history.pickups'), mine.pickups),
              ])
                Expanded(
                  child: _Counter(
                    key: Key('history-$status'),
                    label: label,
                    value: value,
                    selected: loader.status == status,
                    color: status == 'failed' ? palette.danger : palette.ink,
                    onTap: () => loader.setStatus(loader.status == status ? 'all' : status),
                  ),
                ),
            ],
          ),
          const SizedBox(height: AppSpace.sm),
          Text(
            t('history.companyTotals', {
              'pickups': company.pickups,
              'delivered': company.delivered,
              'failed': company.failed,
            }),
            key: const Key('historyCompanyTotals'),
            style: AppText.bodyStyle(context, size: 12.5, color: palette.soft),
          ),
          if (loader.unreachable.isNotEmpty) ...[
            const SizedBox(height: AppSpace.sm),
            NoticeCard(
              tone: NoticeTone.warning,
              message: t('history.partial', {'business': loader.unreachable.join(', ')}),
            ),
          ],
          const SizedBox(height: AppSpace.sm),
        ],
      ),
    );
  }
}

class _Counter extends StatelessWidget {
  const _Counter({
    super.key,
    required this.label,
    required this.value,
    required this.selected,
    required this.color,
    required this.onTap,
  });

  final String label;
  final int value;
  final bool selected;
  final Color color;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    return Semantics(
      selected: selected,
      button: true,
      child: InkWell(
        onTap: onTap,
        child: AnimatedContainer(
          duration: AppMotion.scaled(context, AppMotion.quick),
          padding: const EdgeInsets.symmetric(vertical: AppSpace.sm),
          decoration: BoxDecoration(
            border: Border(
              bottom: BorderSide(color: selected ? palette.route : palette.line, width: 2),
            ),
          ),
          child: Column(
            children: [
              Text('$value', style: AppText.monoStyle(context, size: 24, color: color)),
              Text(
                label,
                textAlign: TextAlign.center,
                style: AppText.bodyStyle(context, size: 12, color: palette.soft),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _HistoryRow extends StatelessWidget {
  const _HistoryRow({required this.item, required this.showBusiness});

  final HistoryItem item;
  final bool showBusiness;

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    final palette = context.palette;
    final (icon, color, title) = switch (item.type) {
      'pickup' => (Icons.inventory_2_outlined, palette.select, t('history.pickup')),
      'failed' => (Icons.cancel_outlined, palette.danger, t('history.failure')),
      _ => (Icons.check_circle_outline, palette.route, t('history.delivery')),
    };
    final detail = [
      item.address,
      if (item.reason.isNotEmpty) item.reason,
      if (showBusiness) item.business,
    ].join(' · ');
    return Padding(
      key: Key('historyItem-${item.id}'),
      padding: const EdgeInsets.symmetric(horizontal: AppSpace.lg, vertical: AppSpace.sm),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 20, color: color),
          const SizedBox(width: AppSpace.md),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '$title · ${item.label}',
                  style: AppText.bodyStyle(context, size: 14, weight: FontWeight.w600),
                ),
                Text(item.place, style: AppText.bodyStyle(context, size: 13)),
                Text(detail, style: AppText.bodyStyle(context, size: 12, color: palette.soft)),
                if (item.offSite)
                  Text(
                    t('history.offSite'),
                    style: AppText.bodyStyle(
                      context,
                      size: 12,
                      weight: FontWeight.w600,
                      color: palette.warnInk,
                    ),
                  ),
              ],
            ),
          ),
          const SizedBox(width: AppSpace.sm),
          Text(formatClock(item.at), style: AppText.monoStyle(context, color: palette.soft)),
        ],
      ),
    );
  }
}
