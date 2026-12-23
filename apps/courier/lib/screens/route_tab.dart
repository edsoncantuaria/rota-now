import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../core/geo.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../models/models.dart';
import '../state/courier_controller.dart';
import '../widgets/app_map.dart';
import '../widgets/appear.dart';
import '../widgets/action_tile.dart';
import '../widgets/common.dart';
import '../widgets/pickup_flow.dart';
import '../widgets/alert_card.dart';
import '../widgets/floating_card.dart';
import '../widgets/proposal_card.dart';
import 'order_sheet.dart';
import 'chat_screen.dart';
import 'detour_sheet.dart';
import 'label_scan_screen.dart';
import 'pod_screen.dart';
import 'risk_routes_screen.dart';

MapStopKind mapKindFor(String kind) => switch (kind) {
  'pickup' || 'singlePickup' => MapStopKind.pickup,
  'dropoff' || 'singleDropoff' => MapStopKind.dropoff,
  'start' => MapStopKind.start,
  'end' => MapStopKind.end,
  _ => MapStopKind.single,
};

List<MapStopMarker> markersForRoute(ActiveRoute? route, String? currentKey) => [
  if (route != null)
    for (final stop in route.stops)
      MapStopMarker(
        key: stop.key,
        point: stop.point,
        badge: '${stop.number}',
        kind: mapKindFor(stop.kind),
        label: stop.label,
        completed: stop.completed,
        feasible: stop.feasible,
        reason: stop.reason,
        selected: stop.key == currentKey,
      ),
];

String fitKeyFor(ActiveRoute? route, bool hasPosition) {
  if (route == null) return 'none:$hasPosition';
  return '${route.fromPlanner}:${route.planId ?? ''}:${route.stops.map((s) => s.key).join(',')}:$hasPosition';
}

/// Share of the height covered by the route sheet.
const _sheetFraction = 0.58;

class RouteTab extends StatefulWidget {
  const RouteTab({super.key});

  @override
  State<RouteTab> createState() => _RouteTabState();
}

