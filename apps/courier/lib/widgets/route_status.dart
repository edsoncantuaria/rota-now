import 'package:flutter/material.dart';

import '../core/i18n.dart';
import '../core/theme.dart';
import '../models/risk_models.dart';

/// Says only what the driver needs to know about the numbers; which service
/// answered and what it cannot do open on demand.
class RouteStatus extends StatelessWidget {
  const RouteStatus(this.result, {super.key});

  final RiskComparison result;

  bool get _estimated => result.trafficSource == 'hourly_model';

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    return Align(
      alignment: AlignmentDirectional.centerStart,
      child: TextButton.icon(
        key: const Key('riskInfo'),
        onPressed: () => _explain(context),
        iconAlignment: IconAlignment.end,
        icon: const Icon(Icons.info_outline, size: 18),
        label: Text(
          t(
            _estimated
                ? 'risk.chip.traffic'
                : result.degraded
                ? 'risk.chip.approximate'
                : 'risk.info.title',
          ),
        ),
      ),
    );
  }

  Future<void> _explain(BuildContext context) {
    final t = AppStrings.of(context);
    final has = result.warnings.contains;
    final factor = result.trafficFactor.toStringAsFixed(2);
    final lines = [
      if (_estimated) t('risk.info.hourly', {'factor': factor}),
      if (has('engine_alternatives_only')) ...[
        t('risk.info.alternatives'),
        t('risk.info.carOnly'),
      ],
      if (has('engine_blocks_only')) t('risk.info.blocksOnly'),
      if (result.warnings.any((w) => w.startsWith('engine_failed_')))
        t('risk.info.fallback'),
      if (has('traffic_provider_unsupported')) t('risk.info.provider'),
      t('risk.disclaimer'),
      if (result.engine.isNotEmpty)
        t('risk.info.engine', {'engine': result.engine}),
    ];
    return showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (context) => SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(16, 0, 16, 20),
          child: Column(
            key: const Key('riskInfoSheet'),
            crossAxisAlignment: CrossAxisAlignment.start,
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                t('risk.info.title'),
                style: AppText.bodyStyle(
                  context,
                  size: 15,
                  weight: FontWeight.w700,
                ),
              ),
              for (final line in lines) ...[
                const SizedBox(height: 8),
                Text(line, style: AppText.bodyStyle(context, size: 13)),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
