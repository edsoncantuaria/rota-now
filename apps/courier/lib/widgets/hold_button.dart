import 'package:flutter/material.dart';

import '../theme.dart';

/// Confirms only after being held for one second. Screen readers activate it
/// with a double tap, which asks through [onAssistiveTap] instead.
class HoldButton extends StatefulWidget {
  const HoldButton({
    super.key,
    required this.label,
    required this.holdingLabel,
    required this.onConfirmed,
    required this.onAssistiveTap,
    this.enabled = true,
  });

  final String label;
  final String holdingLabel;
  final VoidCallback onConfirmed;
  final VoidCallback onAssistiveTap;
  final bool enabled;

  static const hold = Duration(seconds: 1);

  @override
  State<HoldButton> createState() => _HoldButtonState();
}

class _HoldButtonState extends State<HoldButton>
    with SingleTickerProviderStateMixin {
  late final AnimationController _progress =
      AnimationController(vsync: this, duration: HoldButton.hold)
        ..addStatusListener((status) {
          if (status != AnimationStatus.completed) return;
          _progress.reset();
          widget.onConfirmed();
        });

  @override
  void dispose() {
    _progress.dispose();
    super.dispose();
  }

  void _start() {
    // Reduced motion must not shorten the hold: the fill is what stops animating.
    if (widget.enabled) _progress.forward(from: 0);
  }

  void _cancel() {
    // The finger may lift after the delivery already removed this button.
    if (mounted && _progress.status != AnimationStatus.completed) {
      _progress.reset();
    }
  }

  @override
  Widget build(BuildContext context) {
    final still = MediaQuery.disableAnimationsOf(context);
    return Semantics(
      button: true,
      enabled: widget.enabled,
      label: widget.label,
      onTap: widget.enabled ? widget.onAssistiveTap : null,
      excludeSemantics: true,
      child: Listener(
        onPointerDown: (_) => _start(),
        onPointerUp: (_) => _cancel(),
        onPointerCancel: (_) => _cancel(),
        child: AnimatedBuilder(
          animation: _progress,
          builder: (context, _) => ClipRRect(
            borderRadius: BorderRadius.circular(8),
            child: SizedBox(
              height: 60,
              child: Stack(
                fit: StackFit.expand,
                children: [
                  ColoredBox(color: widget.enabled ? Tone.action : Tone.curb),
                  if (!still)
                    Transform(
                      alignment: Alignment.centerLeft,
                      transform: Matrix4.diagonal3Values(_progress.value, 1, 1),
                      child: const ColoredBox(color: Tone.actionPressed),
                    ),
                  Center(
                    child: Text(
                      _progress.isAnimating
                          ? widget.holdingLabel
                          : widget.label,
                      style: TextStyle(
                        color: widget.enabled ? Colors.white : Tone.asphalt,
                        fontSize: 17,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}