class _RouteTabState extends State<RouteTab> {
  bool _actionBusy = false;
  bool _accepting = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final t = AppStrings.of(context);
    final controller = AppScope.of(context).controller;
    controller.notificationTitle = t('appName');
    controller.notificationText = t('share.on');
  }

  Future<void> _perform(Future<ActionResult?> Function() action) async {
    if (_actionBusy) return;
    setState(() => _actionBusy = true);
    final result = await action();
    if (!mounted) return;
    setState(() => _actionBusy = false);
    // The driver went back from a question: nothing was sent.
    if (result == null) return;
    final t = AppStrings.of(context);
    if (!result.ok) {
      showSnack(context, t.errorText(result.error));
    } else if (result.queued) {
      showSnack(context, t('offline.body'));
    }
  }

  Future<void> _acceptRoute() async {
    if (_accepting) return;
    setState(() => _accepting = true);
    await AppScope.of(context).controller.acceptNewRoute();
    if (!mounted) return;
    setState(() => _accepting = false);
  }

  Future<void> _geofenceAction(CourierOrder order, String kind) async {
    if (kind == 'arrived_dropoff') {
      await Navigator.of(context)
          .push(MaterialPageRoute<void>(builder: (_) => PodScreen(orderId: order.id)));
    } else {
      await _perform(() => confirmPickupFlow(context, AppScope.of(context).controller, order));
    }
  }

  @override
  Widget build(BuildContext context) {
    final scope = AppScope.of(context);
    final controller = scope.controller;
    final t = AppStrings.of(context);
    final palette = context.palette;
    return ListenableBuilder(
      listenable: controller,
      builder: (context, _) {
        final route = controller.activeRoute;
        final current = controller.currentStop;
        final markers = markersForRoute(route, current?.key);
        final geofenceCenters = current == null ? const <GeoPoint>[] : [current.point];
        final fitKey = fitKeyFor(route, controller.position != null);
        final notice = controller.geofenceNotice;
        final failed = controller.failedActions.isEmpty ? null : controller.failedActions.first;
        final plan = controller.assignedPlan;
        // One decision at a time: a pending change comes before the manifest receipt.
        final proposal = controller.proposal;
        final showNewPlan = proposal == null && controller.showNewRouteCard && plan != null;
        return LayoutBuilder(
          builder: (context, constraints) => Stack(
            fit: StackFit.expand,
            children: [
              CourierMap(
                fitPadding: EdgeInsets.fromLTRB(
                  44,
                  48,
                  64,
                  constraints.maxHeight * _sheetFraction + 96,
                ),
                stops: markers,
                zones: controller.riskLayer.zones,
                polyline: route?.geometry ?? const [],
                courierPosition: controller.position,
                geofenceCenters: geofenceCenters,
                geofenceRadiusM: controller.geofenceRadiusM,
                fitKey: fitKey,
                enableTiles: scope.enableMapTiles,
                attributionAlignment: Alignment.topLeft,
              ),
              Positioned(
                right: 12,
                top: 12,
                child: SheetPanel(
                  padding: const EdgeInsets.all(2),
                  child: IconButton(
                    key: const Key('openFullMap'),
                    tooltip: t('route.openMap'),
                    onPressed: () =>
                        Navigator.of(context)
                            .push(MaterialPageRoute<void>(builder: (_) => const MapPage())),
                    icon: const Icon(Icons.fullscreen, size: 22),
                  ),
                ),
              ),
              if (current != null)
                Positioned(
                  right: 12,
                  bottom: constraints.maxHeight * _sheetFraction + 12,
                  child: const DetourButton(),
                ),
              Align(
                alignment: Alignment.bottomCenter,
                child: FractionallySizedBox(
                  heightFactor: _sheetFraction,
                  child: Container(
                    width: double.infinity,
                    decoration: BoxDecoration(
                      color: palette.sheet,
                      borderRadius: const BorderRadius.vertical(
                        top: Radius.circular(AppText.radiusPanel),
                      ),
                      border: Border(
                        top: BorderSide(color: palette.line, width: AppText.hairline),
                      ),
                    ),
                    child: SafeArea(
                      top: false,
                      child: Column(
                        children: [
                          Expanded(
                            child: SingleChildScrollView(
                              padding: const EdgeInsets.fromLTRB(14, 8, 14, 16),
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.stretch,
                                children: [
                                  Center(
                                    child: Container(
                                      width: 40,
                                      height: 4,
                                      margin: const EdgeInsets.only(bottom: 10),
                                      decoration: BoxDecoration(
                                        color: palette.line,
                                        borderRadius: BorderRadius.circular(2),
                                      ),
                                    ),
                                  ),
                                  const FloatingPermissionCard(),
                                  const ProposalAlertCard(),
                                  if (controller.offline) ...[
                                    NoticeCard(
                                      key: const Key('offlineNotice'),
                                      tone: NoticeTone.warning,
                                      icon: Icons.wifi_off,
                                      title: t('offline.title'),
                                      message: t('offline.body'),
                                    ),
                                    const SizedBox(height: 8),
                                  ],
                                  if (controller.locationDenied) ...[
                                    NoticeCard(
                                      key: const Key('locationDenied'),
                                      tone: NoticeTone.warning,
                                      title: t('location.deniedTitle'),
                                      message: t('location.deniedBody'),
                                      actionLabel: t('location.retry'),
                                      onAction: controller.requestLocationPermission,
                                    ),
                                    const SizedBox(height: 8),
                                  ],
                                  if (proposal != null) ...[
                                    Appear(
                                      key: ValueKey(proposal.id),
                                      child: ProposalCard(proposal: proposal),
                                    ),
                                    const SizedBox(height: 8),
                                  ] else if (controller.proposalEnded != null) ...[
                                    NoticeCard(
                                      key: const Key('proposalEnded'),
                                      icon: controller.proposalEnded == 'expired'
                                          ? Icons.timer_off_outlined
                                          : Icons.undo,
                                      title: t('proposal.${controller.proposalEnded}'),
                                      message: t('proposal.kept'),
                                      onDismiss: controller.dismissProposalEnded,
                                    ),
                                    const SizedBox(height: 8),
                                  ],
                                  if (showNewPlan) ...[
                                    Appear(
                                      child: SheetPanel(
                                        key: const Key('newRouteCard'),
                                        child: Column(
                                          crossAxisAlignment: CrossAxisAlignment.stretch,
                                          children: [
                                            Row(
                                              children: [
                                                Icon(
                                                  Icons.alt_route,
                                                  size: 20,
                                                  color: palette.select,
                                                ),
                                                const SizedBox(width: 8),
                                                Expanded(
                                                  child: Text(
                                                    t('route.newPlanTitle'),
                                                    style: AppText.displayStyle(context, size: 16),
                                                  ),
                                                ),
                                              ],
                                            ),
                                            const SizedBox(height: 4),
                                            Text(
                                              t('route.newPlanBody', {
                                                'name': plan.name,
                                                'n': plan.operationalStops.length,
                                              }),
                                              style: AppText.bodyStyle(
                                                context,
                                                size: 13,
                                                color: palette.soft,
                                              ),
                                            ),
                                            const SizedBox(height: 10),
                                            LoadingButton(
                                              key: const Key('acceptRoute'),
                                              label: t('route.confirmReceipt'),
                                              busyLabel: t('route.confirming'),
                                              icon: Icons.done_all,
                                              busy: _accepting,
                                              onPressed: _acceptRoute,
                                            ),
                                          ],
                                        ),
                                      ),
                                    ),
                                    const SizedBox(height: 8),
                                  ],
                                  if (notice != null) ...[
                                    Builder(
                                      builder: (context) {
                                        final order = controller.home?.orderById(notice.orderId);
                                        final isPickup = notice.kind == 'arrived_pickup';
                                        return NoticeCard(
                                          key: const Key('geofenceBanner'),
                                          tone: NoticeTone.info,
                                          icon: Icons.place_outlined,
                                          title: t(
                                            isPickup
                                                ? 'route.geofencePickup'
                                                : 'route.geofenceDropoff',
                                          ),
                                          message: t(
                                            isPickup
                                                ? 'route.geofencePickupBody'
                                                : 'route.geofenceDropoffBody',
                                            {'label': notice.label},
                                          ),
                                          actionLabel: order == null
                                              ? null
                                              : t(isPickup ? 'route.picked' : 'route.deliver'),
                                          onAction: order == null
                                              ? null
                                              : () => _geofenceAction(
                                                  controller.statusView(order),
                                                  notice.kind,
                                                ),
                                          onDismiss: controller.dismissGeofenceNotice,
                                        );
                                      },
                                    ),
                                    const SizedBox(height: 8),
                                  ],
                                  if (failed != null) ...[
                                    NoticeCard(
                                      key: const Key('failedBanner'),
                                      tone: NoticeTone.danger,
                                      title: t('sync.failedTitle'),
                                      message:
                                          '${t(controller.actionLabelKey(failed))}${failed.label.isEmpty ? '' : ' · ${failed.label}'}: ${t.errorText(failed.error)}',
                                      actionLabel: t('common.retry'),
                                      onAction: () =>
                                          controller.retryFailedAction(failed.clientMutationId),
                                      onDismiss: () =>
                                          controller.dismissFailedAction(failed.clientMutationId),
                                    ),
                                    const SizedBox(height: 8),
                                  ],
                                  if (route == null)
                                    _NoRouteBody(controller: controller)
                                  else
                                    _RouteBody(
                                      controller: controller,
                                      route: route,
                                      current: current,
                                      actionBusy: _actionBusy,
                                      awaitingReceipt: showNewPlan,
                                      onPerform: _perform,
                                    ),
                                ],
                              ),
                            ),
                          ),
                          if (current != null && route != null)
                            _StopActions(
                              stop: current,
                              controller: controller,
                              actionBusy: _actionBusy,
                              awaitingReceipt: showNewPlan,
                              onPerform: _perform,
                            ),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ],
          ),
        );
      },
    );
  }
}

class _NoRouteBody extends StatelessWidget {
  const _NoRouteBody({required this.controller});

  final CourierController controller;

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    final palette = context.palette;
    final stats = controller.home?.stats;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SizedBox(height: 6),
        EmptyState(
          icon: Icons.route_outlined,
          title: t('route.noRouteTitle'),
          body: t('route.noRouteBody'),
        ),
        if (stats != null) ...[
          const Divider(height: 20),
          Row(
            children: [
              Expanded(
                child: _StatCell(label: t('route.deliveriesToday'), value: '${stats.deliveries}'),
              ),
              Expanded(
                child: _StatCell(
                  label: t('route.avgTime'),
                  value: stats.avgMinutes == null ? '—' : '${stats.avgMinutes} min',
                ),
              ),
              Expanded(
                child: _StatCell(
                  label: t('route.distanceToday'),
                  value: formatDistance(stats.distanceM),
                ),
              ),
            ],
          ),
        ],
        const SizedBox(height: 10),
        OutlinedButton.icon(
          key: const Key('refreshLoads'),
          onPressed: controller.refresh,
          icon: const Icon(Icons.refresh, size: 18),
          label: Text(t('route.checkAgain')),
        ),
        const SizedBox(height: 10),
        Text(
          t('account.sharingRules'),
          style: AppText.bodyStyle(context, size: 11.5, color: palette.soft),
        ),
      ],
    );
  }
}

class _StatCell extends StatelessWidget {
  const _StatCell({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    children: [
      Eyebrow(label),
      const SizedBox(height: 2),
      Text(value, style: AppText.monoStyle(context, size: 15, weight: FontWeight.w700)),
    ],
  );
}

class _RouteBody extends StatelessWidget {
  const _RouteBody({
    required this.controller,
    required this.route,
    required this.current,
    required this.actionBusy,
    required this.awaitingReceipt,
    required this.onPerform,
  });

  final CourierController controller;
  final ActiveRoute route;
  final RouteStop? current;
  final bool actionBusy;
  final bool awaitingReceipt;
  final Future<void> Function(Future<ActionResult?> Function() action) onPerform;

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    final palette = context.palette;
    final title = route.fromPlanner
        ? t('route.plannerNavTitle')
        : route.title.isNotEmpty
        ? route.title
        : controller.assignedPlan != null
        ? t('route.planFrom')
        : t('route.activeOrders');
    final done = route.stops.where((s) => s.completed).length;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Eyebrow(t('route.myRoute')),
                  Text(title, style: AppText.displayStyle(context, size: 19)),
                  const SizedBox(height: 2),
                  Text(
                    t('route.progress', {'done': done, 'total': route.stops.length}),
                    style: AppText.bodyStyle(
                      context,
                      size: 11,
                      weight: FontWeight.w400,
                      color: palette.soft,
                    ),
                  ),
                ],
              ),
            ),
            if (route.distanceM > 0)
              Padding(
                padding: const EdgeInsets.only(left: 8, top: 6),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.end,
                  children: [
                    Text(
                      formatDistance(route.distanceM),
                      style: AppText.monoStyle(context, size: 12, weight: FontWeight.w700),
                    ),
                    if (route.durationS > 0)
                      Text(
                        formatDuration(route.durationS),
                        style: AppText.monoStyle(
                          context,
                          size: 10,
                          weight: FontWeight.w400,
                          color: palette.soft,
                        ),
                      ),
                  ],
                ),
              ),
            if (route.fromPlanner)
              Padding(
                padding: const EdgeInsets.only(left: 6),
                child: TextButton(
                  key: const Key('finishRoute'),
                  onPressed: controller.finishPlannerRoute,
                  child: Text(t('route.finishRoute')),
                ),
              ),
          ],
        ),
        if (current != null)
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton.icon(
              key: const Key('openRiskRoutes'),
              onPressed: () =>
                  Navigator.of(context)
                      .push(MaterialPageRoute<void>(builder: (_) => const RiskRoutesScreen())),
              style: TextButton.styleFrom(padding: const EdgeInsets.only(right: AppSpace.sm)),
              icon: const Icon(Icons.shield_outlined, size: 18),
              label: Text(t('risk.open')),
            ),
          ),
        for (final (index, stop) in route.stops.indexed)
          Appear(
            key: ValueKey('appear-${stop.key}'),
            index: index,
            child: _StopTile(
              stop: stop,
              isCurrent: current != null && stop.key == current!.key,
              controller: controller,
            ),
          ),
        if (current == null)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: NoticeCard(
              tone: NoticeTone.success,
              icon: Icons.flag_outlined,
              message: t('route.stopsDone', {'done': done, 'total': route.stops.length}),
            ),
          ),
      ],
    );
  }
}

