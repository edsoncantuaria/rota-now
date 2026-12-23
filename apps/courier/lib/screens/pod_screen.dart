import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../app_scope.dart';
import '../core/geo.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../data/photo_source.dart';
import '../models/models.dart';
import '../widgets/common.dart';
import '../widgets/signature_pad.dart';
import '../widgets/truck_loader.dart';

class PodScreen extends StatefulWidget {
  const PodScreen({super.key, required this.orderId});

  final String orderId;

  @override
  State<PodScreen> createState() => _PodScreenState();
}

/// Check, photo, recipient and review.
const _steps = ['pod.stepCheck', 'pod.stepPhoto', 'pod.stepReceiver', 'pod.stepReview'];

class _PodScreenState extends State<PodScreen> with SingleTickerProviderStateMixin {
  late final AnimationController _enter = AnimationController(
    vsync: this,
    duration: AppMotion.enter,
    value: 1,
  );
  int _step = 0;
  bool _forward = true;
  final _pinController = TextEditingController();
  final _receiverController = TextEditingController();
  final _signature = SignatureController();
  late final int _timestamp;
  String _pin = '';
  String? _photoDataUrl;
  Uint8List? _photoBytes;
  bool _photoBusy = false;
  bool _busy = false;
  bool _done = false;
  bool _locked = false;
  String? _errorKey;
  String? _pinError;
  String? _label;
  bool _recoveryRequested = false;

