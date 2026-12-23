import 'dart:async';

import 'package:flutter/material.dart';

import '../app_scope.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../print/saved_printer.dart';
import '../print/zebra_net.dart';
import '../widgets/common.dart';

Future<void> openPrinterScreen(BuildContext context) =>
    Navigator.of(context)
        .push(MaterialPageRoute<void>(builder: (_) => const PrinterScreen()));

/// Finds the label printer on the Wi-Fi, or takes its address, and keeps it on this phone.
class PrinterScreen extends StatefulWidget {
  const PrinterScreen({super.key});

  @override
  State<PrinterScreen> createState() => _PrinterScreenState();
}

class _PrinterScreenState extends State<PrinterScreen> {
  final _host = TextEditingController();
  final _port = TextEditingController(text: '$printerPort');
  StreamSubscription<ScanProgress>? _scan;
  ScanProgress? _progress;
  bool _searching = false;

  /// Message of the last search or test, and whether it is a failure.
  (String, bool)? _result;
  bool _testing = false;

  @override
  void dispose() {
    _scan?.cancel();
    _host.dispose();
    _port.dispose();
    super.dispose();
  }

  Future<void> _search() async {
    final net = AppScope.of(context).zebra;
    final t = AppStrings.of(context);
    setState(() {
      _searching = true;
      _progress = null;
      _result = null;
    });
    final hosts = await net.localHosts().catchError((Object _) => <String>[]);
    if (!mounted || !_searching) return;
    if (hosts.isEmpty) {
      setState(() {
        _searching = false;
        _result = (t('printer.noWifi'), true);
      });
      return;
    }
    _scan = net
        .scan(hosts)
        .listen(
          (progress) => setState(() => _progress = progress),
          onDone: () => setState(() {
            _searching = false;
            if (_progress?.found.isEmpty ?? true) {
              _result = (t('printer.none'), true);
            }
          }),
        );
  }

  void _cancel() {
    unawaited(_scan?.cancel());
    setState(() => _searching = false);
  }

  Future<void> _save(SavedPrinter printer) async {
    await AppScope.of(context).settings.setPrinter(printer);
    if (mounted) setState(() {});
  }

  Future<void> _choose(FoundPrinter found) async {
    unawaited(_scan?.cancel());
    setState(() {
      _searching = false;
      _progress = null;
    });
    await _save(
      SavedPrinter(host: found.host, port: found.port, model: found.model),
    );
  }

  Future<void> _test() async {
    final net = AppScope.of(context).zebra;
    final t = AppStrings.of(context);
    final host = _host.text.trim();
    final port = int.tryParse(_port.text.trim()) ?? 0;
    if (!RegExp(r'^(\d{1,3}\.){3}\d{1,3}$').hasMatch(host) ||
        port < 1 ||
        port > 65535) {
      setState(() => _result = (t('printer.invalid'), true));
      return;
    }
    setState(() {
      _testing = true;
      _result = null;
    });
    try {
      final model = await net.identify(host, port);
      if (!mounted) return;
      await _save(SavedPrinter(host: host, port: port, model: model));
      _result = (
        model == null
            ? t('printer.connectedUnknown')
            : t('printer.connected', {'model': model}),
        false,
      );
    } on Exception {
      _result = (t('printer.unreachable'), true);
    }
    if (mounted) setState(() => _testing = false);
  }

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    final palette = context.palette;
    final saved = AppScope.of(context).settings.printer;
    final progress = _progress;
    final result = _result;
    return Scaffold(
      appBar: AppBar(title: Text(t('printer.title'))),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(14, 12, 14, 28),
        children: [
          if (saved != null) ...[
            SheetPanel(
              key: const Key('savedPrinter'),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Eyebrow(t('printer.saved')),
                  const SizedBox(height: 4),
                  Text(
                    saved.name,
                    style: AppText.displayStyle(context, size: 18),
                  ),
                  Text(
                    '${saved.host}:${saved.port}',
                    style: AppText.monoStyle(
                      context,
                      size: 12,
                      color: palette.soft,
                    ),
                  ),
                ],
              ),
            ),
            const SizedBox(height: 12),
          ],
          if (_searching) ...[
            LinearProgressIndicator(
              value: progress == null ? null : progress.done / progress.total,
            ),
            const SizedBox(height: 8),
            Text(
              t('printer.searching', {
                'done': progress?.done ?? 0,
                'total': progress?.total ?? 254,
              }),
              style: AppText.bodyStyle(context, size: 12, color: palette.soft),
            ),
            const SizedBox(height: 8),
            OutlinedButton(
              key: const Key('cancelSearch'),
              onPressed: _cancel,
              child: Text(t('common.cancel')),
            ),
          ] else
            FilledButton.icon(
              key: const Key('searchPrinter'),
              onPressed: _search,
              icon: const Icon(Icons.search, size: 20),
              label: Text(t('printer.search')),
            ),
          for (final found in progress?.found ?? const <FoundPrinter>[])
            Padding(
              padding: const EdgeInsets.only(top: 8),
              child: OutlinedButton.icon(
                key: Key('found-${found.host}'),
                onPressed: () => _choose(found),
                icon: const Icon(Icons.print_outlined, size: 20),
                label: Text(
                  '${found.model ?? t('printer.unknown')} · ${found.host}',
                ),
              ),
            ),
          if (result != null)
            Padding(
              padding: const EdgeInsets.only(top: 10),
              child: Text(
                result.$1,
                key: const Key('printerResult'),
                style: AppText.bodyStyle(
                  context,
                  size: 13,
                  color: result.$2 ? palette.danger : palette.soft,
                ),
              ),
            ),
          const SizedBox(height: 8),
          ExpansionTile(
            key: const Key('printerAdvanced'),
            tilePadding: EdgeInsets.zero,
            childrenPadding: const EdgeInsets.only(top: 8),
            shape: const Border(),
            title: Text(
              t('printer.advanced'),
              style: AppText.bodyStyle(
                context,
                size: 14,
                weight: FontWeight.w600,
              ),
            ),
            children: [
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      key: const Key('printerHost'),
                      controller: _host,
                      keyboardType: const TextInputType.numberWithOptions(
                        decimal: true,
                      ),
                      decoration: InputDecoration(
                        labelText: t('printer.ip'),
                        hintText: '192.168.0.50',
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  SizedBox(
                    width: 96,
                    child: TextField(
                      key: const Key('printerPort'),
                      controller: _port,
                      keyboardType: TextInputType.number,
                      decoration: InputDecoration(labelText: t('printer.port')),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              SizedBox(
                width: double.infinity,
                child: OutlinedButton(
                  key: const Key('testPrinter'),
                  onPressed: _testing ? null : _test,
                  child: Text(
                    _testing ? t('printer.testing') : t('printer.test'),
                  ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