/// The reference point of a stop: its own, or the load's when it is the delivery.
String _referenceOf(CourierOrder? order, RouteStop stop) => stop.parts.reference.isNotEmpty
    ? stop.parts.reference
    : (stop.isDelivery ? order?.parts.reference ?? '' : '');

class _StopTile extends StatelessWidget {
  const _StopTile({required this.stop, required this.isCurrent, required this.controller});

  final RouteStop stop;
  final bool isCurrent;
  final CourierController controller;

  String _kindLabel(AppStrings t) => switch (stop.kind) {
    'pickup' => t('route.pickup'),
    'dropoff' => t('route.dropoff'),
    'singlePickup' => t('route.singlePickup'),
    'singleDropoff' => t('route.singleDropoff'),
    _ => t('route.single'),
  };

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    final palette = context.palette;
    final badgeColor = stop.completed
        ? palette.sheet
        : !stop.feasible
        ? palette.danger
        : stop.isPickup
        ? palette.route
        : stop.isDelivery
        ? palette.route
        : palette.select;
    final badgeFg = stop.completed
        ? palette.ink
        : stop.isPickup || stop.isDelivery
        ? palette.routeInk
        : Colors.white;
    final order = stop.order;
    return Container(
      key: Key('stop-${stop.key}'),
      decoration: BoxDecoration(
        color: isCurrent ? palette.wash : null,
        border: Border(
          left: BorderSide(color: isCurrent ? palette.route : Colors.transparent, width: 3),
          bottom: BorderSide(color: palette.line, width: AppText.hairline),
        ),
      ),
      padding: const EdgeInsets.symmetric(horizontal: AppSpace.sm, vertical: AppSpace.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          InkWell(
            borderRadius: BorderRadius.circular(AppText.radius),
            // The current stop has its own "Order" button below.
            onTap: order == null || (isCurrent && !stop.completed)
                ? null
                : () => showOrderSheet(context, order.id),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Container(
                  width: 30,
                  height: 30,
                  alignment: Alignment.center,
                  decoration: BoxDecoration(
                    color: badgeColor,
                    shape: stop.isPickup ? BoxShape.rectangle : BoxShape.circle,
                    borderRadius: stop.isPickup ? BorderRadius.circular(4) : null,
                    border: Border.all(
                      color: stop.completed ? palette.line : palette.sheet,
                      width: 2,
                    ),
                  ),
                  child: stop.completed
                      ? Icon(Icons.check, size: 16, color: badgeFg)
                      : Text(
                          '${stop.number}',
                          style: AppText.monoStyle(
                            context,
                            size: 11,
                            weight: FontWeight.w700,
                            color: badgeFg,
                          ),
                        ),
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        stop.label,
                        style: AppText.bodyStyle(
                          context,
                          size: 14,
                          weight: FontWeight.w600,
                          color: stop.completed ? palette.soft : palette.ink,
                        ).copyWith(decoration: stop.completed ? TextDecoration.lineThrough : null),
                      ),
                      const SizedBox(height: 2),
                      Wrap(
                        spacing: 8,
                        runSpacing: 2,
                        crossAxisAlignment: WrapCrossAlignment.center,
                        children: [
                          Eyebrow(_kindLabel(t)),
                          if (stop.eta != null)
                            Text(
                              '${t('route.eta')} ${formatClock(stop.eta!)}',
                              style: AppText.monoStyle(
                                context,
                                size: 10.5,
                                weight: FontWeight.w600,
                                color: palette.soft,
                              ),
                            ),
                          if (stop.dueBy != null)
                            Text(
                              '${t('route.due')} ${formatClock(stop.dueBy!)}',
                              style: AppText.monoStyle(
                                context,
                                size: 10.5,
                                weight: FontWeight.w600,
                                color: palette.soft,
                              ),
                            ),
                          if (!stop.feasible)
                            Text(
                              stop.reason.isEmpty ? t('planner.infeasible') : stop.reason,
                              style: AppText.bodyStyle(
                                context,
                                size: 11,
                                weight: FontWeight.w600,
                                color: palette.danger,
                              ),
                            ),
                        ],
                      ),
                      if (order != null && !stop.completed) ...[
                        const SizedBox(height: 2),
                        Text(
                          [
                            order.address,
                            order.parts.apart,
                          ].where((part) => part.isNotEmpty).join(', '),
                          style: AppText.bodyStyle(context, size: 12, color: palette.soft),
                        ),
                      ],
                      if (!stop.completed && _referenceOf(order, stop).isNotEmpty)
                        Text(
                          '${t('address.reference')}: ${_referenceOf(order, stop)}',
                          key: Key('reference-${stop.key}'),
                          style: AppText.bodyStyle(context, size: 12, weight: FontWeight.w600),
                        ),
                    ],
                  ),
                ),
                IconButton(
                  key: Key('navigate-${stop.key}'),
                  tooltip: t('route.navigate'),
                  onPressed: () => openExternalNavigation(context, controller, stop.point),
                  icon: Icon(Icons.navigation_outlined, size: 20, color: palette.select),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

/// The next step of the current stop, pinned where the thumb reaches it.
class _StopActions extends StatelessWidget {
  const _StopActions({
    required this.stop,
    required this.controller,
    required this.actionBusy,
    required this.awaitingReceipt,
    required this.onPerform,
  });

  final RouteStop stop;
  final CourierController controller;
  final bool actionBusy;
  final bool awaitingReceipt;
  final Future<void> Function(Future<ActionResult?> Function() action) onPerform;

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    final palette = context.palette;
    final order = stop.order;
    // While the manifest card, a route proposal or the arrival banner holds the
    // next step, it is the only primary action on screen.
    final held =
        awaitingReceipt ||
        controller.proposal != null ||
        (order != null && controller.geofenceNotice?.orderId == order.id);
    return DecoratedBox(
      decoration: BoxDecoration(
        color: palette.sheet,
        border: Border(
          top: BorderSide(color: palette.line, width: AppText.hairline),
        ),
      ),
      child: Padding(
        padding: const EdgeInsets.fromLTRB(AppSpace.md, AppSpace.sm, AppSpace.md, AppSpace.xs),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            if (!held)
              order != null
                  ? _OrderActionRow(
                      order: order,
                      controller: controller,
                      actionBusy: actionBusy,
                      onPerform: onPerform,
                    )
                  : FilledButton(
                      key: const Key('completeStop'),
                      onPressed: () => controller.completePlannerStop(stop),
                      child: Text(t('route.completeStop')),
                    ),
            if (order != null)
              ActionTiles(
                children: [
                  if (!order.done)
                    ActionTile(
                      key: const Key('scanLabel'),
                      icon: Icons.qr_code_scanner,
                      label: t('scan.button'),
                      onPressed: () => openLabelScan(context, order.id),
                    ),
                  ActionTile(
                    key: const Key('orderDetails'),
                    icon: Icons.receipt_long_outlined,
                    label: t('route.order'),
                    onPressed: () => showOrderSheet(context, order.id),
                  ),
                  ActionTile(
                    key: const Key('chatOrder'),
                    icon: Icons.chat_bubble_outline,
                    label: t('chat.title'),
                    onPressed: () => Navigator.of(context).push(
                      MaterialPageRoute<void>(
                        builder: (_) => ChatScreen(orderId: order.id, orderLabel: order.label),
                      ),
                    ),
                  ),
                ],
              ),
          ],
        ),
      ),
    );
  }
}

