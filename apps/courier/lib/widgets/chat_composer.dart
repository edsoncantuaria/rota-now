import 'dart:async';

import 'package:flutter/material.dart';

import '../core/i18n.dart';
import '../core/theme.dart';
import '../data/voice.dart';
import '../state/courier_controller.dart';
import 'common.dart';

/// Text field, microphone and, while recording, the voice bar.
class ChatComposer extends StatefulWidget {
  const ChatComposer({super.key, required this.controller, this.orderId});

  final CourierController controller;
  final String? orderId;

  @override
  State<ChatComposer> createState() => _ChatComposerState();
}

class _ChatComposerState extends State<ChatComposer> {
  final _input = TextEditingController();
  Timer? _ticker;
  bool _sending = false;
  bool _starting = false;
  bool _recording = false;
  bool _denied = false;
  int _elapsedS = 0;

  VoiceRecorder get _recorder => widget.controller.recorder;

  @override
  void dispose() {
    _ticker?.cancel();
    if (_recording) unawaited(_recorder.cancel());
    _input.dispose();
    super.dispose();
  }

  void _report(ActionResult result) {
    final t = AppStrings.of(context);
    if (!result.ok) {
      showSnack(context, t.errorText(result.error));
    } else if (result.queued) {
      showSnack(context, t('offline.body'));
    }
  }

  Future<void> _send() async {
    final text = _input.text.trim();
    if (_sending || text.isEmpty) return;
    setState(() => _sending = true);
    final result = await widget.controller.sendChat(orderId: widget.orderId, body: text);
    if (!mounted) return;
    setState(() => _sending = false);
    if (result.ok) _input.clear();
    _report(result);
  }

  Future<void> _record() async {
    if (_starting || _recording) return;
    _starting = true;
    try {
      await widget.controller.playback.stop();
      final allowed = await _recorder.allowed();
      if (!mounted) return;
      if (!allowed) {
        setState(() => _denied = true);
        return;
      }
      await _recorder.start();
      if (!mounted) return unawaited(_recorder.cancel());
      setState(() {
        _denied = false;
        _recording = true;
        _elapsedS = 0;
      });
      _ticker = Timer.periodic(const Duration(seconds: 1), (_) {
        setState(() => _elapsedS += 1);
        if (_elapsedS * 1000 >= voiceMaxMs) _finish();
      });
    } on Exception {
      if (mounted) showSnack(context, AppStrings.of(context)('chat.recordFailed'));
    } finally {
      _starting = false;
    }
  }

  Future<void> _cancel() async {
    _ticker?.cancel();
    setState(() => _recording = false);
    await _recorder.cancel();
  }

  Future<void> _finish() async {
    if (!_recording) return;
    _ticker?.cancel();
    setState(() {
      _recording = false;
      _sending = true;
    });
    final clip = await _recorder.stop();
    if (!mounted) return;
    if (clip == null || clip.durationMs < voiceMinMs) {
      setState(() => _sending = false);
      showSnack(context, AppStrings.of(context)('chat.tooShort'));
      return;
    }
    final result = await widget.controller.sendVoice(orderId: widget.orderId, clip: clip);
    if (!mounted) return;
    setState(() => _sending = false);
    _report(result);
  }

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    final palette = context.palette;
    return Container(
      decoration: BoxDecoration(
        color: palette.sheet,
        border: Border(
          top: BorderSide(color: palette.line, width: AppText.hairline),
        ),
      ),
      padding: const EdgeInsets.fromLTRB(AppSpace.md, AppSpace.sm, AppSpace.sm, AppSpace.sm),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (_denied)
            Padding(
              padding: const EdgeInsets.only(bottom: AppSpace.sm),
              child: NoticeCard(
                key: const Key('micDenied'),
                tone: NoticeTone.warning,
                icon: Icons.mic_off_outlined,
                message: t('chat.micDenied'),
                onDismiss: () => setState(() => _denied = false),
              ),
            ),
          AnimatedSwitcher(
            duration: AppMotion.scaled(context, AppMotion.quick),
            child: _recording ? _recordingBar(t, palette) : _textBar(t),
          ),
        ],
      ),
    );
  }

  Widget _textBar(AppStrings t) => Row(
    key: const ValueKey('textBar'),
    crossAxisAlignment: CrossAxisAlignment.end,
    children: [
      Expanded(
        child: TextField(
          key: const Key('chatInput'),
          controller: _input,
          minLines: 1,
          maxLines: 4,
          textCapitalization: TextCapitalization.sentences,
          decoration: InputDecoration(hintText: t('chat.placeholder'), isDense: true),
          onSubmitted: (_) => _send(),
        ),
      ),
      const SizedBox(width: AppSpace.xs),
      // One button: the microphone while there is nothing typed, then send.
      ValueListenableBuilder<TextEditingValue>(
        valueListenable: _input,
        builder: (context, value, _) => value.text.trim().isEmpty
            ? IconButton.filled(
                key: const Key('chatMic'),
                onPressed: _sending ? null : _record,
                icon: const Icon(Icons.mic_none, size: 22),
                tooltip: t('chat.record'),
              )
            : IconButton.filled(
                key: const Key('chatSend'),
                onPressed: _sending ? null : _send,
                icon: const Icon(Icons.send_outlined, size: 20),
                tooltip: t('chat.send'),
              ),
      ),
    ],
  );

  Widget _recordingBar(AppStrings t, AppPalette palette) {
    final time = '${_elapsedS ~/ 60}:${(_elapsedS % 60).toString().padLeft(2, '0')}';
    return GestureDetector(
      key: const Key('recordingBar'),
      behavior: HitTestBehavior.opaque,
      // Dragging to the side throws the recording away, as the button does.
      onHorizontalDragEnd: (details) {
        if ((details.primaryVelocity ?? 0) < -100) _cancel();
      },
      child: Row(
        children: [
          IconButton(
            key: const Key('voiceCancel'),
            onPressed: _cancel,
            icon: Icon(Icons.delete_outline, color: palette.danger),
            tooltip: t('chat.cancelRecording'),
          ),
          const SizedBox(width: AppSpace.sm),
          Icon(Icons.fiber_manual_record, size: 14, color: palette.danger),
          const SizedBox(width: AppSpace.xs),
          Text(time, key: const Key('voiceTimer'), style: AppText.monoStyle(context, size: 16)),
          const SizedBox(width: AppSpace.md),
          Expanded(
            child: Text(
              t('chat.recording'),
              style: AppText.bodyStyle(context, size: 13, color: palette.soft),
            ),
          ),
          IconButton.filled(
            key: const Key('voiceSend'),
            onPressed: _finish,
            icon: const Icon(Icons.send_outlined, size: 20),
            tooltip: t('chat.send'),
          ),
        ],
      ),
    );
  }
}
