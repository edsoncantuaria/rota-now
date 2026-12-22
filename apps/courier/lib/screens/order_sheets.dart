import 'dart:math';

import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../controller.dart';
import '../geo.dart';
import '../i18n.dart';
import '../models.dart';
import '../widgets/common.dart';

/// Hands navigation over to the maps app of the phone.
Future<void> navigate(GeoPoint target) => launchUrl(
  Uri.parse(
    'https://www.google.com/maps/dir/?api=1&destination=${target.lat},${target.lng}',
  ),
  mode: LaunchMode.externalApplication,
);

class IdleSheet extends StatelessWidget {
  const IdleSheet(this.app, {super.key});

  final CourierController app;

  @override
  Widget build(BuildContext context) {
    final t = Texts.of(context);
    final home = app.home;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SheetHeader(t('app.shiftActive')),
        SheetTitle(t('app.noOrderTitle')),
        Text(t('app.noOrderBody')),
        const SizedBox(height: 12),
        Figures([
          (t('app.deliveriesToday'), '${home?.deliveries ?? 0}'),
          (
            t('app.avgTime'),
            home?.avgMinutes == null ? '—' : '${home!.avgMinutes} min',
          ),
          (
            t('app.distanceToday'),
            '${((home?.distanceM ?? 0) / 1000).toStringAsFixed(1)} km',
          ),
        ]),
        const SizedBox(height: 8),
        OutlinedButton(
          onPressed: app.refresh,
          child: Text(t('app.checkOrders')),
        ),
      ],
    );
  }
}

class Figures extends StatelessWidget {
  const Figures(this.items, {super.key});

  final List<(String, String)> items;

  @override
  Widget build(BuildContext context) => Row(
    children: [
      for (final (label, value) in items)
        Expanded(
          child: MergeSemantics(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(label, style: const TextStyle(fontSize: 13)),
                Text(
                  value,
                  style: const TextStyle(
                    fontSize: 20,
                    fontWeight: FontWeight.w800,
                  ),
                ),
              ],
            ),
          ),
        ),
    ],
  );
}

class PickupSheet extends StatelessWidget {
  const PickupSheet(this.app, this.order, {super.key});

  final CourierController app;
  final Order order;

  @override
  Widget build(BuildContext context) {
    final t = Texts.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SheetHeader(
          '${t('app.order')} ${order.label} – ${t('app.stop', {'n': 1})}',
          status: t('app.statusPickup'),
        ),
        SheetTitle(t('app.pickupAt', {'store': order.storeName})),
        Text(
          '${order.customer} – ${order.address}',
          style: const TextStyle(fontWeight: FontWeight.w700),
        ),
        Notice(t('app.pickupNote'), icon: Icons.place_outlined),
        ActionRow(
          secondary: OutlinedButton(
            onPressed: () => navigate(order.store),
            child: Text(t('app.navigate')),
          ),
          primary: FilledButton(
            key: const Key('picked'),
            onPressed: app.pickUp,
            child: Text(t('app.picked')),
          ),
        ),
      ],
    );
  }
}

class RouteSheet extends StatelessWidget {
  const RouteSheet(this.app, this.order, {super.key});

  final CourierController app;
  final Order order;

  /// City average of a motorbike, used only for the estimate on screen.
  static const _metersPerMinute = 400;

  @override
  Widget build(BuildContext context) {
    final t = Texts.of(context);
    final meters = remainingM(
      order.route,
      app.position?.point ?? order.route.first,
    );
    final minutes = max(1, (meters / _metersPerMinute).ceil());
    final eta = TimeOfDay.fromDateTime(
      DateTime.now().add(Duration(minutes: minutes)),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SheetHeader(
          '${t('app.order')} ${order.label} – ${t('app.stop', {'n': 2})}',
          status: t('app.statusRoute'),
        ),
        SheetTitle(t('app.deliverTo', {'name': order.customer})),
        Text(
          order.address,
          style: const TextStyle(fontWeight: FontWeight.w700),
        ),
        const SizedBox(height: 12),
        Figures([
          (t('app.arrivesIn'), '$minutes min'),
          (t('app.distance'), '${(meters / 1000).toStringAsFixed(1)} km'),
          (t('app.expected'), eta.format(context)),
        ]),
        if (order.note.isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Text('${t('app.orderNote')}: ${order.note}'),
          ),
        if (app.locationDenied) Notice(t('app.locationDenied'), warning: true),
        if (!(app.home?.sharing ?? true))
          Notice(t('app.pausedNote'), icon: Icons.lock_outline),
        if (app.queued > 0 && app.offline)
          Notice(
            '${t('app.queuedPoints', {'n': app.queued})} ${t('app.queuedBody')}',
            warning: true,
          ),
        ActionRow(
          secondary: OutlinedButton(
            onPressed: () => navigate(order.dest),
            child: Text(t('app.navigate')),
          ),
          primary: FilledButton(
            key: const Key('arrived'),
            onPressed: app.arrive,
            child: Text(t('app.arrived')),
          ),
        ),
      ],
    );
  }
}
