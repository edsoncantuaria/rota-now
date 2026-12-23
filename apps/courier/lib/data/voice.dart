import 'dart:async';
import 'dart:io';
import 'dart:typed_data';

import 'package:audioplayers/audioplayers.dart';
import 'package:record/record.dart';

/// Longest voice message the server accepts.
const voiceMaxMs = 180 * 1000;

/// Shorter than this is a slip of the finger.
const voiceMinMs = 500;

class VoiceClip {
  const VoiceClip({required this.bytes, required this.durationMs, this.mime = 'audio/mp4'});

  final Uint8List bytes;
  final int durationMs;
  final String mime;
}

abstract class VoiceRecorder {
  /// Asks for the microphone when the system has not answered yet.
  Future<bool> allowed();
  Future<void> start();

  /// Ends the recording and returns it, or null when nothing was captured.
  Future<VoiceClip?> stop();
  Future<void> cancel();
  Future<void> dispose();
}

abstract class VoicePlayer {
  Stream<Duration> get positions;
  Stream<void> get completions;
  Future<void> play(String id, Uint8List bytes, String mime);
  Future<void> pause();
  Future<void> resume();
  Future<void> stop();
  Future<void> dispose();
}

class DeviceVoiceRecorder implements VoiceRecorder {
  AudioRecorder? _recorder;
  final _elapsed = Stopwatch();
  String? _path;

  AudioRecorder get _device => _recorder ??= AudioRecorder();

  @override
  Future<bool> allowed() => _device.hasPermission();

  @override
  Future<void> start() async {
    final path = '${Directory.systemTemp.path}/voice-${DateTime.now().microsecondsSinceEpoch}.m4a';
    await _device.start(
      const RecordConfig(encoder: AudioEncoder.aacLc, bitRate: 32000, numChannels: 1),
      path: path,
    );
    _path = path;
    _elapsed
      ..reset()
      ..start();
  }

  @override
  Future<VoiceClip?> stop() async {
    _elapsed.stop();
    final path = await _device.stop() ?? _path;
    _path = null;
    if (path == null) return null;
    final file = File(path);
    if (!await file.exists()) return null;
    final bytes = await file.readAsBytes();
    await file.delete();
    if (bytes.isEmpty) return null;
    return VoiceClip(bytes: bytes, durationMs: _elapsed.elapsedMilliseconds);
  }

  @override
  Future<void> cancel() async {
    _elapsed.stop();
    _path = null;
    await _recorder?.cancel();
  }

  @override
  Future<void> dispose() async => _recorder?.dispose();
}

class DeviceVoicePlayer implements VoicePlayer {
  AudioPlayer? _player;
  final _positions = StreamController<Duration>.broadcast();
  final _completions = StreamController<void>.broadcast();

  AudioPlayer get _device {
    final existing = _player;
    if (existing != null) return existing;
    final created = AudioPlayer();
    created.onPositionChanged.listen(_positions.add);
    created.onPlayerComplete.listen(_completions.add);
    return _player = created;
  }

  @override
  Stream<Duration> get positions => _positions.stream;

  @override
  Stream<void> get completions => _completions.stream;

  @override
  Future<void> play(String id, Uint8List bytes, String mime) async {
    // A file plays on every platform; raw bytes do not.
    final extension = mime.contains('webm')
        ? 'webm'
        : mime.contains('ogg')
        ? 'ogg'
        : 'm4a';
    final safeId = id.replaceAll(RegExp('[^A-Za-z0-9_-]'), '');
    final file = File('${Directory.systemTemp.path}/play-$safeId.$extension');
    await file.writeAsBytes(bytes, flush: true);
    await _device.play(DeviceFileSource(file.path, mimeType: mime));
  }

  @override
  Future<void> pause() async => _player?.pause();

  @override
  Future<void> resume() async => _player?.resume();

  @override
  Future<void> stop() async => _player?.stop();

  @override
  Future<void> dispose() async {
    await _player?.dispose();
    await _positions.close();
    await _completions.close();
  }
}
