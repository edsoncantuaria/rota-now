import 'dart:async';
import 'dart:io';

import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../data/api.dart';
import '../print/a4_label.dart';
import '../print/saved_printer.dart';
import 'printer_screen.dart';

Future<void> openLabelPrint(BuildContext context, String orderId) =>
    Navigator.of(context).push(
      MaterialPageRoute<void>(
        builder: (_) => LabelPrintScreen(orderId: orderId),
      ),
    );

enum _Job { idle, sending, sent, failed }

/// Prints the label of one assigned load: on the saved Zebra, or on A4 through the system.
class LabelPrintScreen extends StatefulWidget {
  const LabelPrintScreen({super.key, required this.orderId});

  final String orderId;

  @override
  State<LabelPrintScreen> createState() => _LabelPrintScreenState();
}

class _LabelPrintScreenState extends State<LabelPrintScreen> {
  String _size = '100x150';
  _Job _job = _Job.idle;
  String _problem = '';

  Future<Map<String, dynamic>> _label() {
    final scope = AppScope.of(context);
    final language = scope.settings.language;
    return scope.controller.api.label(
      widget.orderId,
      size: _size,
      language: language == 'pt' ? 'pt-BR' : language,
    );
  }

  Future<void> _run(Future<bool> Function() job) async {
    final t = AppStrings.of(context);
    setState(() => _job = _Job.sending);
    var next = _Job.failed;
    var problem = '';
    try {
      next = await job() ? _Job.sent : _Job.idle;
    } on ApiException catch (error) {
      problem = error.offline ? t('print.offline') : t.errorText(error.code);
    } on SocketException {
      problem = t('printer.unreachable');
    } on TimeoutException {
      problem = t('printer.unreachable');
    } on Exception {
      problem = t('error.unexpected');
    }
    if (!mounted) return;
    setState(() {
      _job = next;
      _problem = problem;
    });
  }

  Future<void> _onZebra(SavedPrinter printer) {
    final net = AppScope.of(context).zebra;
    return _run(() async {
      final label = await _label();
      await net.send(printer.host, printer.port, label['zpl'] as String);
      return true;
    });
  }

  Future<void> _onA4() {
    final print = AppScope.of(context).systemPrint;
    return _run(() async {
      final label = await _label();
      await print(await buildA4Label(label), '${label['orderLabel']}');
      return false;
    });
  }

  Future<void> _configure() async {
    await openPrinterScreen(context);
    if (mounted) setState(() => _job = _Job.idle);
  }

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    final palette = context.palette;
    final printer = AppScope.of(context).settings.printer;
    final busy = _job == _Job.sending;
    return Scaffold(
      appBar: AppBar(title: Text(t('print.title'))),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 28),
        children: [
          Wrap(
            spacing: 6,
            children: [
              for (final size in const ['100x150', '100x50'])
                ChoiceChip(
                  key: Key('size-$size'),
                  label: Text('${size.replaceFirst('x', ' × ')} mm'),
                  selected: _size == size,
                  onSelected: busy
                      ? null
                      : (_) => setState(() {
                          _size = size;
                          _job = _Job.idle;
                        }),
                ),
            ],
          ),
          const SizedBox(height: 14),
          if (printer == null) ...[
            Text(
              t('print.noPrinter'),
              style: AppText.bodyStyle(context, size: 13, color: palette.soft),
            ),
            const SizedBox(height: 8),
            FilledButton.icon(
              key: const Key('setupPrinter'),
              onPressed: _configure,
              icon: const Icon(Icons.search, size: 20),
              label: Text(t('print.setup')),
            ),
          ] else ...[
            FilledButton.icon(
              key: const Key('printZebra'),
              onPressed: busy ? null : () => _onZebra(printer),
              icon: const Icon(Icons.print, size: 20),
              label: Text(
                _job == _Job.failed
                    ? t('common.retry')
                    : t('print.on', {'name': printer.name}),
              ),
            ),
            TextButton(
              key: const Key('changePrinter'),
              onPressed: busy ? null : _configure,
              child: Text(t('print.change')),
            ),
          ],
          const SizedBox(height: 8),
          if (_job != _Job.idle)
            Padding(
              padding: const EdgeInsets.only(bottom: 8),
              child: Text(
                switch (_job) {
                  _Job.sending => t('print.sending'),
                  _Job.sent => t('print.sent'),
                  _ => _problem,
                },
                key: const Key('printStatus'),
                style: AppText.bodyStyle(
                  context,
                  size: 13,
                  color: _job == _Job.failed ? palette.danger : palette.soft,
                ),
              ),
            ),
          OutlinedButton.icon(
            key: const Key('printA4'),
            onPressed: busy ? null : _onA4,
            icon: const Icon(Icons.description_outlined, size: 20),
            label: Text(t('print.a4')),
          ),
          const SizedBox(height: 4),
          Text(
            t('print.a4Hint'),
            style: AppText.bodyStyle(context, size: 12, color: palette.soft),
          ),
        ],
      ),
    );
  }
}
