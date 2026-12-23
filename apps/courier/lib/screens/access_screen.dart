import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../widgets/common.dart';
import 'company_sheet.dart';

/// Waiting for approval or suspended: no route, order or message of the company is shown.
class AccessScreen extends StatelessWidget {
  const AccessScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final controller = AppScope.of(context).controller;
    final t = AppStrings.of(context);
    final pending = controller.access == 'pending_approval';
    return Scaffold(
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(20),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                EmptyState(
                  key: Key('access-${controller.access}'),
                  icon: pending ? Icons.hourglass_empty : Icons.pause_circle_outline,
                  title: t(pending ? 'access.pendingTitle' : 'access.suspendedTitle'),
                  body: t(pending ? 'access.pendingBody' : 'access.suspendedBody', {
                    'business': controller.businessName.isEmpty
                        ? t('access.unknownBusiness')
                        : controller.businessName,
                  }),
                ),
                const SizedBox(height: 16),
                FilledButton(
                  key: const Key('accessCheck'),
                  onPressed: controller.refresh,
                  child: Text(t('access.check')),
                ),
                const SizedBox(height: 8),
                OutlinedButton(
                  key: const Key('accessCompanies'),
                  onPressed: () => showCompanySheet(context),
                  child: Text(t('company.title')),
                ),
                const SizedBox(height: 8),
                Align(
                  child: Text(
                    controller.courierName,
                    style: AppText.bodyStyle(context, size: 12, color: context.palette.soft),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
