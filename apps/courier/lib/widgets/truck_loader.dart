import 'dart:math' as math;

import 'package:flutter/material.dart';

import '../core/i18n.dart';
import '../core/theme.dart';

/// The one loading indicator of the app: a delivery truck on a moving road.
///
/// Stands still when the system asks for reduced motion.
class TruckLoader extends StatefulWidget {
  const TruckLoader({super.key, this.width = 120, this.color, this.semanticsLabel});

  /// Fits inside a button or a list row.
  const TruckLoader.inline({super.key, this.color, this.semanticsLabel}) : width = 30;

  final double width;

  /// Single color for surfaces where the brand colors would vanish (filled buttons).
  final Color? color;
  final String? semanticsLabel;

  static const aspect = 0.56;

  @override
  State<TruckLoader> createState() => _TruckLoaderState();
}

class _TruckLoaderState extends State<TruckLoader> with SingleTickerProviderStateMixin {
  late final AnimationController _motion = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 900),
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (AppMotion.reduced(context)) {
      _motion.stop();
      _motion.value = 0;
    } else if (!_motion.isAnimating) {
      _motion.repeat();
    }
  }

  @override
  void dispose() {
    _motion.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final palette = context.palette;
    final single = widget.color;
    return Semantics(
      label: widget.semanticsLabel ?? AppStrings.of(context)('common.loading'),
      child: RepaintBoundary(
        child: CustomPaint(
          size: Size(widget.width, widget.width * TruckLoader.aspect),
          painter: TruckPainter(
            motion: _motion,
            body: single ?? palette.route,
            cab: single ?? palette.ink,
            road: single ?? palette.soft,
            hollow: palette.sheet,
          ),
        ),
      ),
    );
  }
}

/// Drawn on a 100 × 56 grid: cargo box, cab, two spoked wheels and road stripes.
class TruckPainter extends CustomPainter {
  TruckPainter({
    required this.motion,
    required this.body,
    required this.cab,
    required this.road,
    required this.hollow,
  }) : super(repaint: motion);

  final Animation<double> motion;
  final Color body;
  final Color cab;
  final Color road;
  final Color hollow;

  @override
  void paint(Canvas canvas, Size size) {
    final t = motion.value;
    canvas.save();
    canvas.scale(size.width / 100);
    final fill = Paint()..isAntiAlias = true;
    final bounce = math.sin(t * math.pi * 4) * 0.9;

    // Road: stripes slide backwards, one period per loop.
    fill.color = road.withValues(alpha: 0.55);
    canvas.drawRect(const Rect.fromLTWH(4, 51, 92, 1.2), fill);
    fill.color = road;
    for (var i = -1; i < 5; i += 1) {
      final x = 4 + i * 23 + (1 - t) * 23;
      final start = math.max(4.0, x);
      final end = math.min(96.0, x + 10);
      if (end > start) canvas.drawRect(Rect.fromLTRB(start, 53.6, end, 55.2), fill);
    }

    canvas.save();
    canvas.translate(0, bounce);
    fill.color = body;
    canvas.drawRRect(
      RRect.fromRectAndRadius(const Rect.fromLTWH(10, 7, 50, 32), const Radius.circular(2.5)),
      fill,
    );
    fill.color = cab;
    canvas.drawPath(
      Path()
        ..moveTo(63, 15)
        ..lineTo(77, 15)
        ..lineTo(88, 27)
        ..lineTo(88, 39)
        ..lineTo(63, 39)
        ..close(),
      fill,
    );
    fill.color = hollow;
    canvas.drawPath(
      Path()
        ..moveTo(67, 19)
        ..lineTo(75.5, 19)
        ..lineTo(82.5, 27)
        ..lineTo(67, 27)
        ..close(),
      fill,
    );
    // Route mark on the cargo box.
    canvas.drawRect(const Rect.fromLTWH(17, 22, 30, 1.6), fill);
    canvas.drawCircle(const Offset(17, 22.8), 2.6, fill);
    canvas.drawCircle(const Offset(47, 22.8), 2.6, fill);
    canvas.restore();

    for (final x in const [24.0, 75.0]) {
      final center = Offset(x, 43);
      fill.color = hollow;
      canvas.drawCircle(center, 8.6, fill);
      fill.color = cab;
      canvas.drawCircle(center, 7.2, fill);
      fill.color = hollow;
      for (var spoke = 0; spoke < 3; spoke += 1) {
        final angle = t * math.pi * 2 + spoke * math.pi * 2 / 3;
        canvas.drawCircle(center + Offset(math.cos(angle), math.sin(angle)) * 4, 1.25, fill);
      }
      canvas.drawCircle(center, 1.8, fill);
    }
    canvas.restore();
  }

  @override
  bool shouldRepaint(TruckPainter old) =>
      old.body != body || old.cab != cab || old.road != road || old.hollow != hollow;
}

/// Centered loader for a whole screen or panel.
class TruckLoading extends StatelessWidget {
  const TruckLoading({super.key, this.message, this.width = 132});

  final String? message;
  final double width;

  @override
  Widget build(BuildContext context) => Center(
    child: Padding(
      padding: const EdgeInsets.all(24),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          TruckLoader(width: width, semanticsLabel: message),
          if (message != null) ...[
            const SizedBox(height: 14),
            Text(
              message!,
              textAlign: TextAlign.center,
              style: AppText.bodyStyle(context, color: context.palette.soft),
            ),
          ],
        ],
      ),
    ),
  );
}

/// Covers the screen while something that replaces everything on it happens.
class TruckOverlay extends StatelessWidget {
  const TruckOverlay({super.key, this.message});

  final String? message;

  @override
  Widget build(BuildContext context) => AbsorbPointer(
    child: ColoredBox(
      color: context.palette.paper.withValues(alpha: 0.94),
      child: TruckLoading(message: message),
    ),
  );
}
