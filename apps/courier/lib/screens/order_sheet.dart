import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../core/geo.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../models/models.dart';
import '../state/courier_controller.dart';
import '../widgets/action_tile.dart';
import '../widgets/common.dart';
import '../widgets/pickup_flow.dart';
import 'pod_screen.dart';
import 'issue_screen.dart';
import 'chat_screen.dart';
import 'label_print_screen.dart';
import 'label_scan_screen.dart';

/// Full order details and every action available for its current status.
/// "12" rather than "12.0"; up to three decimals.
String _figure(double value) => value.toStringAsFixed(3).replaceFirst(RegExp(r'\.?0+$'), '');

class OrderSheet extends StatefulWidget {
  const OrderSheet({super.key, required this.orderId});

  final String orderId;

  @override
  State<OrderSheet> createState() => _OrderSheetState();
}

class _OrderSheetState extends State<OrderSheet> {
  bool _busy = false;

  Future<void> _run(
    Future<ActionResult?> Function(CourierOrder order) action,
    CourierOrder order,
  ) async {
    if (_busy) return;
    setState(() => _busy = true);
    final result = await action(order);
    if (!mounted) return;
    setState(() => _busy = false);
    if (result == null) return;
    if (!result.ok) {
      final t = AppStrings.of(context);
      showSnack(context, t.errorText(result.error));
    } else if (result.queued) {
      final t = AppStrings.of(context);
      showSnack(context, t('offline.body'));
    }
  }

  Future<void> _openPod(CourierOrder order) async {
    await Navigator.of(context)
        .push(MaterialPageRoute<void>(builder: (_) => PodScreen(orderId: order.id)));
  }

