import 'package:flutter/material.dart';

import '../theme.dart';

/// Small uppercase-free label above a title, with the stage of the order at the end.
class SheetHeader extends StatelessWidget {
  const SheetHeader(this.label, {super.key, this.status});

  final String label;
  final String? status;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 8),
    child: Row(
      children: [
        Expanded(
          child: Text(
            label,
            style: const TextStyle(
              color: Tone.sign,
              fontWeight: FontWeight.w700,
              fontSize: 13,
            ),
          ),
        ),
        if (status != null)
          Text(
            status!,
            style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 13),
          ),
      ],
    ),
  );
}

class SheetTitle extends StatelessWidget {
  const SheetTitle(this.text, {super.key});

  final String text;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(bottom: 8),
    child: Semantics(
      header: true,
      child: Text(
        text,
        style: const TextStyle(
          fontSize: 22,
          height: 1.15,
          fontWeight: FontWeight.w800,
        ),
      ),
    ),
  );
}

class Notice extends StatelessWidget {
  const Notice(
    this.text, {
    super.key,
    this.icon = Icons.info_outline,
    this.warning = false,
  });

  final String text;
  final IconData icon;
  final bool warning;

  @override
  Widget build(BuildContext context) => Semantics(
    liveRegion: warning,
    child: Container(
      margin: const EdgeInsets.symmetric(vertical: 8),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: warning ? const Color(0xFFF7F0DD) : Tone.concrete,
        borderRadius: BorderRadius.circular(8),
      ),
      child: Row(
        children: [
          Icon(icon, size: 20, color: warning ? Tone.late : Tone.asphalt),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              text,
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
          ),
        ],
      ),
    ),
  );
}

/// Two buttons side by side: the secondary action and the primary one.
class ActionRow extends StatelessWidget {
  const ActionRow({super.key, required this.secondary, required this.primary});

  final Widget secondary;
  final Widget primary;

  @override
  Widget build(BuildContext context) => Padding(
    padding: const EdgeInsets.only(top: 8),
    child: Row(
      children: [
        Expanded(child: secondary),
        const SizedBox(width: 8),
        Expanded(flex: 2, child: primary),
      ],
    ),
  );
}

/// The system confirmation dialog: every destructive or sensitive action goes through it.
Future<bool> confirm(
  BuildContext context, {
  required String title,
  required String text,
  required String keep,
  required String action,
}) async {
  final answer = await showDialog<bool>(
    context: context,
    builder: (context) => AlertDialog(
      title: Text(title),
      content: Text(text),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context, false),
          child: Text(keep),
        ),
        FilledButton(
          onPressed: () => Navigator.pop(context, true),
          child: Text(action),
        ),
      ],
    ),
  );
  return answer ?? false;
}
