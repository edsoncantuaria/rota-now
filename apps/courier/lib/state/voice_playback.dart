import 'dart:async';

import 'package:flutter/foundation.dart';

import '../data/voice.dart';

/// One voice message plays at a time; bubbles listen for their own progress.
class VoicePlayback extends ChangeNotifier {
  VoicePlayback(this._player) {
    _positions = _player.positions.listen((value) {
      position = value;
      notifyListeners();
    });
    _completions = _player.completions.listen((_) {
      playing = false;
      position = Duration.zero;
      activeId = null;
      notifyListeners();
    });
  }

  final VoicePlayer _player;
  late final StreamSubscription<Duration> _positions;
  late final StreamSubscription<void> _completions;

  String? activeId;
  String? loadingId;
  bool playing = false;
  Duration position = Duration.zero;

  /// Plays or pauses [id]; [load] fetches the sound the first time. False when it failed.
  Future<bool> toggle(String id, String mime, Future<Uint8List?> Function() load) async {
    if (activeId == id) {
      playing = !playing;
      notifyListeners();
      await (playing ? _player.resume() : _player.pause());
      return true;
    }
    if (loadingId != null) return true;
    loadingId = id;
    notifyListeners();
    try {
      final bytes = await load();
      if (bytes == null) return false;
      await _player.stop();
      activeId = id;
      playing = true;
      position = Duration.zero;
      await _player.play(id, bytes, mime);
      return true;
    } on Exception {
      activeId = null;
      playing = false;
      return false;
    } finally {
      loadingId = null;
      notifyListeners();
    }
  }

  Future<void> stop() async {
    if (activeId == null) return;
    activeId = null;
    playing = false;
    position = Duration.zero;
    notifyListeners();
    await _player.stop();
  }

  @override
  void dispose() {
    unawaited(_positions.cancel());
    unawaited(_completions.cancel());
    unawaited(_player.dispose());
    super.dispose();
  }
}
