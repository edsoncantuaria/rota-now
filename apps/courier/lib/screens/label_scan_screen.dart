import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../app_scope.dart';
import '../core/i18n.dart';
import '../core/label_code.dart';
import '../core/theme.dart';
import '../models/models.dart';
import '../widgets/common.dart';
import 'pod_screen.dart';

Future<void> openLabelScan(BuildContext context, String orderId) =>
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => LabelScanScreen(orderId: orderId),
      ),
    );

/// Confirms that the parcel in hand is the load being collected or delivered. Works offline.
class LabelScanScreen extends StatefulWidget {
  const LabelScanScreen({super.key, required this.orderId});

  final String orderId;

  @override
  State<LabelScanScreen> createState() => _LabelScanScreenState();
}

class _LabelScanScreenState extends State<LabelScanScreen> {
  final _scanner = MobileScannerController(
    formats: const [BarcodeFormat.code128, BarcodeFormat.qrCode],
  );
  final _manual = TextEditingController();
  LabelCheck? _check;
  bool _busy = false;

  @override
  void dispose() {
    _manual.dispose();
    _scanner.dispose();
    super.dispose();
  }

  void _handle(String raw) {
    if (_check != null || raw.trim().isEmpty) return;
    final controller = AppScope.of(context).controller;
    final order = controller.home?.orderById(widget.orderId);
    if (order == null) return;
    final check = checkLabel(raw, order, controller.home?.orders ?? const []);
    FocusScope.of(context).unfocus();
    setState(() => _check = check);
  }