class _OrderActionRow extends StatelessWidget {
  const _OrderActionRow({
    required this.order,
    required this.controller,
    required this.actionBusy,
    required this.onPerform,
  });

  final CourierOrder order;
  final CourierController controller;
  final bool actionBusy;
  final Future<void> Function(Future<ActionResult?> Function() action) onPerform;

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    final status = controller.statusView(order).status;
    switch (status) {
      case 'assigned':
        return LoadingButton(
          key: const Key('nextAction'),
          label: t('route.enRoutePickup'),
          icon: Icons.local_shipping_outlined,
          busy: actionBusy,
          onPressed: () => onPerform(() => controller.startToPickup(order)),
        );
      case 'en_route_pickup':
        return LoadingButton(
          key: const Key('nextAction'),
          label: t('route.picked'),
          icon: Icons.inventory_2_outlined,
          busy: actionBusy,
          onPressed: () => onPerform(() => confirmPickupFlow(context, controller, order)),
        );
      case 'picked_up':
        return LoadingButton(
          key: const Key('nextAction'),
          label: t('route.enRouteDropoff'),
          icon: Icons.navigation_outlined,
          busy: actionBusy,
          onPressed: () => onPerform(() => controller.startDelivery(order)),
        );
      case 'en_route_dropoff':
        return LoadingButton(
          key: const Key('nextAction'),
          label: t('route.arrived'),
          icon: Icons.place_outlined,
          busy: actionBusy,
          onPressed: () => onPerform(() => controller.confirmArrival(order)),
        );
      case 'arrived':
        return LoadingButton(
          key: const Key('nextAction'),
          label: t('route.deliver'),
          icon: Icons.assignment_turned_in_outlined,
          busy: actionBusy,
          onPressed: () async {
            await Navigator.of(context)
                .push(MaterialPageRoute<void>(builder: (_) => PodScreen(orderId: order.id)));
          },
        );
      default:
        return const SizedBox.shrink();
    }
  }
}

