import 'dart:convert';
import 'dart:io';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:image/image.dart' as img;
import 'package:rotanow_courier/app.dart';
import 'package:rotanow_courier/data/location.dart';
import 'package:rotanow_courier/models/models.dart';
import 'package:rotanow_courier/data/photo_source.dart';

import 'fakes.dart';

Future<void> _loadFonts() async {
  Future<void> load(String family, List<String> assets) async {
    final loader = FontLoader(family);
    for (final asset in assets) {
      loader.addFont(rootBundle.load(asset));
    }
    await loader.load();
  }

  await load('PlusJakartaSans', [
    'assets/fonts/PlusJakartaSans-Regular.ttf',
    'assets/fonts/PlusJakartaSans-SemiBold.ttf',
    'assets/fonts/PlusJakartaSans-Bold.ttf',
  ]);
  await load('Inter', [
    'assets/fonts/Inter-Regular.ttf',
    'assets/fonts/Inter-Medium.ttf',
    'assets/fonts/Inter-SemiBold.ttf',
    'assets/fonts/Inter-Bold.ttf',
  ]);
  await load('JetBrainsMono', [
    'assets/fonts/JetBrainsMono-Regular.ttf',
    'assets/fonts/JetBrainsMono-SemiBold.ttf',
    'assets/fonts/JetBrainsMono-Bold.ttf',
  ]);
  final flutterRoot = Platform.environment['FLUTTER_ROOT'];
  if (flutterRoot != null) {
    final file = File('$flutterRoot/bin/cache/artifacts/material_fonts/MaterialIcons-Regular.otf');
    if (file.existsSync()) {
      final loader = FontLoader('MaterialIcons')
        ..addFont(Future.value(ByteData.sublistView(file.readAsBytesSync())));
      await loader.load();
    }
  }
}

Future<Harness> _pump(
  WidgetTester tester, {
  String? token = 'device-token',
  String language = 'en',
}) async {
  tester.view.physicalSize = const Size(390 * 3, 844 * 3);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
  final harness = Harness(token: token);
  await harness.init(language: language);
  await tester.pumpWidget(
    RotaNowApp(
      controller: harness.controller,
      planner: harness.planner,
      settings: harness.settings,
      enableMapTiles: false,
      scannerEnabled: false,
    ),
  );
  await tester.pump();
  await tester.pumpAndSettle();
  return harness;
}

Future<void> _tapKey(WidgetTester tester, Key key) async {
  final finder = find.byKey(key);
  expect(finder, findsOneWidget);
  await tester.ensureVisible(finder);
  await tester.pumpAndSettle();
  await tester.tap(finder);
  await tester.pumpAndSettle();
}

