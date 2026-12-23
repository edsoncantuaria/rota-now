/// What a comparison has to admit before anyone trusts it: coverage, sources and cameras.
library;

import 'package:flutter/material.dart';

import '../core/geo.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../models/risk_models.dart';
import 'common.dart';

/// Shown whenever the lower-risk option may not be called safe.
class RouteAlert extends StatelessWidget {
  const RouteAlert(this.result, {super.key});

  final RiskComparison result;

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    final (title, text) = switch (result.coverage) {
      RiskCoverage.none => ('risk.alert.none', 'risk.alert.noneText'),
      RiskCoverage.partial => ('risk.alert.partial', 'risk.alert.partialText'),
      RiskCoverage.full => ('risk.alert.lowest', null),
    };
    return NoticeCard(
      key: const Key('riskAlert'),
      tone: NoticeTone.warning,
      title: t(title),
      message: [
        if (text != null) t(text),
        if (result.degraded) t('risk.alert.degraded'),
        if (result.sources.historyOnlyStops)
          t('risk.alert.historyOnly')
        else if (!result.sources.watchesRoute)
          t('risk.alert.live'),
      ].join(' '),
    );
  }
}

/// Heuristic warning, live sources, fixed base and speed cameras, in small print.
class RiskFootnotes extends StatelessWidget {
  const RiskFootnotes(this.result, {super.key});

  final RiskComparison result;

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    final sources = result.sources;
    final cameras = result.cameras;
    final lines = <String>[
      for (final source in sources.live)
        '${t('risk.source.${source.id}')}: ${t(source.noCredentials ? 'risk.live.noCredentials' : 'risk.live.${source.status}')}'
            '${sources.watchedAreas.isEmpty ? '' : ' · ${t('risk.live.areas', {'areas': sources.watchedAreas.join(', ')})}'}'
            '${source.truncated ? '. ${t('risk.live.truncated')}' : ''}',
      sources.lastSyncAt == null
          ? t('risk.live.never')
          : t('risk.live.lastSync', {
              'time': formatDateTime(sources.lastSyncAt!),
            }),
      sources.baseline == null
          ? t('risk.fixedBaseOff')
          : t('risk.fixedBase', {
              'from': sources.baseline!.from,
              'to': sources.baseline!.to,
              'year': sources.baseline!.limitsYear,
            }),
      if (cameras.collectedAt == null)
        t('risk.cameras.noBase')
      else ...[
        cameras.safe + cameras.fast == 0
            ? t('risk.cameras.none')
            : t('risk.cameras.near', {
                'safe': cameras.safe,
                'fast': cameras.fast,
              }),
        t('risk.cameras.attribution', {'date': cameras.collectedAt!}),
      ],
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          t('risk.disclaimer'),
          key: const Key('riskHeuristic'),
          style: AppText.bodyStyle(
            context,
            size: 12.5,
            weight: FontWeight.w600,
          ),
        ),
        const SizedBox(height: 4),
        Text(
          lines.join('\n'),
          key: const Key('riskSources'),
          style: AppText.bodyStyle(
            context,
            size: 11.5,
            color: context.palette.soft,
          ),
        ),
      ],
    );
  }
}