  Future<void> _openIssue(CourierOrder order, {required bool fail}) async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => IssueScreen(orderId: order.id, failDelivery: fail),
      ),
    );
  }

  Future<void> _openChat(CourierOrder order) async {
    await Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => ChatScreen(orderId: order.id, orderLabel: order.label),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final controller = AppScope.of(context).controller;
    final t = AppStrings.of(context);
    final palette = context.palette;
    return ListenableBuilder(
      listenable: controller,
      builder: (context, _) {
        final raw = controller.home?.orderById(widget.orderId);
        if (raw == null) {
          return Padding(
            padding: const EdgeInsets.all(20),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(t('route.noRouteTitle'), style: AppText.displayStyle(context, size: 18)),
                const SizedBox(height: 12),
                OutlinedButton(
                  onPressed: () => Navigator.pop(context),
                  child: Text(t('common.close')),
                ),
              ],
            ),
          );
        }
        final order = controller.statusView(raw);
        final status = order.status;
        return SafeArea(
          child: ConstrainedBox(
            constraints: BoxConstraints(maxHeight: MediaQuery.sizeOf(context).height * 0.88),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(AppSpace.lg, AppSpace.sm, AppSpace.sm, 0),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(order.label, style: AppText.displayStyle(context, size: 22)),
                            Text(
                              t('status.$status'),
                              style: AppText.bodyStyle(
                                context,
                                size: 13,
                                weight: FontWeight.w600,
                                color: palette.route,
                              ),
                            ),
                          ],
                        ),
                      ),
                      IconButton(
                        onPressed: () => Navigator.pop(context),
                        icon: const Icon(Icons.close),
                        tooltip: t('common.close'),
                      ),
                    ],
                  ),
                ),
                Flexible(
                  child: SingleChildScrollView(
                    padding: const EdgeInsets.fromLTRB(
                      AppSpace.lg,
                      AppSpace.md,
                      AppSpace.lg,
                      AppSpace.sm,
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        _InfoRow(label: t('route.customer'), value: order.customer),
                        _InfoRow(
                          label: t('route.address'),
                          value: [
                            order.address,
                            order.parts.apart,
                          ].where((part) => part.isNotEmpty).join(', '),
                        ),
                        if (order.parts.reference.isNotEmpty)
                          _InfoRow(label: t('address.reference'), value: order.parts.reference),
                        if (order.note.trim().isNotEmpty)
                          _InfoRow(label: t('route.note'), value: order.note),
                        _InfoRow(label: t('route.store'), value: order.storeName),
                        if (order.weightKg != null || order.volumeM3 != null)
                          _InfoRow(
                            label: t('route.cargo'),
                            value: [
                              if (order.weightKg != null) '${_figure(order.weightKg!)} kg',
                              if (order.volumeM3 != null) '${_figure(order.volumeM3!)} m³',
                            ].join(' · '),
                            mono: true,
                          ),
                        if (order.dueAt != null)
                          _InfoRow(
                            label: t('route.due'),
                            value: formatDateTime(order.dueAt!),
                            mono: true,
                          ),
                        if (order.attemptsLeft <= 0)
                          Text(
                            t('pod.locked'),
                            style: AppText.bodyStyle(context, size: 13, color: palette.danger),
                          ),
                        if (!order.done) ...[
                          const SizedBox(height: AppSpace.sm),
                          OutlinedButton.icon(
                            key: const Key('sheetPrintLabel'),
                            onPressed: () => openLabelPrint(context, order.id),
                            icon: const Icon(Icons.print_outlined, size: 20),
                            label: Text(t('print.button')),
                          ),
                          const SizedBox(height: AppSpace.sm),
                          Wrap(
                            alignment: WrapAlignment.spaceBetween,
                            children: [
                              TextButton.icon(
                                key: const Key('reportIssueButton'),
                                onPressed: () => _openIssue(order, fail: false),
                                style: TextButton.styleFrom(foregroundColor: palette.ink),
                                icon: const Icon(Icons.report_problem_outlined, size: 18),
                                label: Text(t('route.problem')),
                              ),
                              TextButton.icon(
                                key: const Key('failDeliveryButton'),
                                onPressed: () => _openIssue(order, fail: true),
                                style: TextButton.styleFrom(foregroundColor: palette.danger),
                                icon: const Icon(Icons.cancel_outlined, size: 18),
                                label: Text(t('route.fail')),
                              ),
                            ],
                          ),
                        ] else
                          NoticeCard(
                            tone: status == 'delivered' ? NoticeTone.success : NoticeTone.info,
                            message: t('status.$status'),
                          ),
                      ],
                    ),
                  ),
                ),
                if (!order.done)
                  DecoratedBox(
                    decoration: BoxDecoration(
                      border: Border(top: BorderSide(color: palette.line)),
                    ),
                    child: Padding(
                      padding: const EdgeInsets.fromLTRB(
                        AppSpace.md,
                        AppSpace.sm,
                        AppSpace.md,
                        AppSpace.xs,
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          _primaryAction(order, status, controller),
                          ActionTiles(
                            children: [
                              ActionTile(
                                key: const Key('sheetScanLabel'),
                                icon: Icons.qr_code_scanner,
                                label: t('scan.button'),
                                onPressed: () => openLabelScan(context, order.id),
                              ),
                              ActionTile(
                                icon: Icons.call_outlined,
                                label: t('route.call'),
                                onPressed: order.customerPhone.isEmpty
                                    ? null
                                    : () async {
                                        final ok = await controller.launcher.openDial(
                                          order.customerPhone,
                                        );
                                        if (!ok && context.mounted) {
                                          showSnack(context, t('route.callFailed'));
                                        }
                                      },
                              ),
                              ActionTile(
                                icon: Icons.navigation_outlined,
                                label: t('route.navigate'),
                                onPressed: () =>
                                    openExternalNavigation(context, controller, order.dest),
                              ),
                              ActionTile(
                                icon: Icons.chat_bubble_outline,
                                label: t('route.chat'),
                                onPressed: () => _openChat(order),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
              ],
            ),
          ),
        );
      },
    );
  }

  Widget _primaryAction(CourierOrder order, String status, CourierController controller) {
    final t = AppStrings.of(context);
    switch (status) {
      case 'assigned':
        return LoadingButton(
          key: const Key('actionStartPickup'),
          label: t('route.enRoutePickup'),
          icon: Icons.local_shipping_outlined,
          busy: _busy,
          onPressed: () => _run(controller.startToPickup, order),
        );
      case 'en_route_pickup':
        return LoadingButton(
          key: const Key('actionPickup'),
          label: t('route.picked'),
          icon: Icons.inventory_2_outlined,
          busy: _busy,
          onPressed: () => _run((order) => confirmPickupFlow(context, controller, order), order),
        );
      case 'picked_up':
        return LoadingButton(
          key: const Key('actionStartDropoff'),
          label: t('route.enRouteDropoff'),
          icon: Icons.navigation_outlined,
          busy: _busy,
          onPressed: () => _run(controller.startDelivery, order),
        );
      case 'en_route_dropoff':
        return LoadingButton(
          key: const Key('actionArrive'),
          label: t('route.arrived'),
          icon: Icons.place_outlined,
          busy: _busy,
          onPressed: () => _run(controller.confirmArrival, order),
        );
      case 'arrived':
        return LoadingButton(
          key: const Key('actionPod'),
          label: t('route.deliver'),
          icon: Icons.assignment_turned_in_outlined,
          busy: _busy,
          onPressed: () => _openPod(order),
        );
      default:
        return const SizedBox.shrink();
    }
  }
}

class _InfoRow extends StatelessWidget {
  const _InfoRow({required this.label, required this.value, this.mono = false});

  final String label;
  final String value;
  final bool mono;

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Eyebrow(label),
          const SizedBox(height: 2),
          Text(
            value,
            style: mono
                ? AppText.monoStyle(context, size: 13, weight: FontWeight.w600)
                : AppText.bodyStyle(context, size: 14, color: palette.ink),
          ),
        ],
      ),
    );
  }
}

Future<void> showOrderSheet(BuildContext context, String orderId) => showModalBottomSheet<void>(
  context: context,
  isScrollControlled: true,
  builder: (_) => OrderSheet(orderId: orderId),
);