Uint8List _demoPhoto() {
  final file = File('../../src/seed/pod-photo.ts');
  if (file.existsSync()) {
    final match = RegExp(r"export const DEMO_POD_PHOTO =\s*'([^']+)'").firstMatch(file.readAsStringSync());
    if (match != null) {
      try {
        return base64Decode(match.group(1)!);
      } on FormatException {
        // Fall through to the generated sample below.
      }
    }
  }
  final image = img.Image(width: 64, height: 48);
  img.fill(image, color: img.ColorRgb8(196, 170, 132));
  return img.encodeJpg(image, quality: 85);
}

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  testWidgets('renders app screenshots into docs/prints when updating goldens', (tester) async {
    if (!autoUpdateGoldenFiles) return;
    await _loadFonts();

    final pairing = await _pump(tester, token: null);
    expect(find.text('Pair this device'), findsOneWidget);
    await expectLater(
      find.byType(RotaNowApp),
      matchesGoldenFile('../../../docs/prints/app-pairing.png'),
    );
    await tester.pumpWidget(const SizedBox());
    await pairing.dispose();

    final route = await _pump(tester);
    route.backend.planJson = FakeBackend.assignedPlanJson();
    route.live.setConnected(true);
    await route.controller.refresh();
    await tester.pumpAndSettle();
    await expectLater(
      find.byType(RotaNowApp),
      matchesGoldenFile('../../../docs/prints/app-route.png'),
    );
    await tester.pumpWidget(const SizedBox());
    await route.dispose();

    Future<void> print_(String name) => expectLater(
      find.byType(RotaNowApp),
      matchesGoldenFile('../../../docs/prints/$name.png'),
    );

    final detour = await _pump(tester, language: 'pt');
    detour.location.currentFix = const Fix(GeoPoint(-22.9012, -43.2171), 6, 1700000200000);
    await _tapKey(tester, const Key('detourButton'));
    await print_('app-desvio-categorias');
    await _tapKey(tester, const Key('detourCategory-danger'));
    await print_('app-desvio-motivos');
    await tester.pumpWidget(const SizedBox());
    await detour.dispose();

    final risk = await _pump(tester, language: 'pt');
    risk.location.currentFix = const Fix(GeoPoint(-22.9004, -43.2192), 6, 1700000200000);
    risk.backend.planJson = FakeBackend.assignedPlanJson(acknowledgedAt: 1700000000000);
    await risk.controller.refresh();
    await tester.pumpAndSettle();
    // Fixture values, so the screen carries its demonstration notice.
    risk.backend.riskJson = {
      ...FakeBackend.sampleRisk(critical: true),
      'warnings': ['demo_data', 'stop_access_through_risk'],
    };
    await _tapKey(tester, const Key('openRiskRoutes'));
    await print_('app-rotas-risco');
    await tester.pumpWidget(const SizedBox());
    await risk.dispose();

    final scan = await _pump(tester, language: 'pt');
    await _tapKey(tester, const Key('scanLabel'));
    await tester.enterText(find.byKey(const Key('scanManual')), 'RN1-2044-0A1B2C3D');
    await _tapKey(tester, const Key('scanCheck'));
    await print_('app-bipar');
    await tester.pumpWidget(const SizedBox());
    await scan.dispose();

    final pod = await _pump(tester);
    pod.backend.orders = [FakeBackend.sampleOrder(status: 'arrived')];
    await pod.controller.refresh();
    await tester.pumpAndSettle();
    pod.location.emit(-22.9031, -43.2131, accuracy: 5, at: 1700000210000);
    await tester.pumpAndSettle();
    pod.photos.photo = PickedPhoto(_demoPhoto());
    await _tapKey(tester, const Key('nextAction'));
    await tester.enterText(find.byKey(const Key('podPin')), '4271');
    await tester.enterText(find.byKey(const Key('podReceiver')), 'Marina Duarte');
    await _tapKey(tester, const Key('podPhoto'));
    expect(find.byType(Image), findsWidgets);
    await tester.runAsync(() async {
      await Future<void>.delayed(const Duration(milliseconds: 250));
    });
    await tester.pumpAndSettle();
    final pad = find.byKey(const Key('signaturePad'));
    await tester.ensureVisible(pad);
    await tester.pumpAndSettle();
    final gesture = await tester.startGesture(tester.getCenter(pad));
    await gesture.moveBy(const Offset(40, 10));
    await gesture.moveBy(const Offset(50, -20));
    await gesture.up();
    await tester.pumpAndSettle();
    await expectLater(
      find.byType(RotaNowApp),
      matchesGoldenFile('../../../docs/prints/app-pod.png'),
    );
    await tester.pumpWidget(const SizedBox());
    await pod.dispose();

    final companies = await _pump(tester, language: 'pt');
    await companies.controller.pairDevice('SUL20261', consent: true);
    await tester.pumpAndSettle();
    await _tapKey(tester, const Key('companySwitcher'));
    await print_('app-empresas');
    await tester.pumpWidget(const SizedBox());
    await companies.dispose();

    final waiting = await _pump(tester, language: 'pt');
    waiting.backend.standing['device-token'] = 'pending_approval';
    await waiting.controller.refresh();
    await tester.pumpAndSettle();
    await print_('app-aguardando');
    await tester.pumpWidget(const SizedBox());
    await waiting.dispose();

    final change = await _pump(tester, language: 'pt');
    change.backend.proposalJson = FakeBackend.routeProposalJson();
    await change.controller.refresh();
    await tester.pumpAndSettle();
    await print_('app-proposta');
    await _tapKey(tester, const Key('declineProposal'));
    await _tapKey(tester, const Key('reason-no_capacity'));
    await print_('app-proposta-recusa');
    await tester.pumpWidget(const SizedBox());
    await change.dispose();

    final account = await _pump(tester);
    await _tapKey(tester, const Key('navAccount'));
    expect(find.text('Account'), findsWidgets);
    await expectLater(
      find.byType(RotaNowApp),
      matchesGoldenFile('../../../docs/prints/app-account.png'),
    );
    await tester.pumpWidget(const SizedBox());
    await account.dispose();
  });
}
