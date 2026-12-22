import 'dart:async';

import 'package:flutter/material.dart';

import '../controller.dart';
import '../i18n.dart';
import '../theme.dart';
import '../widgets/city_map.dart';
import '../widgets/common.dart';
import 'arrival_sheet.dart';
import 'consent_sheet.dart';
import 'order_sheets.dart';

/// Map plus a single delivery sheet: no tabs, thumb first.
class HomePage extends StatefulWidget {
  const HomePage(
    this.app, {
    super.key,
    this.pollEvery = const Duration(seconds: 8),
  });

  final CourierController app;
  final Duration pollEvery;

  @override
  State<HomePage> createState() => _HomePageState();
}

class _HomePageState extends State<HomePage> {
  Timer? _poll;

  CourierController get app => widget.app;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final t = Texts.of(context);
    app.notificationTitle = t('app.notificationTitle');
    app.notificationText = t('app.notificationText');
    if (_poll != null) return;
    app.load();
    _poll = Timer.periodic(widget.pollEvery, (_) {
      // Never repaint under the courier's fingers while the code is being typed.
      if (app.stage != Stage.arrival && app.stage != Stage.done) app.refresh();
    });
  }

  @override
  void dispose() {
    _poll?.cancel();
    super.dispose();
  }

  Widget _sheet() => switch (app.stage) {
    Stage.loading => const Center(child: CircularProgressIndicator()),
    Stage.consent => ConsentSheet(app),
    Stage.idle => IdleSheet(app),
    Stage.pickup => PickupSheet(app, app.order!),
    Stage.route => RouteSheet(app, app.order!),
    Stage.arrival => ArrivalSheet(app, app.order!),
    Stage.done => DoneSheet(app, app.receipt!),
  };

  @override
  Widget build(BuildContext context) {
    final height = MediaQuery.sizeOf(context).height;
    return Scaffold(
      body: ListenableBuilder(
        listenable: app,
        builder: (context, _) => Stack(
          children: [
            Positioned.fill(
              child: CityMap(
                city: app.city,
                order: app.stage == Stage.done ? null : app.order,
                position: app.position?.point,
                bottomInset: height * 0.5,
              ),
            ),
            SafeArea(child: TopBar(app)),
            Align(
              alignment: Alignment.bottomCenter,
              child: Container(
                width: double.infinity,
                constraints: BoxConstraints(maxHeight: height * 0.72),
                child: Material(
                  color: Tone.plate,
                  shape: const RoundedRectangleBorder(
                    side: BorderSide(color: Tone.curb),
                    borderRadius: BorderRadius.vertical(
                      top: Radius.circular(16),
                    ),
                  ),
                  clipBehavior: Clip.antiAlias,
                  child: SafeArea(
                    top: false,
                    child: SingleChildScrollView(
                      padding: const EdgeInsets.fromLTRB(20, 8, 20, 16),
                      child: Column(
                        children: [
                          Container(
                            width: 44,
                            height: 5,
                            margin: const EdgeInsets.only(bottom: 12),
                            color: Tone.curb,
                          ),
                          if (app.offline)
                            Notice(
                              '${Texts.of(context)('app.offlineTitle')} ${Texts.of(context)('app.offlineBody')}',
                              warning: true,
                              icon: Icons.wifi_off,
                            ),
                          _sheet(),
                        ],
                      ),
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Brand, the sharing switch (pausing asks first) and the menu.
class TopBar extends StatelessWidget {
  const TopBar(this.app, {super.key});

  final CourierController app;

  Future<void> _toggle(BuildContext context, bool on) async {
    if (on) return app.setSharing(true);
    final t = Texts.of(context);
    final pause = await confirm(
      context,
      title: t('app.pauseTitle'),
      text: t('app.pauseText'),
      keep: t('app.pauseKeep'),
      action: t('app.pauseConfirm'),
    );
    if (pause) await app.setSharing(false);
  }

  Future<void> _leave(BuildContext context) async {
    final t = Texts.of(context);
    final leave = await confirm(
      context,
      title: t('app.leaveTitle'),
      text: t('app.leaveText'),
      keep: t('common.back'),
      action: t('app.leaveConfirm'),
    );
    if (leave) await app.leave();
  }

  @override
  Widget build(BuildContext context) {
    final t = Texts.of(context);
    final sharing = app.home?.sharing ?? false;
    final onRoute = app.order?.pickedUp ?? false;
    return Padding(
      padding: const EdgeInsets.all(12),
      child: Row(
        children: [
          const Card(
            color: Tone.plate,
            child: Padding(
              padding: EdgeInsets.all(12),
              child: Text(
                'Rodek',
                style: TextStyle(fontWeight: FontWeight.w800),
              ),
            ),
          ),
          const SizedBox(width: 4),
          Expanded(
            child: Align(
              alignment: Alignment.centerRight,
              child: app.stage == Stage.consent || app.stage == Stage.loading
                  ? const SizedBox()
                  : Card(
                      color: Tone.plate,
                      child: MergeSemantics(
                        child: Row(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const SizedBox(width: 12),
                            Flexible(
                              child: Text(
                                t(
                                  !onRoute
                                      ? 'app.share.off'
                                      : sharing
                                      ? 'app.share.on'
                                      : 'app.share.paused',
                                ),
                              ),
                            ),
                            Switch(
                              key: const Key('sharing'),
                              value: onRoute && sharing,
                              activeTrackColor: Tone.delivered,
                              onChanged: onRoute
                                  ? (on) => _toggle(context, on)
                                  : null,
                            ),
                          ],
                        ),
                      ),
                    ),
            ),
          ),
          if (app.stage != Stage.consent && app.stage != Stage.loading)
            Card(
              color: Tone.plate,
              child: PopupMenuButton<String>(
                tooltip: t('app.menu'),
                onSelected: (_) => _leave(context),
                itemBuilder: (_) => [
                  PopupMenuItem(value: 'leave', child: Text(t('app.leave'))),
                ],
              ),
            ),
        ],
      ),
    );
  }
}
