import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../data/credentials.dart';
import '../state/courier_controller.dart';
import '../widgets/common.dart';
import 'pairing_screen.dart';

/// Companies that credentialed this driver: switch, add with a new code or remove one.
Future<void> showCompanySheet(BuildContext context) => showModalBottomSheet<void>(
  context: context,
  isScrollControlled: true,
  builder: (_) => const _CompanySheet(),
);

class _CompanySheet extends StatelessWidget {
  const _CompanySheet();

  Future<void> _remove(
    BuildContext context,
    CourierController controller,
    Credential credential,
  ) async {
    final t = AppStrings.of(context);
    final confirmed = await confirmDialog(
      context,
      title: t('company.removeTitle', {'business': credential.business}),
      body: t('company.removeBody'),
      cancelLabel: t('common.cancel'),
      confirmLabel: t('company.removeConfirm'),
      destructive: true,
    );
    if (confirmed) await controller.removeCredential(credential.id);
  }

  @override
  Widget build(BuildContext context) {
    final controller = AppScope.of(context).controller;
    final t = AppStrings.of(context);
    final palette = context.palette;
    return SafeArea(
      child: ListenableBuilder(
        listenable: controller,
        builder: (context, _) => SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(t('company.title'), style: AppText.displayStyle(context, size: 18)),
              const SizedBox(height: 4),
              Text(t('company.lead'), style: AppText.bodyStyle(context, size: 12.5, color: palette.soft)),
              const SizedBox(height: 8),
              for (final credential in controller.credentials)
                ListTile(
                  key: Key('company-${credential.id}'),
                  contentPadding: EdgeInsets.zero,
                  leading: Icon(
                    credential.id == controller.credentialId
                        ? Icons.radio_button_checked
                        : Icons.radio_button_off,
                    color: credential.id == controller.credentialId ? palette.route : palette.soft,
                  ),
                  title: Text(
                    credential.business.isEmpty ? t('company.unnamed') : credential.business,
                    style: AppText.bodyStyle(context, weight: FontWeight.w600),
                  ),
                  subtitle: Text(credential.courierName),
                  trailing: IconButton(
                    key: Key('remove-${credential.id}'),
                    tooltip: t('company.removeConfirm'),
                    onPressed: () => _remove(context, controller, credential),
                    icon: Icon(Icons.delete_outline, color: palette.danger),
                  ),
                  onTap: () async {
                    Navigator.pop(context);
                    await controller.switchCredential(credential.id);
                  },
                ),
              const SizedBox(height: 8),
              FilledButton.icon(
                key: const Key('addCompany'),
                onPressed: () {
                  final navigator = Navigator.of(context);
                  navigator.pop();
                  navigator.push(
                    MaterialPageRoute<void>(builder: (_) => const PairingScreen(adding: true)),
                  );
                },
                icon: const Icon(Icons.add, size: 18),
                label: Text(t('company.add')),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
