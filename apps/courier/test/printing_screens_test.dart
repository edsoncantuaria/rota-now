import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rotanow_courier/app.dart';
import 'package:rotanow_courier/print/a4_label.dart';
import 'package:rotanow_courier/print/saved_printer.dart';
import 'package:rotanow_courier/print/zebra_net.dart';

import 'fakes.dart';

class _FakeNet extends ZebraNet {
  _FakeNet({this.found = const [], this.reachable = true});

  final List<FoundPrinter> found;
  bool reachable;
  final List<String> jobs = [];

  @override
  Future<List<String>> localHosts() async => ['192.168.0.7'];

  @override
  Stream<ScanProgress> scan(
    List<String> hosts, {
    int port = printerPort,
    int batch = 32,
  }) => Stream.value(ScanProgress(1, 1, found));

  @override
  Future<String?> identify(String host, int port, {Duration? timeout}) async {
    if (!reachable) throw const SocketException('unreachable');
    return 'ZD421';
  }

  @override
  Future<void> send(String host, int port, String zpl) async {
    if (!reachable) throw const SocketException('unreachable');
    jobs.add('$host:$port $zpl');
  }
}

const _zd = SavedPrinter(host: '192.168.0.7', port: 9100, model: 'ZD421');

Future<void> _loadFonts() async {
  Future<void> load(String family, List<String> files) async {
    final loader = FontLoader(family);
    for (final file in files) {
      loader.addFont(rootBundle.load('assets/fonts/$file.ttf'));
    }
    await loader.load();
  }

  await load('Inter', ['Inter-Regular', 'Inter-SemiBold', 'Inter-Bold']);
  await load('PlusJakartaSans', [
    'PlusJakartaSans-SemiBold',
    'PlusJakartaSans-Bold',
  ]);
  await load('JetBrainsMono', ['JetBrainsMono-Regular', 'JetBrainsMono-Bold']);
  final icons = File(
    '${Platform.environment['FLUTTER_ROOT']}/bin/cache/artifacts/material_fonts/MaterialIcons-Regular.otf',
  );
  if (icons.existsSync()) {
    await (FontLoader(
          'MaterialIcons',
        )..addFont(Future.value(ByteData.sublistView(icons.readAsBytesSync()))))
        .load();
  }
}

