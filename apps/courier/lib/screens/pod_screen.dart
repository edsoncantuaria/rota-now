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

class PodScreen extends StatefulWidget {
  const PodScreen({super.key, required this.orderId});

  final String orderId;

  @override
  State<PodScreen> createState() => _PodScreenState();
}

class _PodScreenState extends State<PodScreen> {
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
    super.dispose();
  }

  Future<void> _recoverLostPhoto() async {
    if (!mounted) return;
    final controller = AppScope.of(context).controller;
    final picked = await controller.photoSource.retrieveLostPhoto();
    if (!mounted || picked == null) return;
    _applyPickedPhoto(picked);
  }

  void _applyPickedPhoto(PickedPhoto picked) {
    final t = AppStrings.of(context);
    try {
      final dataUrl = processPhoto(picked.bytes);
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
      setState(() {
        _photoBusy = false;
        _errorKey = t('pod.photoTooLarge');
      });
    } on FormatException {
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
    _applyPickedPhoto(picked);
  }

  Future<void> _submit(CourierOrder order) async {
    if (_busy) return;
    final t = AppStrings.of(context);
    final controller = AppScope.of(context).controller;
    final pin = _pin.trim();
    final receiver = _receiverController.text.trim();
    GeoPoint? gps = controller.position ?? controller.home?.courier.position;
    if (pin.length != 4) {
      setState(() {
        _pinError = null;
        _errorKey = t('pod.pinMissing');
      });
      return;
    }
    if (receiver.length < 2) {
      setState(() => _errorKey = t('pod.receiverMissing'));
      return;
    }
    if (_photoDataUrl == null ||
        !_photoDataUrl!.startsWith('data:image/jpeg;base64,') ||
        _photoBytes == null) {
      setState(() => _errorKey = t('pod.photoMissing'));
      return;
    }
    if (_signature.isEmpty) {
      setState(() => _errorKey = t('pod.signatureMissing'));
      return;
    }
    if (gps == null) {
      setState(() => _errorKey = t('pod.gpsWaiting'));
      return;
    }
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
          final gps = controller.position ?? controller.home?.courier.position;
          final stamp = gps == null
              ? t('pod.stampNoGps', {'time': formatDateTime(_timestamp)})
              : t('pod.stampValue', {
                  'lat': gps.lat.toStringAsFixed(6),
                  'lng': gps.lng.toStringAsFixed(6),
                  'time': formatDateTime(_timestamp),
                });
          return SafeArea(
            child: SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Eyebrow(t('pod.order', {'label': order.label})),
                  const SizedBox(height: 4),
                  Text(order.customer, style: AppText.displayStyle(context, size: 22)),
                  const SizedBox(height: 2),
                  Text(
                    order.address,
                    style: AppText.bodyStyle(context, color: palette.soft),
                  ),
                  const SizedBox(height: 14),
                  Text(t('pod.pin'), style: AppText.bodyStyle(context, size: 13, weight: FontWeight.w600)),
                  const SizedBox(height: 6),
                  TextField(
                    key: const Key('podPin'),
                    controller: _pinController,
                    enabled: !_locked,
                    keyboardType: TextInputType.number,
                    maxLength: 4,
                    obscureText: false,
                    textAlign: TextAlign.center,
                    inputFormatters: [FilteringTextInputFormatter.digitsOnly],
                    style: AppText.monoStyle(context, size: 26, weight: FontWeight.w700),
                    decoration: InputDecoration(
                      hintText: '••••',
                      counterText: '',
                      helperText: t('pod.pinHint'),
                    ),
                    onChanged: (value) {
                      setState(() {
                        _pin = value;
                        _pinError = null;
                      });
                    },
                  ),
                  if (_pinError != null) ...[
                    const SizedBox(height: 6),
                    NoticeCard(
                      key: const Key('podPinError'),
                      tone: NoticeTone.danger,
                      message: _pinError!,
                    ),
                  ],
                  const SizedBox(height: 12),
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
                  ),
                  const SizedBox(height: 14),
                  Text(t('pod.photo'), style: AppText.bodyStyle(context, size: 13, weight: FontWeight.w600)),
                  const SizedBox(height: 6),
                  if (_photoBytes != null)
                    ClipRRect(
                      borderRadius: BorderRadius.circular(AppText.radius),
                      child: Container(
                        height: 180,
                        decoration: BoxDecoration(
                          border: Border.all(color: palette.line, width: AppText.hairline),
                        ),
                        child: Image.memory(
                          _photoBytes!,
                          fit: BoxFit.cover,
                          width: double.infinity,
                        ),
                      ),
                    ),
                  const SizedBox(height: 6),
                  OutlinedButton.icon(
                    key: const Key('podPhoto'),
                    onPressed: _photoBusy ? null : () => _capturePhoto(gallery: false),
                    icon: _photoBusy
                        ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                        : const Icon(Icons.photo_camera_outlined, size: 18),
                    label: Text(_photoDataUrl == null ? t('pod.takePhoto') : t('pod.retakePhoto')),
                  ),
                  const SizedBox(height: 6),
                  OutlinedButton.icon(
                    key: const Key('podGallery'),
                    onPressed: _photoBusy ? null : () => _capturePhoto(gallery: true),
                    icon: const Icon(Icons.photo_library_outlined, size: 18),
                    label: Text(t('pod.galleryPhoto')),
                  ),
                  const SizedBox(height: 14),
                  Row(
                    children: [
                      Expanded(
                        child: Text(
                          t('pod.signature'),
                          style: AppText.bodyStyle(context, size: 13, weight: FontWeight.w600),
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
                  const SizedBox(height: 4),
                  SignaturePad(
                    controller: _signature,
                    placeholder: t('pod.signHere'),
                  ),
                  const SizedBox(height: 14),
                  Container(
                    padding: const EdgeInsets.all(10),
                    decoration: BoxDecoration(
                      color: palette.wash,
                      borderRadius: BorderRadius.circular(AppText.radius),
                      border: Border.all(color: palette.line, width: AppText.hairline),
                    ),
                    child: Row(
                      children: [
                        Icon(Icons.gps_fixed, size: 16, color: palette.route),
                        const SizedBox(width: 8),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Eyebrow(t('pod.stamp')),
                              const SizedBox(height: 2),
                              Text(
                                stamp,
                                key: const Key('podStamp'),
                                style: AppText.monoStyle(context, size: 11, weight: FontWeight.w400),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                  if (gps == null) ...[
                    const SizedBox(height: 8),
                    NoticeCard(
                      tone: NoticeTone.warning,
                      message: t('pod.gpsWaiting'),
                      actionLabel: t('location.retry'),
                      onAction: controller.requestLocationPermission,
                    ),
                  ],
                  if (_errorKey != null) ...[
                    const SizedBox(height: 10),
                    NoticeCard(
                      key: const Key('podError'),
                      tone: NoticeTone.danger,
                      message: _errorKey!,
                    ),
                  ],
                  const SizedBox(height: 16),
                  LoadingButton(
                    key: const Key('podSubmit'),
                    label: t('pod.submit'),
                    busyLabel: t('pod.submitting'),
                    icon: Icons.verified_outlined,
                    busy: _busy,
                    onPressed: _locked ? null : () => _submit(order),
                  ),
                ],
              ),
            ),
          );
        },
      ),
    );
  }
}
