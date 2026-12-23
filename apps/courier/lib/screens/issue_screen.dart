import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../data/photo_source.dart';
import '../models/models.dart';
import '../widgets/common.dart';
import '../widgets/truck_loader.dart';

const occurrenceReasons = [
  'absent',
  'address',
  'no_code',
  'refused',
  'damaged',
  'delayed',
  'other',
];

class IssueScreen extends StatefulWidget {
  const IssueScreen({super.key, required this.orderId, this.failDelivery = false});

  final String orderId;
  final bool failDelivery;

  @override
  State<IssueScreen> createState() => _IssueScreenState();
}

class _IssueScreenState extends State<IssueScreen> {
  final _noteController = TextEditingController();
  String? _reason;
  String? _photoDataUrl;
  Uint8List? _photoBytes;
  bool _photoBusy = false;
  bool _busy = false;
  String? _errorKey;

  @override
  void dispose() {
    _noteController.dispose();
    super.dispose();
  }

  Future<void> _addPhoto() async {
    if (_photoBusy) return;
    final controller = AppScope.of(context).controller;
    final source = await showModalBottomSheet<String>(
      context: context,
      builder: (sheetContext) {
        final t = AppStrings.of(sheetContext);
        return SafeArea(
          child: Padding(
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Text(t('issue.photo'), style: AppText.displayStyle(sheetContext, size: 18)),
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  key: const Key('photoCamera'),
                  onPressed: () => Navigator.pop(sheetContext, 'camera'),
                  icon: const Icon(Icons.photo_camera_outlined),
                  label: Text(t('pod.takePhoto')),
                ),
                const SizedBox(height: 8),
                OutlinedButton.icon(
                  key: const Key('photoGallery'),
                  onPressed: () => Navigator.pop(sheetContext, 'gallery'),
                  icon: const Icon(Icons.photo_library_outlined),
                  label: Text(t('issue.gallery')),
                ),
              ],
            ),
          ),
        );
      },
    );
    if (source == null || !mounted) return;
    setState(() {
      _photoBusy = true;
      _errorKey = null;
    });
    final t = AppStrings.of(context);
    final picked = source == 'camera'
        ? await controller.photoSource.takePhoto()
        : await controller.photoSource.pickFromGallery();
    if (!mounted) return;
    if (picked == null) {
      setState(() => _photoBusy = false);
      return;
    }
    try {
      final dataUrl = await controller.photoProcessor(picked.bytes);
      if (!mounted) return;
      setState(() {
        _photoDataUrl = dataUrl;
        _photoBytes = base64Decode(dataUrl.split(',').last);
        _photoBusy = false;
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

  Future<void> _submit(CourierOrder order) async {
    if (_busy) return;
    final t = AppStrings.of(context);
    final controller = AppScope.of(context).controller;
    if (_reason == null) {
      setState(() => _errorKey = t('issue.reasonMissing'));
      return;
    }
    final note = _noteController.text.trim();
    if (note.length < 2) {
      setState(() => _errorKey = t('issue.noteRequired'));
      return;
    }
    setState(() {
      _busy = true;
      _errorKey = null;
    });
    final gps = controller.position ?? controller.home?.courier.position;
    final result = widget.failDelivery
        ? await controller.failDelivery(
            order,
            reason: _reason!,
            reasonText: t('issue.reason.${_reason!}'),
            note: note,
            photo: _photoDataUrl,
            lat: gps?.lat,
            lng: gps?.lng,
          )
        : await controller.reportIssue(
            order,
            reason: _reason!,
            note: note,
            photo: _photoDataUrl,
            lat: gps?.lat,
            lng: gps?.lng,
          );
    if (!mounted) return;
    if (result.ok) {
      showSnack(context, result.queued ? t('offline.body') : t('issue.sent'));
      Navigator.pop(context);
    } else {
      await controller.dismissFailedAction(result.actionId);
      if (!mounted) return;
      setState(() {
        _busy = false;
        _errorKey = t.errorText(result.error);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final controller = AppScope.of(context).controller;
    final t = AppStrings.of(context);
    final palette = context.palette;
    return Scaffold(
      appBar: AppBar(
        title: Text(t(widget.failDelivery ? 'issue.failTitle' : 'issue.title')),
        leading: IconButton(
          icon: const Icon(Icons.close),
          tooltip: t('common.close'),
          onPressed: () => Navigator.pop(context),
        ),
      ),
      body: ListenableBuilder(
        listenable: controller,
        builder: (context, _) {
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
          return SafeArea(
            child: SingleChildScrollView(
              padding: const EdgeInsets.fromLTRB(16, 8, 16, 24),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Eyebrow(t('pod.order', {'label': order.label})),
                  const SizedBox(height: 4),
                  Text(order.customer, style: AppText.displayStyle(context, size: 20)),
                  const SizedBox(height: 2),
                  Text(
                    t(widget.failDelivery ? 'issue.failHint' : 'issue.lead'),
                    style: AppText.bodyStyle(context, color: palette.soft),
                  ),
                  const SizedBox(height: 14),
                  Text(
                    t('issue.reason'),
                    style: AppText.bodyStyle(context, size: 13, weight: FontWeight.w600),
                  ),
                  const SizedBox(height: 6),
                  Wrap(
                    spacing: 6,
                    runSpacing: 6,
                    children: [
                      for (final reason in occurrenceReasons)
                        ChoiceChip(
                          key: Key('reason-$reason'),
                          label: Text(t('issue.reason.$reason')),
                          selected: _reason == reason,
                          onSelected: (_) => setState(() {
                            _reason = reason;
                            _errorKey = null;
                          }),
                        ),
                    ],
                  ),
                  const SizedBox(height: 14),
                  TextField(
                    key: const Key('issueNote'),
                    controller: _noteController,
                    maxLines: 3,
                    maxLength: 1000,
                    decoration: InputDecoration(
                      labelText: t('issue.note'),
                      hintText: t('issue.noteHint'),
                      alignLabelWithHint: true,
                      counterText: '',
                    ),
                    onChanged: (_) => setState(() {}),
                  ),
                  const SizedBox(height: 10),
                  if (_photoBytes != null)
                    Stack(
                      children: [
                        ClipRRect(
                          borderRadius: BorderRadius.circular(AppText.radius),
                          child: Container(
                            height: 160,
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
                        Positioned(
                          right: 6,
                          top: 6,
                          child: IconButton.filled(
                            key: const Key('issueRemovePhoto'),
                            onPressed: () => setState(() {
                              _photoDataUrl = null;
                              _photoBytes = null;
                            }),
                            icon: const Icon(Icons.delete_outline, size: 18),
                            tooltip: t('issue.removePhoto'),
                          ),
                        ),
                      ],
                    ),
                  const SizedBox(height: 8),
                  OutlinedButton.icon(
                    key: const Key('issuePhoto'),
                    onPressed: _photoBusy ? null : _addPhoto,
                    icon: _photoBusy
                        ? const TruckLoader.inline()
                        : const Icon(Icons.add_a_photo_outlined, size: 18),
                    label: Text(
                      _photoDataUrl == null ? t('issue.photoOptional') : t('issue.changePhoto'),
                    ),
                  ),
                  if (_errorKey != null) ...[
                    const SizedBox(height: 10),
                    NoticeCard(
                      key: const Key('issueError'),
                      tone: NoticeTone.danger,
                      message: _errorKey!,
                    ),
                  ],
                  const SizedBox(height: 16),
                  LoadingButton(
                    key: const Key('issueSubmit'),
                    label: t(widget.failDelivery ? 'issue.failSubmit' : 'issue.send'),
                    busyLabel: t('issue.sending'),
                    icon: widget.failDelivery ? Icons.cancel_outlined : Icons.send_outlined,
                    busy: _busy,
                    onPressed: () => _submit(order),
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