Future<void> _tap(WidgetTester tester, String key) async {
  final finder = find.byKey(Key(key));
  await tester.ensureVisible(finder);
  await tester.pumpAndSettle();
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

/// The app with a fake printer network and a fake system print dialog.
Future<(Harness, List<String>)> _pump(
  WidgetTester tester,
  _FakeNet net, {
  String language = 'en',
  SavedPrinter? printer,
}) async {
  tester.view.physicalSize = const Size(390 * 3, 844 * 3);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
  final harness = Harness();
  await harness.init(language: language);
  if (printer != null) await harness.settings.setPrinter(printer);
  final printed = <String>[];
  await tester.pumpWidget(
    RotaNowApp(
      controller: harness.controller,
      planner: harness.planner,
      settings: harness.settings,
      enableMapTiles: false,
      scannerEnabled: false,
      zebra: net,
      systemPrint: (pdf, name) async {
        printed.add('$name ${String.fromCharCodes(pdf.take(4))}');
        return true;
      },
    ),
  );
  await tester.pumpAndSettle();
  return (harness, printed);
}

Future<void> _openPrinter(WidgetTester tester) async {
  await _tap(tester, 'navAccount');
  await _tap(tester, 'openPrinter');
}

/// From the route tab: the load sheet, then its print action.
Future<void> _openPrint(WidgetTester tester) async {
  await _tap(tester, 'orderDetails');
  await _tap(tester, 'sheetPrintLabel');
}

Future<void> _done(WidgetTester tester, Harness harness) async {
  await tester.pumpWidget(const SizedBox());
  await harness.dispose();
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('searches the network and keeps the printer that was tapped', (
    tester,
  ) async {
    final net = _FakeNet(
      found: const [FoundPrinter('192.168.0.7', model: 'ZD421')],
    );
    final (harness, _) = await _pump(tester, net);
    await _openPrinter(tester);
    expect(find.byKey(const Key('printerHost')), findsNothing);
    await _tap(tester, 'searchPrinter');
    await _tap(tester, 'found-192.168.0.7');
    expect(find.byKey(const Key('savedPrinter')), findsOneWidget);
    expect(harness.settings.printer?.name, 'ZD421');
    await _done(tester, harness);
  });

  testWidgets('says why a search found nothing', (tester) async {
    final (harness, _) = await _pump(tester, _FakeNet());
    await _openPrinter(tester);
    await _tap(tester, 'searchPrinter');
    expect(find.textContaining('No printer answered'), findsOneWidget);
    await _done(tester, harness);
  });

  testWidgets('tests a typed address before saving it', (tester) async {
    final net = _FakeNet(reachable: false);
    final (harness, _) = await _pump(tester, net);
    await _openPrinter(tester);
    await _tap(tester, 'printerAdvanced');
    await tester.enterText(find.byKey(const Key('printerHost')), 'printer');
    await _tap(tester, 'testPrinter');
    expect(find.textContaining('Type an IP'), findsOneWidget);
    await tester.enterText(find.byKey(const Key('printerHost')), '192.168.0.7');
    await _tap(tester, 'testPrinter');
    expect(find.textContaining('did not answer'), findsOneWidget);
    expect(harness.settings.printer, isNull);
    net.reachable = true;
    await _tap(tester, 'testPrinter');
    expect(find.text('Connected to ZD421. Saved.'), findsOneWidget);
    expect(harness.settings.printer?.host, '192.168.0.7');
    await _done(tester, harness);
  });

  testWidgets('prints a load on the saved Zebra, with failure and retry', (
    tester,
  ) async {
    final net = _FakeNet(reachable: false);
    final (harness, _) = await _pump(tester, net, printer: _zd);
    await _openPrint(tester);
    await _tap(tester, 'printZebra');
    expect(find.textContaining('did not answer'), findsOneWidget);
    expect(find.text('Try again'), findsOneWidget);
    net.reachable = true;
    await _tap(tester, 'printZebra');
    expect(find.text('Sent to the printer.'), findsOneWidget);
    expect(net.jobs.single, startsWith('192.168.0.7:9100 ^XA'));
    await _done(tester, harness);
  });

  testWidgets('leads to the setup without a printer and prints on A4', (
    tester,
  ) async {
    final (harness, printed) = await _pump(tester, _FakeNet());
    await _openPrint(tester);
    expect(find.byKey(const Key('printZebra')), findsNothing);
    expect(find.byKey(const Key('setupPrinter')), findsOneWidget);
    await tester.runAsync(() async {
      await tester.tap(find.byKey(const Key('printA4')));
      for (var i = 0; i < 100 && printed.isEmpty; i++) {
        await Future<void>.delayed(const Duration(milliseconds: 50));
        await tester.pump();
      }
    });
    expect(printed.single, 'R-2044 %PDF');
    await _done(tester, harness);
  });

  test('draws every kind of element into the A4 PDF, logo included', () async {
    final label = FakeBackend.sampleLabel();
    // The logo is the one field the fixture company does not have.
    (label['elements'] as List).add({
      'type': 'graphic',
      'x': 340,
      'y': 60,
      'width': 8,
      'height': 2,
      'gfa': '^GFA,2,2,1,F00F',
    });
    final pdf = await buildA4Label(label);
    expect(String.fromCharCodes(pdf.take(4)), '%PDF');
    expect(gfaRuns('^GFA,2,2,1,F00F'), [(0, 0, 4), (4, 1, 4)]);
    expect(gfaRuns('^GFA,9,9,1,FF'), isEmpty);
    final out = Platform.environment['A4_PDF_OUT'];
    if (out != null) await File(out).writeAsBytes(Uint8List.fromList(pdf));
  });

  testWidgets('saves screen pictures when updating goldens', (tester) async {
    if (!autoUpdateGoldenFiles) return;
    await _loadFonts();
    Future<void> picture(String name) => expectLater(
      find.byType(RotaNowApp),
      matchesGoldenFile('../../../capturas-depois/zebra/$name.png'),
    );
    final net = _FakeNet(
      found: const [FoundPrinter('192.168.0.7', model: 'ZD421')],
    );
    final (harness, _) = await _pump(tester, net, language: 'pt');
    await _openPrinter(tester);
    await _tap(tester, 'searchPrinter');
    await _tap(tester, 'printerAdvanced');
    await picture('6-app-impressora');
    await _tap(tester, 'found-192.168.0.7');
    await tester.tap(find.byType(BackButton));
    await tester.pumpAndSettle();
    await _tap(tester, 'navRoute');
    await _openPrint(tester);
    await picture('6b-app-imprimir');
    await _done(tester, harness);
  });
}
