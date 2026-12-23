import 'package:flutter/material.dart';
import 'package:mobile_scanner/mobile_scanner.dart';

import '../app_scope.dart';
import '../core/geo.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../state/courier_controller.dart';
import '../widgets/common.dart';
import '../widgets/truck_loader.dart';

class PairingScreen extends StatefulWidget {
  const PairingScreen({super.key, this.adding = false});

  /// Adding one more company on top of the ones already credentialed.
  final bool adding;

  @override
  State<PairingScreen> createState() => _PairingScreenState();
}

class _PairingScreenState extends State<PairingScreen> {
  final _code = TextEditingController();
  final _scanner = MobileScannerController(
    detectionSpeed: DetectionSpeed.noDuplicates,
    formats: const [BarcodeFormat.qrCode],
  );
  bool _consent = false;
  bool _scanPaused = false;
  bool _cameraFailed = false;
  String? _localError;

  @override
  void dispose() {
    _code.dispose();
    _scanner.dispose();
    super.dispose();
  }

  Future<void> _applyScanned(String raw, CourierController controller) async {
    final scan = parsePairPayload(raw);
    if (scan == null) return;
    if (scan.server != null) {
      await controller.setServerUrl(scan.server!);
    }
    if (!mounted) return;
    _code.text = scan.code;
    setState(() => _localError = null);
    await _validate();
  }

  Future<void> _validate() async {
    final controller = AppScope.of(context).controller;
    final code = _code.text.trim().toUpperCase();
    if (code.length != 8) {
      setState(() => _localError = 'pair.needCode');
      return;
    }
    setState(() => _localError = null);
    final info = await controller.validatePairCode(code);
    if (info != null) {
      try {
        await _scanner.stop();
      } on Exception {
        // The camera may not be running (fallback or already stopped).
      }
      if (mounted) setState(() => _scanPaused = true);
    }
  }

  Future<void> _resumeScan() async {
    setState(() {
      _scanPaused = false;
      _cameraFailed = false;
    });
    try {
      await _scanner.start();
    } on Exception {
      if (mounted) setState(() => _cameraFailed = true);
    }
  }

  Future<void> _enroll() async {
    final controller = AppScope.of(context).controller;
    if (_code.text.trim().length != 8) {
      setState(() => _localError = 'pair.needCode');
      return;
    }
    if (!_consent) {
      setState(() => _localError = 'pair.consentRequired');
      return;
    }
    setState(() => _localError = null);
    final paired = await controller.pairDevice(_code.text.trim(), consent: true);
    if (paired && widget.adding && mounted) Navigator.of(context).pop();
  }

