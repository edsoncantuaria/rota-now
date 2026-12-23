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

class _CompanySheet extends StatefulWidget {
  const _CompanySheet();

  @override
  State<_CompanySheet> createState() => _CompanySheetState();
}

class _CompanySheetState extends State<_CompanySheet> {
  Future<Map<String, bool?>>? _statuses;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _statuses ??= AppScope.of(context).controller.companyStatuses();
  }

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
        builder: (context, _) => FutureBuilder<Map<String, bool?>>(
          future: _statuses,
          builder: (context, snapshot) => SingleChildScrollView(
            padding: const EdgeInsets.fromLTRB(AppSpace.lg, AppSpace.md, AppSpace.lg, AppSpace.lg),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(t('company.title'), style: AppText.displayStyle(context, size: 20)),
                const SizedBox(height: AppSpace.xs),
                Text(
                  t('company.lead'),
                  style: AppText.bodyStyle(context, size: 13, color: palette.soft),
                ),
                const SizedBox(height: AppSpace.md),
                for (final credential in controller.credentials) ...[
                  _CompanyRow(
                    credential: credential,
                    selected: credential.id == controller.credentialId,
                    online: credential.id == controller.credentialId
                        ? controller.sharing
                        : snapshot.data?[credential.id],
                    checking: snapshot.connectionState != ConnectionState.done,
                    onTap: () async {
                      Navigator.pop(context);
                      await controller.switchCredential(credential.id);
                    },
                    onRemove: () => _remove(context, controller, credential),
                  ),
                  Divider(height: 1, color: palette.line),
                ],
                const SizedBox(height: AppSpace.lg),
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
      ),
    );
  }
}

class _CompanyRow extends StatelessWidget {
  const _CompanyRow({
    required this.credential,
    required this.selected,
    required this.online,
    required this.checking,
    required this.onTap,
    required this.onRemove,
  });

  final Credential credential;
  final bool selected;

  /// Null while asking, or when the company could not be reached.
  final bool? online;
  final bool checking;
  final VoidCallback onTap;
  final VoidCallback onRemove;

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    final palette = context.palette;
    final status = switch (online) {
      true => t('company.online'),
      false => t('company.offline'),
      null => checking ? t('company.checking') : t('company.unknownStatus'),
    };
    return ListTile(
      key: Key('company-${credential.id}'),
      contentPadding: EdgeInsets.zero,
      selected: selected,
      minVerticalPadding: AppSpace.md,
      leading: Icon(
        selected ? Icons.check_circle : Icons.circle_outlined,
        color: selected ? palette.route : palette.soft,
      ),
      title: Text(
        credential.business.isEmpty ? t('company.unnamed') : credential.business,
        style: AppText.bodyStyle(context, size: 15, weight: FontWeight.w600),
      ),
      subtitle: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            status,
            key: Key('status-${credential.id}'),
            style: AppText.bodyStyle(
              context,
              size: 13,
              weight: FontWeight.w600,
              color: online == true ? palette.route : palette.soft,
            ),
          ),
          Text(
            selected
                ? '${credential.courierName} · ${t('company.selected')}'
                : credential.courierName,
            style: AppText.bodyStyle(context, size: 12, color: palette.soft),
          ),
        ],
      ),
      trailing: IconButton(
        key: Key('remove-${credential.id}'),
        tooltip: t('company.removeConfirm'),
        onPressed: onRemove,
        icon: Icon(Icons.delete_outline, color: palette.soft),
      ),
      onTap: onTap,
    );
  }
}
