import 'package:flutter/material.dart';

import '../controller.dart';
import '../i18n.dart';
import '../widgets/common.dart';

/// Rules of location sharing first; the invite code only works with explicit consent.
class ConsentSheet extends StatefulWidget {
  const ConsentSheet(this.app, {super.key});

  final CourierController app;

  @override
  State<ConsentSheet> createState() => _ConsentSheetState();
}

class _ConsentSheetState extends State<ConsentSheet> {
  final _invite = TextEditingController();
  bool _accepted = false;

  @override
  void dispose() {
    _invite.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final t = Texts.of(context);
    final ready = _accepted && _invite.text.trim().length == 8;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SheetHeader(t('app.beforeShift')),
        SheetTitle(t('app.consentTitle')),
        for (final (i, icon) in [
          Icons.place_outlined,
          Icons.visibility_outlined,
          Icons.lock_outline,
        ].indexed)
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 6),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(icon, size: 22),
                const SizedBox(width: 12),
                Expanded(
                  child: Text.rich(
                    TextSpan(
                      children: [
                        TextSpan(
                          text: '${t('app.rule${i + 1}')} ',
                          style: const TextStyle(fontWeight: FontWeight.w800),
                        ),
                        TextSpan(text: t('app.rule${i + 1}b')),
                      ],
                    ),
                  ),
                ),
              ],
            ),
          ),
        const SizedBox(height: 8),
        TextField(
          key: const Key('invite'),
          controller: _invite,
          maxLength: 8,
          textCapitalization: TextCapitalization.characters,
          autocorrect: false,
          decoration: InputDecoration(
            labelText: t('app.inviteCode'),
            counterText: '',
          ),
          onChanged: (_) => setState(() {}),
        ),
        CheckboxListTile(
          key: const Key('consent'),
          contentPadding: EdgeInsets.zero,
          controlAffinity: ListTileControlAffinity.leading,
          value: _accepted,
          title: Text(t('app.consentCheck')),
          onChanged: (v) => setState(() => _accepted = v ?? false),
        ),
        if (widget.app.error != null)
          Notice(
            t(
              widget.app.error == 'invalid_invite'
                  ? 'app.inviteInvalid'
                  : 'app.error',
            ),
            warning: true,
          ),
        FilledButton(
          key: const Key('start'),
          onPressed: ready ? () => widget.app.enroll(_invite.text) : null,
          child: Text(t('app.consentStart')),
        ),
      ],
    );
  }
}