/// Full-screen map with the active route and next-stop card.
class MapPage extends StatelessWidget {
  const MapPage({super.key});

  @override
  Widget build(BuildContext context) {
    final scope = AppScope.of(context);
    final controller = scope.controller;
    final t = AppStrings.of(context);
    final palette = context.palette;
    return Scaffold(
      body: ListenableBuilder(
        listenable: controller,
        builder: (context, _) {
          final route = controller.activeRoute;
          final current = controller.currentStop;
          return Stack(
            fit: StackFit.expand,
            children: [
              CourierMap(
                stops: markersForRoute(route, current?.key),
                zones: controller.riskLayer.zones,
                polyline: route?.geometry ?? const [],
                courierPosition: controller.position,
                geofenceCenters: current == null ? const [] : [current.point],
                geofenceRadiusM: controller.geofenceRadiusM,
                fitKey: fitKeyFor(route, controller.position != null),
                enableTiles: scope.enableMapTiles,
                attributionAlignment: Alignment.topRight,
              ),
              SafeArea(
                child: Padding(
                  padding: const EdgeInsets.all(12),
                  child: Row(
                    children: [
                      SheetPanel(
                        padding: const EdgeInsets.all(2),
                        child: IconButton(
                          key: const Key('closeMap'),
                          tooltip: t('common.close'),
                          onPressed: () => Navigator.pop(context),
                          icon: const Icon(Icons.arrow_back),
                        ),
                      ),
                    ],
                  ),
                ),
              ),
              Align(
                alignment: Alignment.bottomCenter,
                child: SafeArea(
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: SheetPanel(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        crossAxisAlignment: CrossAxisAlignment.stretch,
                        children: [
                          if (current != null) ...[
                            const Align(alignment: Alignment.centerRight, child: DetourButton()),
                            const SizedBox(height: 8),
                          ],
                          Eyebrow(t('route.nextStop')),
                          const SizedBox(height: 4),
                          if (current == null)
                            Text(
                              t('route.noRouteTitle'),
                              style: AppText.displayStyle(context, size: 18),
                            )
                          else ...[
                            Row(
                              children: [
                                Container(
                                  width: 28,
                                  height: 28,
                                  alignment: Alignment.center,
                                  decoration: BoxDecoration(
                                    color: current.isPickup ? palette.route : palette.select,
                                    shape: current.isPickup ? BoxShape.rectangle : BoxShape.circle,
                                    borderRadius: current.isPickup
                                        ? BorderRadius.circular(4)
                                        : null,
                                  ),
                                  child: Text(
                                    '${current.number}',
                                    style: AppText.monoStyle(
                                      context,
                                      size: 11,
                                      weight: FontWeight.w700,
                                      color: current.isPickup ? palette.routeInk : Colors.white,
                                    ),
                                  ),
                                ),
                                const SizedBox(width: 8),
                                Expanded(
                                  child: Text(
                                    current.label,
                                    style: AppText.displayStyle(context, size: 16),
                                    overflow: TextOverflow.ellipsis,
                                  ),
                                ),
                              ],
                            ),
                            const SizedBox(height: 8),
                            FilledButton.icon(
                              key: const Key('mapNavigate'),
                              onPressed: () =>
                                  openExternalNavigation(context, controller, current.point),
                              icon: const Icon(Icons.navigation_outlined, size: 18),
                              label: Text(t('route.navigate')),
                            ),
                          ],
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ],
          );
        },
      ),
    );
  }
}
