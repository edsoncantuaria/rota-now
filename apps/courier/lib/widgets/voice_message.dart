import 'package:flutter/material.dart';

import '../core/i18n.dart';
import '../core/theme.dart';
import '../models/models.dart';
import '../state/courier_controller.dart';
import 'common.dart';
import 'truck_loader.dart';

String _clock(Duration value) =>
    '${value.inMinutes}:${(value.inSeconds % 60).toString().padLeft(2, '0')}';

/// Play or pause, progress and duration of one voice message.
class VoiceMessage extends StatelessWidget {
  const VoiceMessage({
    super.key,
    required this.controller,
    required this.message,
    required this.color,
  });

  final CourierController controller;
  final ChatMessage message;
  final Color color;

  Future<void> _toggle(BuildContext context) async {
    final ok = await controller.playback.toggle(
      message.id,
      message.audioType.isEmpty ? 'audio/mp4' : message.audioType,
      () => controller.voiceBytes(message),
    );
    if (!ok && context.mounted) showSnack(context, AppStrings.of(context)('chat.voiceFailed'));
  }

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    final total = Duration(milliseconds: message.durationMs);
    final playback = controller.playback;
    return ListenableBuilder(
      listenable: playback,
      builder: (context, _) {
        final active = playback.activeId == message.id;
        final position = active ? playback.position : Duration.zero;
        final progress = total.inMilliseconds == 0
            ? 0.0
            : (position.inMilliseconds / total.inMilliseconds).clamp(0.0, 1.0);
        return Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            IconButton(
              key: Key('voice-${message.id}'),
              onPressed: () => _toggle(context),
              tooltip: t(active && playback.playing ? 'chat.pause' : 'chat.play'),
              icon: playback.loadingId == message.id
                  ? TruckLoader.inline(color: color)
                  : Icon(active && playback.playing ? Icons.pause : Icons.play_arrow, color: color),
            ),
            SizedBox(
              width: 108,
              height: 4,
              child: ColoredBox(
                color: color.withValues(alpha: 0.3),
                child: FractionallySizedBox(
                  key: Key('voiceProgress-${message.id}'),
                  alignment: Alignment.centerLeft,
                  widthFactor: progress,
                  child: ColoredBox(color: color),
                ),
              ),
            ),
            const SizedBox(width: AppSpace.sm),
            Text(
              _clock(active ? position : total),
              style: AppText.monoStyle(context, color: color, weight: FontWeight.w400),
            ),
          ],
        );
      },
    );
  }
}