  Future<void> _confirmPickup(CourierOrder order) async {
    if (_busy) return;
    setState(() => _busy = true);
    final controller = AppScope.of(context).controller;
    final t = AppStrings.of(context);
    final result = await controller.confirmPickup(order);
    if (!mounted) return;
    if (!result.ok) {
      setState(() => _busy = false);
      showSnack(context, t.errorText(result.error));
      return;
    }
    if (result.queued) showSnack(context, t('offline.body'));
    Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    final controller = AppScope.of(context).controller;
    final t = AppStrings.of(context);
    final palette = context.palette;
    final raw = controller.home?.orderById(widget.orderId);
    final order = raw == null ? null : controller.statusView(raw);
    return Scaffold(
      appBar: AppBar(title: Text(t('scan.title'))),
      body: order == null
          ? Center(child: Text(t('error.not_found')))
          : SafeArea(
              child: SingleChildScrollView(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text(
                      t('scan.expected', {'label': order.label}),
                      style: AppText.displayStyle(context, size: 24),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      order.customer,
                      style: AppText.bodyStyle(context, color: palette.soft),
                    ),
                    const SizedBox(height: 12),
                    if (_check == null)
                      ..._reader(context, t, palette)
                    else
                      ..._verdict(order),
                  ],
                ),
              ),
            ),
    );
  }

  List<Widget> _reader(BuildContext context, AppStrings t, AppPalette palette) {
    final camera = AppScope.of(context).scannerEnabled;
    final unavailable = Container(
      color: palette.wash,
      alignment: Alignment.center,
      padding: const EdgeInsets.all(20),
      child: Text(
        t('scan.unavailable'),
        textAlign: TextAlign.center,
        style: AppText.bodyStyle(context, color: palette.soft),
      ),
    );
    return [
      ClipRRect(
        borderRadius: BorderRadius.circular(AppText.radiusPanel),
        child: SizedBox(
          height: 300,
          child: !camera
              ? unavailable
              : MobileScanner(
                  controller: _scanner,
                  onDetect: (capture) {
                    final value = capture.barcodes.firstOrNull?.rawValue;
                    if (value != null) _handle(value);
                  },
                  errorBuilder: (context, error) => unavailable,
                ),
        ),
      ),
      const SizedBox(height: 8),
      Row(
        children: [
          Expanded(
            child: Text(
              t('scan.hint'),
              style: AppText.bodyStyle(
                context,
                size: 12.5,
                color: palette.soft,
              ),
            ),
          ),
          if (camera)
            IconButton(
              tooltip: t('scan.torch'),
              onPressed: _scanner.toggleTorch,
              icon: const Icon(Icons.flashlight_on_outlined),
            ),
        ],
      ),
      const SizedBox(height: 12),
      TextField(
        key: const Key('scanManual'),
        controller: _manual,
        textCapitalization: TextCapitalization.characters,
        autocorrect: false,
        style: AppText.monoStyle(context, size: 16),
        decoration: InputDecoration(
          labelText: t('scan.manualLabel'),
          hintText: 'RN1-',
        ),
        onSubmitted: _handle,
      ),
      const SizedBox(height: 8),
      OutlinedButton(
        key: const Key('scanCheck'),
        onPressed: () => _handle(_manual.text),
        child: Text(t('scan.check')),
      ),
    ];
  }

  List<Widget> _verdict(CourierOrder order) {
    final t = AppStrings.of(context);
    final palette = context.palette;
    final check = _check!;
    final vars = {'label': order.label, 'other': check.other?.label ?? ''};
    final (String kind, IconData icon, Color color) = switch (check.verdict) {
      LabelVerdict.match => ('match', Icons.check_circle_outline, palette.route),
      LabelVerdict.otherLoad => ('other', Icons.cancel_outlined, palette.danger),
      LabelVerdict.unassigned => ('unassigned', Icons.cancel_outlined, palette.danger),
      LabelVerdict.notRotaNow => ('foreign', Icons.help_outline, palette.warn),
      LabelVerdict.noCode => ('noCode', Icons.sync_problem, palette.warn),
    };
    final matched = check.verdict == LabelVerdict.match;
    return [
      Container(
        key: Key('scanResult-${check.verdict.name}'),
        padding: const EdgeInsets.all(20),
        decoration: BoxDecoration(
          color: color.withValues(alpha: 0.10),
          border: Border.all(color: color, width: 2),
          borderRadius: BorderRadius.circular(AppText.radiusPanel),
        ),
        child: Column(
          children: [
            Icon(icon, size: 72, color: color),
            const SizedBox(height: 8),
            Text(
              t('scan.${kind}Title'),
              textAlign: TextAlign.center,
              style: AppText.displayStyle(context, size: 26),
            ),
            const SizedBox(height: 6),
            Text(t('scan.${kind}Body', vars), textAlign: TextAlign.center),
            const SizedBox(height: 10),
            Text(
              check.code,
              style: AppText.monoStyle(context, size: 14, color: palette.soft),
            ),
          ],
        ),
      ),
      const SizedBox(height: 16),
      if (matched && order.atPickup)
        LoadingButton(
          key: const Key('scanConfirmPickup'),
          label: t('route.picked'),
          icon: Icons.inventory_2_outlined,
          busy: _busy,
          onPressed: () => _confirmPickup(order),
        )
      else if (matched && order.status == 'arrived')
        FilledButton.icon(
          key: const Key('scanOpenPod'),
          onPressed: () => Navigator.of(context).pushReplacement(
            MaterialPageRoute<void>(
              builder: (_) => PodScreen(orderId: order.id),
            ),
          ),
          icon: const Icon(Icons.assignment_turned_in_outlined, size: 18),
          label: Text(t('route.deliver')),
        )
      else if (matched)
        FilledButton(
          onPressed: () => Navigator.pop(context),
          child: Text(t('common.done')),
        ),
      const SizedBox(height: 8),
      OutlinedButton.icon(
        key: const Key('scanAgain'),
        onPressed: () => setState(() {
          _check = null;
          _manual.clear();
        }),
        icon: const Icon(Icons.qr_code_scanner, size: 18),
        label: Text(t('scan.again')),
      ),
    ];
  }
}