  @override
  void initState() {
    super.initState();
    _timestamp = DateTime.now().millisecondsSinceEpoch;
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_recoveryRequested) return;
    _recoveryRequested = true;
    WidgetsBinding.instance.addPostFrameCallback((_) => _recoverLostPhoto());
  }

  @override
  void dispose() {
    _pinController.dispose();
    _receiverController.dispose();
    _signature.dispose();
    _enter.dispose();
    super.dispose();
  }

  Future<void> _recoverLostPhoto() async {
    if (!mounted) return;
    final controller = AppScope.of(context).controller;
    final picked = await controller.photoSource.retrieveLostPhoto();
    if (!mounted || picked == null) return;
    _applyPickedPhoto(picked);
  }

  Future<void> _applyPickedPhoto(PickedPhoto picked) async {
    final t = AppStrings.of(context);
    final controller = AppScope.of(context).controller;
    setState(() => _photoBusy = true);
    try {
      final dataUrl = await controller.photoProcessor(picked.bytes);
      if (!mounted) return;
      if (!dataUrl.startsWith('data:image/jpeg;base64,')) {
        throw const FormatException('not_jpeg');
      }
      final encoded = dataUrl.split(',').last;
      setState(() {
        _photoDataUrl = dataUrl;
        _photoBytes = base64Decode(encoded);
        _photoBusy = false;
        _errorKey = null;
      });
    } on PhotoTooLarge {
      if (!mounted) return;
      setState(() {
        _photoBusy = false;
        _errorKey = t('pod.photoTooLarge');
      });
    } on FormatException {
      if (!mounted) return;
      setState(() {
        _photoBusy = false;
        _errorKey = t('pod.photoError');
      });
    }
  }

  Future<void> _capturePhoto({required bool gallery}) async {
    if (_photoBusy) return;
    setState(() {
      _photoBusy = true;
      _errorKey = null;
    });
    final controller = AppScope.of(context).controller;
    final picked = gallery
        ? await controller.photoSource.pickFromGallery()
        : await controller.photoSource.takePhoto();
    if (!mounted) return;
    if (picked == null) {
      setState(() => _photoBusy = false);
      return;
    }
    await _applyPickedPhoto(picked);
  }

  GeoPoint? get _gps {
    final controller = AppScope.of(context).controller;
    return controller.position ?? controller.home?.courier.position;
  }

  /// What still stops the driver from leaving [step], as a message.
  String? _missing(int step) {
    final t = AppStrings.of(context);
    return switch (step) {
      0 when _pin.trim().length != 4 => t('pod.pinMissing'),
      0 when _gps == null => t('pod.gpsWaiting'),
      1 when _photoDataUrl == null || _photoBytes == null => t('pod.photoMissing'),
      2 when _receiverController.text.trim().length < 2 => t('pod.receiverMissing'),
      2 when _signature.isEmpty => t('pod.signatureMissing'),
      _ => null,
    };
  }

  void _go(int step) {
    FocusManager.instance.primaryFocus?.unfocus();
    setState(() {
      _forward = step > _step;
      _step = step;
      _errorKey = null;
    });
    if (AppMotion.reduced(context)) return;
    _enter.forward(from: 0);
  }

  void _next() {
    final missing = _missing(_step);
    if (missing != null) {
      setState(() => _errorKey = missing);
    } else {
      _go(_step + 1);
    }
  }

  Future<void> _submit(CourierOrder order) async {
    if (_busy) return;
    final t = AppStrings.of(context);
    final controller = AppScope.of(context).controller;
    // Something may have been undone on the way back and forth.
    for (var step = 0; step < _steps.length - 1; step += 1) {
      final missing = _missing(step);
      if (missing == null) continue;
      _go(step);
      setState(() => _errorKey = missing);
      return;
    }
    final gps = _gps!;
    final pin = _pin.trim();
    final receiver = _receiverController.text.trim();
    setState(() {
      _busy = true;
      _errorKey = null;
      _pinError = null;
    });
    try {
      final png = await _signature.exportPng();
      final signatureUrl = 'data:image/png;base64,${base64Encode(png)}';
      final result = await controller.submitPod(
        order,
        pin: pin,
        receivedBy: receiver,
        photo: _photoDataUrl!,
        signature: signatureUrl,
        lat: gps.lat,
        lng: gps.lng,
        capturedAt: _timestamp,
      );
      if (!mounted) return;
      if (result.ok) {
        setState(() {
          _busy = false;
          _done = true;
          _label = order.label;
        });
        if (result.queued) {
          showSnack(context, t('pod.queued'));
        }
      } else {
        await controller.dismissFailedAction(result.actionId);
        if (!mounted) return;
        setState(() {
          _busy = false;
          if (result.error == 'wrong_pin') {
            _pinError = t('pod.wrongPin', {'n': result.attemptsLeft ?? 0});
            _pinController.clear();
            _pin = '';
          } else if (result.error == 'locked') {
            _locked = true;
            _pinError = t('pod.locked');
          } else {
            _errorKey = t.errorText(result.error);
          }
        });
        // The code is typed on the first step.
        if (result.error == 'wrong_pin' || result.error == 'locked') _go(0);
      }
    } on StateError {
      if (mounted) {
        setState(() {
          _busy = false;
          _errorKey = t('pod.signatureMissing');
        });
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final controller = AppScope.of(context).controller;
    final t = AppStrings.of(context);
    final palette = context.palette;
    return Scaffold(
      appBar: AppBar(
        title: Text(t('pod.title')),
        leading: IconButton(
          icon: const Icon(Icons.close),
          tooltip: t('common.close'),
          onPressed: () => Navigator.pop(context),
        ),
      ),
      body: ListenableBuilder(
        listenable: controller,
        builder: (context, _) {
          if (_done) {
            return SafeArea(
              child: Center(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(Icons.check_circle_outline, size: 48, color: palette.route),
                      const SizedBox(height: 12),
                      Text(t('pod.doneTitle'), style: AppText.displayStyle(context, size: 24)),
                      const SizedBox(height: 6),
                      Text(
                        t('pod.doneBody', {'label': _label ?? ''}),
                        style: AppText.bodyStyle(context, color: palette.soft),
                        textAlign: TextAlign.center,
                      ),
                      const SizedBox(height: 18),
                      FilledButton(
                        key: const Key('podBack'),
                        onPressed: () => Navigator.pop(context),
                        child: Text(t('pod.backToRoute')),
                      ),
                    ],
                  ),
                ),
              ),
            );
          }
          final raw = controller.home?.orderById(widget.orderId);
          if (raw == null) {
            return Center(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Text(t('route.noRouteTitle'), style: AppText.displayStyle(context, size: 18)),
                    const SizedBox(height: 12),
                    OutlinedButton(
                      onPressed: () => Navigator.pop(context),
                      child: Text(t('common.back')),
                    ),
                  ],
                ),
              ),
            );
          }
          final order = controller.statusView(raw);
          _label = order.label;
          return _wizard(context, order);
        },
      ),
    );
  }

  Widget _wizard(BuildContext context, CourierOrder order) {
    final t = AppStrings.of(context);
    final palette = context.palette;
    final controller = AppScope.of(context).controller;
    return PopScope(
      canPop: _step == 0,
      onPopInvokedWithResult: (didPop, _) {
        if (!didPop) _go(_step - 1);
      },
      child: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            _StepHeader(step: _step, label: t(_steps[_step]), order: order),
            Expanded(
              child: FadeTransition(
                opacity: _enter,
                child: SlideTransition(
                  position: Tween(
                    begin: Offset(_forward ? 0.08 : -0.08, 0),
                    end: Offset.zero,
                  ).animate(CurvedAnimation(parent: _enter, curve: Curves.easeOutCubic)),
                  // Every step stays alive: going back keeps what was typed and drawn.
                  child: IndexedStack(
                    index: _step,
                    sizing: StackFit.expand,
                    children: [
                      _page(_checkStep(context, order)),
                      _page(_photoStep(context)),
                      _page(_receiverStep(context)),
                      _page(_reviewStep(context, order)),
                    ],
                  ),
                ),
              ),
            ),
            DecoratedBox(
              decoration: BoxDecoration(
                color: palette.sheet,
                border: Border(top: BorderSide(color: palette.line)),
              ),
              child: Padding(
                padding: const EdgeInsets.all(AppSpace.md),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    if (_errorKey != null)
                      Padding(
                        padding: const EdgeInsets.only(bottom: AppSpace.sm),
                        child: NoticeCard(
                          key: const Key('podError'),
                          tone: NoticeTone.danger,
                          message: _errorKey!,
                          actionLabel: _errorKey == t('pod.gpsWaiting')
                              ? t('location.retry')
                              : null,
                          onAction: controller.requestLocationPermission,
                        ),
                      ),
                    Row(
                      children: [
                        if (_step > 0) ...[
                          OutlinedButton(
                            key: const Key('podPrev'),
                            onPressed: _busy ? null : () => _go(_step - 1),
                            style: OutlinedButton.styleFrom(minimumSize: const Size(96, 52)),
                            child: Text(t('common.back')),
                          ),
                          const SizedBox(width: AppSpace.sm),
                        ],
                        Expanded(
                          child: _step < _steps.length - 1
                              ? FilledButton(
                                  key: const Key('podNext'),
                                  onPressed: _locked ? null : _next,
                                  child: Text(t('pod.next')),
                                )
                              : LoadingButton(
                                  key: const Key('podSubmit'),
                                  label: t('pod.submit'),
                                  busyLabel: t('pod.submitting'),
                                  icon: Icons.verified_outlined,
                                  busy: _busy,
                                  onPressed: _locked ? null : () => _submit(order),
                                ),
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
  }

  Widget _page(List<Widget> children) => SingleChildScrollView(
    padding: const EdgeInsets.fromLTRB(AppSpace.lg, AppSpace.md, AppSpace.lg, AppSpace.xl),
    child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: children),
  );

  String _stamp(AppStrings t) {
    final gps = _gps;
    return gps == null
        ? t('pod.stampNoGps', {'time': formatDateTime(_timestamp)})
        : t('pod.stampValue', {
            'lat': gps.lat.toStringAsFixed(6),
            'lng': gps.lng.toStringAsFixed(6),
            'time': formatDateTime(_timestamp),
          });
  }

  List<Widget> _checkStep(BuildContext context, CourierOrder order) {
    final t = AppStrings.of(context);
    final palette = context.palette;
    final gps = _gps;
    return [
      Text(order.customer, style: AppText.displayStyle(context, size: 22)),
      const SizedBox(height: AppSpace.xs),
      Text(order.address, style: AppText.bodyStyle(context, color: palette.soft)),
      const SizedBox(height: AppSpace.xl),
      Text(t('pod.pin'), style: AppText.bodyStyle(context, weight: FontWeight.w600)),
      const SizedBox(height: AppSpace.sm),
      TextField(
        key: const Key('podPin'),
        controller: _pinController,
        enabled: !_locked,
        keyboardType: TextInputType.number,
        maxLength: 4,
        textAlign: TextAlign.center,
        inputFormatters: [FilteringTextInputFormatter.digitsOnly],
        style: AppText.monoStyle(context, size: 28, weight: FontWeight.w700),
        decoration: InputDecoration(
          hintText: '••••',
          counterText: '',
          helperText: t('pod.pinHint'),
          helperMaxLines: 2,
        ),
        onChanged: (value) => setState(() {
          _pin = value;
          _pinError = null;
          _errorKey = null;
        }),
      ),
      if (_pinError != null) ...[
        const SizedBox(height: AppSpace.sm),
        NoticeCard(key: const Key('podPinError'), tone: NoticeTone.danger, message: _pinError!),
      ],
      const SizedBox(height: AppSpace.xl),
      Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(
            gps == null ? Icons.gps_off : Icons.gps_fixed,
            size: 20,
            color: gps == null ? palette.warnInk : palette.route,
          ),
          const SizedBox(width: AppSpace.md),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(t('pod.stamp'), style: AppText.bodyStyle(context, weight: FontWeight.w600)),
                Text(
                  _stamp(t),
                  key: const Key('podStamp'),
                  style: AppText.monoStyle(context, weight: FontWeight.w400),
                ),
                if (gps != null)
                  Text(
                    t('pod.distance', {
                      'distance': formatDistance(haversineM(gps, order.dest).round()),
                    }),
                    key: const Key('podDistance'),
                    style: AppText.bodyStyle(context, size: 13, color: palette.soft),
                  ),
              ],
            ),
          ),
        ],
      ),
    ];
  }

  List<Widget> _photoStep(BuildContext context) {
    final t = AppStrings.of(context);
    final palette = context.palette;
    return [
      Container(
        height: 240,
        clipBehavior: Clip.antiAlias,
        decoration: BoxDecoration(
          color: palette.wash,
          borderRadius: BorderRadius.circular(AppText.radiusPanel),
          border: Border.all(color: palette.line),
        ),
        child: _photoBusy
            ? const TruckLoading(width: 96)
            : _photoBytes == null
            ? Icon(Icons.photo_camera_outlined, size: 40, color: palette.soft)
            : Image.memory(_photoBytes!, fit: BoxFit.cover, cacheHeight: 720),
      ),
      const SizedBox(height: AppSpace.md),
      FilledButton.tonalIcon(
        key: const Key('podPhoto'),
        onPressed: _photoBusy ? null : () => _capturePhoto(gallery: false),
        style: FilledButton.styleFrom(backgroundColor: palette.wash, foregroundColor: palette.ink),
        icon: const Icon(Icons.photo_camera_outlined, size: 20),
        label: Text(_photoDataUrl == null ? t('pod.takePhoto') : t('pod.retakePhoto')),
      ),
      const SizedBox(height: AppSpace.sm),
      TextButton.icon(
        key: const Key('podGallery'),
        onPressed: _photoBusy ? null : () => _capturePhoto(gallery: true),
        icon: const Icon(Icons.photo_library_outlined, size: 20),
        label: Text(t('pod.galleryPhoto')),
      ),
    ];
  }

  List<Widget> _receiverStep(BuildContext context) {
    final t = AppStrings.of(context);
    return [
      TextField(
        key: const Key('podReceiver'),
        controller: _receiverController,
        textCapitalization: TextCapitalization.words,
        maxLength: 60,
        decoration: InputDecoration(
          labelText: t('pod.receiver'),
          hintText: t('pod.receiverHint'),
          counterText: '',
        ),
        onChanged: (_) => setState(() => _errorKey = null),
      ),
      const SizedBox(height: AppSpace.lg),
      Row(
        children: [
          Expanded(
            child: Text(
              t('pod.signature'),
              style: AppText.bodyStyle(context, weight: FontWeight.w600),
            ),
          ),
          ListenableBuilder(
            listenable: _signature,
            builder: (context, _) => TextButton(
              key: const Key('podClearSignature'),
              onPressed: _signature.isEmpty ? null : _signature.clear,
              child: Text(t('pod.clearSignature')),
            ),
          ),
        ],
      ),
      const SizedBox(height: AppSpace.xs),
      SignaturePad(controller: _signature, placeholder: t('pod.signHere'), height: 200),
    ];
  }

  List<Widget> _reviewStep(BuildContext context, CourierOrder order) {
    final t = AppStrings.of(context);
    final palette = context.palette;
    Widget row(String label, String value) => Padding(
      padding: const EdgeInsets.only(bottom: AppSpace.md),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(label, style: AppText.bodyStyle(context, size: 12.5, color: palette.soft)),
          Text(value, style: AppText.bodyStyle(context, size: 15, weight: FontWeight.w600)),
        ],
      ),
    );
    return [
      row(t('pod.reviewDelivery'), '${order.customer} · ${order.address}'),
      row(t('pod.reviewPin'), '••••'),
      row(t('pod.receiver'), _receiverController.text.trim()),
      row(t('pod.stamp'), _stamp(t)),
      if (_step == _steps.length - 1) ...[
        if (_photoBytes != null) ...[
          ClipRRect(
            borderRadius: BorderRadius.circular(AppText.radius),
            child: Image.memory(
              _photoBytes!,
              key: const Key('podReviewPhoto'),
              height: 140,
              width: double.infinity,
              fit: BoxFit.cover,
              cacheHeight: 420,
            ),
          ),
          const SizedBox(height: AppSpace.sm),
        ],
        SignaturePreview(controller: _signature),
      ],
    ];
  }
}

/// Where the driver is in the four steps.
class _StepHeader extends StatelessWidget {
  const _StepHeader({required this.step, required this.label, required this.order});

  final int step;
  final String label;
  final CourierOrder order;

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    final palette = context.palette;
    return Padding(
      padding: const EdgeInsets.fromLTRB(AppSpace.lg, AppSpace.sm, AppSpace.lg, 0),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              for (var i = 0; i < _steps.length; i += 1)
                Expanded(
                  child: AnimatedContainer(
                    duration: AppMotion.scaled(context, AppMotion.enter),
                    height: 4,
                    margin: EdgeInsets.only(right: i == _steps.length - 1 ? 0 : AppSpace.xs),
                    color: i <= step ? palette.route : palette.line,
                  ),
                ),
            ],
          ),
          const SizedBox(height: AppSpace.sm),
          Text(
            '${t('pod.step', {'n': step + 1, 'total': _steps.length})} · ${order.label}',
            key: const Key('podStep'),
            style: AppText.monoStyle(context, color: palette.soft),
          ),
          Text(label, style: AppText.displayStyle(context, size: 20)),
        ],
      ),
    );
  }
}
