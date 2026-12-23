import 'package:flutter/material.dart';

import '../core/theme.dart';

/// Fades and lifts its child in, once. Opacity and translation only: the layout is
/// final from the first frame and nothing waits for the animation to be tapped.
class Appear extends StatefulWidget {
  const Appear({super.key, required this.child, this.index = 0});

  final Widget child;

  /// Position in a list: the first rows follow each other, the rest arrive with the sixth.
  final int index;

  static const duration = Duration(milliseconds: 200);
  static const _step = Duration(milliseconds: 25);

  @override
  State<Appear> createState() => _AppearState();
}

class _AppearState extends State<Appear> with SingleTickerProviderStateMixin {
  late final Duration _delay = Appear._step * widget.index.clamp(0, 5);
  late final AnimationController _controller = AnimationController(
    vsync: this,
    duration: Appear.duration + _delay,
  );
  late final CurvedAnimation _curve = CurvedAnimation(
    parent: _controller,
    curve: Interval(
      _delay.inMicroseconds / (Appear.duration + _delay).inMicroseconds,
      1,
      curve: Curves.easeOutCubic,
    ),
  );
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (AppMotion.reduced(context)) {
      _started = true;
      _controller.value = 1;
    } else if (!_started) {
      _started = true;
      _controller.forward();
    }
  }

  @override
  void dispose() {
    _curve.dispose();
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => FadeTransition(
    opacity: _curve,
    child: AnimatedBuilder(
      animation: _curve,
      builder: (context, child) =>
          Transform.translate(offset: Offset(0, 8 * (1 - _curve.value)), child: child),
      child: widget.child,
    ),
  );
}
