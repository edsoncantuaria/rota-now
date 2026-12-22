import 'dart:typed_data';
import 'dart:ui' as ui;

import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';

import '../core/theme.dart';

class SignatureController extends ChangeNotifier {
  final List<List<Offset>> _strokes = [];

  bool get isEmpty => _strokes.isEmpty;

  int get pointCount => _strokes.fold(0, (sum, stroke) => sum + stroke.length);

  List<List<Offset>> get strokes => [
    for (final stroke in _strokes) List<Offset>.unmodifiable(stroke),
  ];

  void start(Offset normalized) {
    _strokes.add([normalized]);
    notifyListeners();
  }

  void extend(Offset normalized) {
    if (_strokes.isEmpty) {
      start(normalized);
      return;
    }
    _strokes.last.add(normalized);
    notifyListeners();
  }

  void clear() {
    if (_strokes.isEmpty) return;
    _strokes.clear();
    notifyListeners();
  }

  /// Exports the signature as a transparent-background PNG data URL (white paper drawn on top).
  Future<Uint8List> exportPng({int width = 900, int height = 300}) async {
    final recorder = ui.PictureRecorder();
    final canvas = Canvas(recorder);
    final rect = Rect.fromLTWH(0, 0, width.toDouble(), height.toDouble());
    canvas.drawRect(rect, Paint()..color = const Color(0xFFFFFFFF));
    final paint = Paint()
      ..color = const Color(0xFF11161C)
      ..strokeWidth = 4.5
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..style = PaintingStyle.stroke;
    for (final stroke in _strokes) {
      if (stroke.isEmpty) continue;
      if (stroke.length == 1) {
        final point = Offset(stroke.first.dx * width, stroke.first.dy * height);
        canvas.drawCircle(point, 2, paint..style = PaintingStyle.fill);
        paint.style = PaintingStyle.stroke;
        continue;
      }
      final path = Path();
      path.moveTo(stroke.first.dx * width, stroke.first.dy * height);
      for (var i = 1; i < stroke.length; i += 1) {
        path.lineTo(stroke[i].dx * width, stroke[i].dy * height);
      }
      canvas.drawPath(path, paint);
    }
    final picture = recorder.endRecording();
    final image = await picture.toImage(width, height);
    final data = await image.toByteData(format: ui.ImageByteFormat.png);
    if (data == null) throw StateError('signature_export_failed');
    return data.buffer.asUint8List();
  }
}

class SignaturePad extends StatefulWidget {
  const SignaturePad({
    super.key,
    required this.controller,
    this.enabled = true,
    this.placeholder = '',
    this.height = 180,
  });

  final SignatureController controller;
  final bool enabled;
  final String placeholder;
  final double height;

  @override
  State<SignaturePad> createState() => _SignaturePadState();
}

class _SignaturePadState extends State<SignaturePad> {
  Size _size = Size.zero;

  Offset _normalize(Offset local) {
    if (_size.width <= 0 || _size.height <= 0) return Offset.zero;
    return Offset(
      (local.dx / _size.width).clamp(0.0, 1.0),
      (local.dy / _size.height).clamp(0.0, 1.0),
    );
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    return Semantics(
      label: widget.placeholder,
      child: LayoutBuilder(
        builder: (context, constraints) {
          _size = Size(constraints.maxWidth, widget.height);
          return GestureDetector(
            key: const Key('signaturePad'),
            behavior: HitTestBehavior.opaque,
            dragStartBehavior: DragStartBehavior.down,
            onPanStart: widget.enabled
                ? (details) => widget.controller.start(_normalize(details.localPosition))
                : null,
            onPanUpdate: widget.enabled
                ? (details) => widget.controller.extend(_normalize(details.localPosition))
                : null,
            onPanEnd: widget.enabled ? (_) {} : null,
            child: Container(
              height: widget.height,
              width: double.infinity,
              decoration: BoxDecoration(
                color: palette.sheet,
                borderRadius: BorderRadius.circular(AppText.radius),
                border: Border.all(color: palette.line, width: AppText.hairline),
              ),
              clipBehavior: Clip.antiAlias,
              child: Stack(
                fit: StackFit.expand,
                children: [
                  AnimatedBuilder(
                    animation: widget.controller,
                    builder: (context, _) => CustomPaint(
                      painter: _SignaturePainter(
                        strokes: widget.controller.strokes,
                        color: const Color(0xFF11161C),
                      ),
                    ),
                  ),
                  if (widget.controller.isEmpty && widget.placeholder.isNotEmpty)
                    Center(
                      child: IgnorePointer(
                        child: Text(
                          widget.placeholder,
                          style: AppText.bodyStyle(
                            context,
                            size: 13,
                            color: palette.soft,
                          ),
                        ),
                      ),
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

class _SignaturePainter extends CustomPainter {
  const _SignaturePainter({required this.strokes, required this.color});

  final List<List<Offset>> strokes;
  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()
      ..color = color
      ..strokeWidth = 3.0
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round
      ..style = PaintingStyle.stroke
      ..isAntiAlias = true;
    for (final stroke in strokes) {
      if (stroke.isEmpty) continue;
      if (stroke.length == 1) {
        final point = Offset(stroke.first.dx * size.width, stroke.first.dy * size.height);
        canvas.drawCircle(point, 1.6, Paint()..color = color..isAntiAlias = true);
        continue;
      }
      final path = Path();
      path.moveTo(stroke.first.dx * size.width, stroke.first.dy * size.height);
      for (var i = 1; i < stroke.length; i += 1) {
        final previous = stroke[i - 1];
        final current = stroke[i];
        final mid = Offset(
          (previous.dx + current.dx) / 2 * size.width,
          (previous.dy + current.dy) / 2 * size.height,
        );
        path.quadraticBezierTo(previous.dx * size.width, previous.dy * size.height, mid.dx, mid.dy);
      }
      final last = stroke.last;
      path.lineTo(last.dx * size.width, last.dy * size.height);
      canvas.drawPath(path, paint);
    }
  }

  @override
  bool shouldRepaint(covariant _SignaturePainter oldDelegate) =>
      oldDelegate.color != color || oldDelegate.strokes != strokes;
}