  Future<void> _editServer() async {
    final controller = AppScope.of(context).controller;
    final t = AppStrings.of(context);
    final password = TextEditingController(text: controller.serverUrl);
    final error = ValueNotifier<String?>(null);
    final value = await showDialog<String>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: Text(t('pair.serverLabel')),
        content: ValueListenableBuilder<String?>(
          valueListenable: error,
          builder: (context, message, _) => TextField(
            controller: password,
            autofocus: true,
            keyboardType: TextInputType.url,
            decoration: InputDecoration(
              labelText: t('pair.serverLabel'),
              hintText: t('pair.serverHint'),
              errorText: message,
            ),
            onSubmitted: (raw) {
              if (normalizeServerUrl(raw) == null) {
                error.value = t('pair.serverInvalid');
              } else {
                Navigator.pop(dialogContext, raw);
              }
            },
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(dialogContext),
            child: Text(t('common.cancel')),
          ),
          FilledButton(
            onPressed: () {
              if (normalizeServerUrl(password.text) == null) {
                error.value = t('pair.serverInvalid');
              } else {
                Navigator.pop(dialogContext, password.text);
              }
            },
            child: Text(t('common.save')),
          ),
        ],
      ),
    );
    password.dispose();
    error.dispose();
    if (value != null) await controller.setServerUrl(value);
  }

  @override
  Widget build(BuildContext context) {
    final scope = AppScope.of(context);
    final controller = scope.controller;
    final t = AppStrings.of(context);
    final palette = context.palette;
    return Scaffold(
      body: SafeArea(
        child: ListenableBuilder(
          listenable: controller,
          builder: (context, _) {
            final ready = _code.text.trim().length == 8 && _consent && !controller.pairingEnrolling;
            final errorKey = _localError ?? controller.pairingError;
            final info = controller.pairingInfo;
            return Column(
              children: [
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 8, 8, 0),
                  child: Row(
                    children: [
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Eyebrow(t('pair.eyebrow')),
                            Text(t('appName'), style: AppText.displayStyle(context, size: 22)),
                          ],
                        ),
                      ),
                      const SettingsButtons(compact: true),
                      if (widget.adding) const CloseButton(key: Key('closePairing')),
                    ],
                  ),
                ),
                Expanded(
                  child: SingleChildScrollView(
                    padding: const EdgeInsets.fromLTRB(16, 12, 16, 24),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Container(
                          height: 148,
                          decoration: BoxDecoration(
                            color: palette.sheet,
                            borderRadius: BorderRadius.circular(AppText.radius),
                            border: Border.all(color: palette.line, width: AppText.hairline),
                          ),
                          clipBehavior: Clip.antiAlias,
                          child: _scannerPanel(context, t, palette),
                        ),
                        const SizedBox(height: 10),
                        Row(
                          children: [
                            Expanded(
                              child: OutlinedButton.icon(
                                key: const Key('scanAgain'),
                                onPressed: _resumeScan,
                                icon: const Icon(Icons.qr_code_scanner, size: 18),
                                label: Text(t('pair.scanHint')),
                                style: OutlinedButton.styleFrom(alignment: Alignment.centerLeft),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 18),
                        if (!widget.adding && controller.accessEnded != null) ...[
                          AccessEndedNotice(controller: controller),
                          const SizedBox(height: 10),
                        ],
                        Text(
                          t(widget.adding ? 'company.add' : 'pair.title'),
                          style: AppText.displayStyle(context, size: 26),
                        ),
                        const SizedBox(height: 4),
                        Text(
                          t('pair.lead'),
                          style: AppText.bodyStyle(context, color: palette.soft),
                        ),
                        const SizedBox(height: 16),
                        Row(
                          children: [
                            Expanded(
                              child: TextField(
                                key: const Key('pairCode'),
                                controller: _code,
                                maxLength: 8,
                                textCapitalization: TextCapitalization.characters,
                                autocorrect: false,
                                style: AppText.monoStyle(
                                  context,
                                  size: 18,
                                  weight: FontWeight.w700,
                                ),
                                decoration: InputDecoration(
                                  labelText: t('pair.codeLabel'),
                                  hintText: t('pair.codeHint'),
                                  counterText: '',
                                ),
                                onChanged: (value) {
                                  setState(() => _localError = null);
                                  controller.resetPairingValidation();
                                },
                              ),
                            ),
                            const SizedBox(width: 8),
                            OutlinedButton(
                              key: const Key('validateCode'),
                              onPressed: controller.pairingBusy ? null : _validate,
                              child: controller.pairingBusy
                                  ? const TruckLoader.inline()
                                  : Text(t('pair.validate')),
                            ),
                          ],
                        ),
                        if (info != null) ...[
                          const SizedBox(height: 10),
                          NoticeCard(
                            key: const Key('pairInfo'),
                            tone: NoticeTone.success,
                            icon: Icons.verified_user_outlined,
                            title: t('pair.validFor', {
                              'business': info.business,
                              'name': info.courierName,
                            }),
                            message: t('pair.expiresAt', {'time': formatDateTime(info.expiresAt)}),
                          ),
                        ],
                        const SizedBox(height: 10),
                        // Only self-hosted companies ever need another address.
                        ExpansionTile(
                          key: const Key('pairAdvanced'),
                          tilePadding: EdgeInsets.zero,
                          childrenPadding: EdgeInsets.zero,
                          shape: const Border(),
                          title: Text(
                            t('printer.advanced'),
                            style: AppText.bodyStyle(context, size: 13, weight: FontWeight.w600),
                          ),
                          children: [
                            InkWell(
                              onTap: _editServer,
                              borderRadius: BorderRadius.circular(AppText.radius),
                              child: Padding(
                                padding: const EdgeInsets.symmetric(vertical: 6),
                                child: Row(
                                  children: [
                                    Icon(Icons.dns_outlined, size: 16, color: palette.soft),
                                    const SizedBox(width: 6),
                                    Expanded(
                                      child: Text(
                                        t('pair.server', {'host': controller.serverUrl}),
                                        style: AppText.monoStyle(
                                          context,
                                          size: 11,
                                          weight: FontWeight.w400,
                                          color: palette.soft,
                                        ),
                                        overflow: TextOverflow.ellipsis,
                                      ),
                                    ),
                                    Text(
                                      t('pair.changeServer'),
                                      style: AppText.bodyStyle(
                                        context,
                                        size: 12,
                                        weight: FontWeight.w600,
                                        color: palette.select,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                          ],
                        ),
                        const SizedBox(height: 12),
                        SheetPanel(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                t('pair.consentTitle'),
                                style: AppText.displayStyle(context, size: 16),
                              ),
                              const SizedBox(height: 8),
                              for (final entry in [
                                (Icons.route_outlined, 'pair.consent1Title', 'pair.consent1Body'),
                                (
                                  Icons.visibility_outlined,
                                  'pair.consent2Title',
                                  'pair.consent2Body',
                                ),
                                (
                                  Icons.pause_circle_outline,
                                  'pair.consent3Title',
                                  'pair.consent3Body',
                                ),
                              ]) ...[
                                Row(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Icon(entry.$1, size: 18, color: palette.route),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Text.rich(
                                        TextSpan(
                                          style: AppText.bodyStyle(context, size: 13),
                                          children: [
                                            TextSpan(
                                              text: '${t(entry.$2)}. ',
                                              style: TextStyle(
                                                fontWeight: FontWeight.w600,
                                                color: palette.ink,
                                              ),
                                            ),
                                            TextSpan(
                                              text: t(entry.$3),
                                              style: TextStyle(color: palette.soft),
                                            ),
                                          ],
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                                const SizedBox(height: 8),
                              ],
                              CheckboxListTile(
                                key: const Key('consentCheckbox'),
                                contentPadding: EdgeInsets.zero,
                                controlAffinity: ListTileControlAffinity.leading,
                                value: _consent,
                                onChanged: (value) => setState(() {
                                  _consent = value ?? false;
                                  if (_consent && _localError == 'pair.consentRequired') {
                                    _localError = null;
                                  }
                                }),
                                title: Text(
                                  t('pair.consentCheck'),
                                  style: AppText.bodyStyle(
                                    context,
                                    size: 13,
                                    weight: FontWeight.w500,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
                Padding(
                  padding: const EdgeInsets.fromLTRB(16, 8, 16, 12),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      if (errorKey != null) ...[
                        const SizedBox(height: 10),
                        NoticeCard(
                          key: const Key('pairError'),
                          tone: NoticeTone.danger,
                          message: switch (errorKey) {
                            'consent_required' => t('pair.consentRequired'),
                            'invalid_server' => t('pair.serverInvalid'),
                            'pair.needCode' => t('pair.needCode'),
                            'pair.consentRequired' => t('pair.consentRequired'),
                            _ => t.errorText(errorKey),
                          },
                        ),
                      ],
                      ConstrainedBox(
                        constraints: const BoxConstraints(minHeight: 52),
                        child: FilledButton(
                          key: const Key('pairButton'),
                          onPressed: ready ? _enroll : null,
                          child: Row(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              if (controller.pairingEnrolling) ...[
                                const TruckLoader.inline(),
                                const SizedBox(width: 8),
                              ],
                              Flexible(
                                child: Text(
                                  controller.pairingEnrolling
                                      ? t('pair.enrolling')
                                      : t('pair.enroll'),
                                  textAlign: TextAlign.center,
                                ),
                              ),
                            ],
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            );
          },
        ),
      ),
    );
  }

  Widget _scannerPanel(BuildContext context, AppStrings t, AppPalette palette) {
    final scope = AppScope.of(context);
    if (!scope.scannerEnabled) {
      return _fallbackPanel(context, t, palette, t('pair.scanUnavailable'));
    }
    if (_cameraFailed) {
      return _fallbackPanel(context, t, palette, t('pair.scanUnavailable'));
    }
    if (_scanPaused) {
      return _fallbackPanel(context, t, palette, t('pair.scanPaused'));
    }
    return Stack(
      fit: StackFit.expand,
      children: [
        MobileScanner(
          controller: _scanner,
          onDetect: (capture) {
            for (final barcode in capture.barcodes) {
              final raw = barcode.rawValue;
              if (raw != null) {
                _applyScanned(raw, scope.controller);
                break;
              }
            }
          },
          errorBuilder: (context, error) {
            WidgetsBinding.instance.addPostFrameCallback((_) {
              if (mounted && !_cameraFailed) setState(() => _cameraFailed = true);
            });
            return _fallbackPanel(context, t, palette, t('pair.scanUnavailable'));
          },
        ),
        Positioned(
          left: 0,
          right: 0,
          bottom: 0,
          child: Container(
            color: palette.sheet.withValues(alpha: 0.88),
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
            child: Text(
              t('pair.scanHint'),
              style: AppText.bodyStyle(context, size: 11, color: palette.soft),
              textAlign: TextAlign.center,
            ),
          ),
        ),
      ],
    );
  }

  Widget _fallbackPanel(BuildContext context, AppStrings t, AppPalette palette, String text) {
    return Container(
      color: palette.wash,
      padding: const EdgeInsets.all(16),
      alignment: Alignment.center,
      // With very large text the explanation scrolls inside the frame.
      child: SingleChildScrollView(
        child: Column(
          children: [
            Icon(Icons.qr_code_scanner, size: 30, color: palette.soft),
            const SizedBox(height: 8),
            Text(
              text,
              style: AppText.bodyStyle(context, size: 13, color: palette.soft),
              textAlign: TextAlign.center,
            ),
          ],
        ),
      ),
    );
  }
}
