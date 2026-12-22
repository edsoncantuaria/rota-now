import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../controller.dart';
import '../i18n.dart';
import '../models.dart';
import '../widgets/common.dart';
import '../widgets/hold_button.dart';
import 'order_sheets.dart';

const _issues = ['absent', 'address', 'no_code', 'other'];

/// At the door: who, where, how to reach them, the 4-digit code and the hold to confirm.
class ArrivalSheet extends StatefulWidget {
  const ArrivalSheet(this.app, this.order, {super.key});

  final CourierController app;
  final Order order;

  @override
  State<ArrivalSheet> createState() => _ArrivalSheetState();
}

class _ArrivalSheetState extends State<ArrivalSheet> {
  final _receivedBy = TextEditingController();

  @override
  void dispose() {
    _receivedBy.dispose();
    super.dispose();
  }

  Future<void> _reportProblem() async {
    final t = Texts.of(context);
    final kind = await showDialog<String>(
      context: context,
      builder: (context) => SimpleDialog(
        title: Text(t('app.issueTitle')),
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(horizontal: 24),
            child: Text(t('app.issueBody')),
          ),
          for (final k in _issues)
            SimpleDialogOption(
              padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 14),
              onPressed: () => Navigator.pop(context, k),
              child: Text(t('issue.$k')),
            ),
          SimpleDialogOption(
            onPressed: () => Navigator.pop(context),
            child: Text(t('common.back')),
          ),
        ],
      ),
    );
    if (kind == null) return;
    await widget.app.report(kind);
    if (!mounted || widget.app.error != null) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          t('app.issueSent', {'what': t('issue.$kind').toLowerCase()}),
        ),
      ),
    );
  }

  void _deliver() => widget.app.deliver(_receivedBy.text);

  Future<void> _assistiveDeliver() async {
    final t = Texts.of(context);
    final yes = await confirm(
      context,
      title: t('app.confirmDelivery'),
      text: '${widget.order.label} – ${widget.order.customer}',
      keep: t('common.back'),
      action: t('app.confirm'),
    );
    if (yes) _deliver();
  }

  Widget _keypad(Texts t) {
    final app = widget.app;
    Widget key(String k) => k.isEmpty
        ? const SizedBox()
        : Padding(
            padding: const EdgeInsets.all(3),
            child: OutlinedButton(
              key: Key('key-$k'),
              onPressed: k == '⌫' ? app.erase : () => app.type(k),
              child: Text(k, semanticsLabel: k == '⌫' ? t('app.erase') : k),
            ),
          );
    const rows = [
      ['1', '2', '3'],
      ['4', '5', '6'],
      ['7', '8', '9'],
      ['', '0', '⌫'],
    ];
    return Column(
      children: [
        for (final row in rows)
          Row(children: [for (final k in row) Expanded(child: key(k))]),
      ],
    );
  }

  @override
  Widget build(BuildContext context) {
    final t = Texts.of(context);
    final app = widget.app;
    final order = widget.order;
    final locked = app.attemptsLeft <= 0;
    final ready = app.digits.length == 4 && !locked;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SheetHeader(
          '${t('app.order')} ${order.label}',
          status: t('app.statusDoor'),
        ),
        Text(
          order.customer,
          style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w800),
        ),
        Text(order.address),
        if (order.note.isNotEmpty)
          Notice(order.note, warning: true, icon: Icons.warning_amber),
        Wrap(
          spacing: 8,
          children: [
            OutlinedButton.icon(
              onPressed: () =>
                  launchUrl(Uri.parse('tel:+55${order.customerPhone}')),
              icon: const Icon(Icons.call_outlined),
              label: Text(t('app.call')),
            ),
            OutlinedButton.icon(
              onPressed: () => navigate(order.dest),
              icon: const Icon(Icons.map_outlined),
              label: Text(t('app.navigate')),
            ),
            OutlinedButton.icon(
              onPressed: _reportProblem,
              icon: const Icon(Icons.report_problem_outlined),
              label: Text(t('app.problem')),
            ),
          ],
        ),
        const SizedBox(height: 12),
        SheetTitle(t('app.askCode')),
        Semantics(
          label: app.digits.split('').join(' '),
          child: Row(
            children: [
              for (var i = 0; i < 4; i++)
                Expanded(
                  child: Container(
                    height: 52,
                    margin: const EdgeInsets.all(3),
                    alignment: Alignment.center,
                    decoration: BoxDecoration(
                      color: Colors.white,
                      border: Border.all(
                        color: Theme.of(context).colorScheme.outline,
                      ),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: ExcludeSemantics(
                      child: Text(
                        i < app.digits.length ? app.digits[i] : '',
                        style: const TextStyle(
                          fontSize: 24,
                          fontWeight: FontWeight.w800,
                        ),
                      ),
                    ),
                  ),
                ),
            ],
          ),
        ),
        if (locked)
          Notice(
            '${t('app.lockedTitle')} ${t('app.lockedBody')}',
            warning: true,
          ),
        if (!locked && app.wrongCode)
          Notice(t('app.wrongCode', {'n': app.attemptsLeft}), warning: true),
        if (app.error != null) Notice(t('app.error'), warning: true),
        if (locked)
          FilledButton(
            onPressed: () => app.report('no_code'),
            child: Text(t('app.warnDispatch')),
          )
        else ...[
          _keypad(t),
          const SizedBox(height: 8),
          TextField(
            controller: _receivedBy,
            maxLength: 60,
            decoration: InputDecoration(
              labelText: '${t('app.receivedBy')} (${t('common.optional')})',
              counterText: '',
            ),
          ),
          const SizedBox(height: 8),
          HoldButton(
            key: const Key('hold'),
            label: t('app.holdToConfirm'),
            holdingLabel: t('app.holding'),
            enabled: ready,
            onConfirmed: _deliver,
            onAssistiveTap: _assistiveDeliver,
          ),
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: Text(
              ready ? t('app.holdHint') : t('app.typeCode'),
              textAlign: TextAlign.center,
            ),
          ),
        ],
      ],
    );
  }
}

class DoneSheet extends StatelessWidget {
  const DoneSheet(this.app, this.receipt, {super.key});

  final CourierController app;
  final Receipt receipt;

  @override
  Widget build(BuildContext context) {
    final t = Texts.of(context);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SheetHeader(t('app.doneTitle'), status: receipt.label),
        SheetTitle(t('app.thanks', {'name': receipt.courier})),
        Text('${t('order.customer')}: ${receipt.customer}'),
        if (receipt.receivedBy.isNotEmpty)
          Text('${t('receipt.receivedBy')}: ${receipt.receivedBy}'),
        const SizedBox(height: 8),
        Text(t('app.doneNote')),
        const SizedBox(height: 12),
        FilledButton(
          key: const Key('next'),
          onPressed: app.next,
          child: Text(t('app.backHome')),
        ),
      ],
    );
  }
}
