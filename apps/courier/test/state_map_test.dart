import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rotanow_courier/core/theme.dart';
import 'package:rotanow_courier/models/models.dart';
import 'package:rotanow_courier/models/risk_sources.dart';
import 'package:rotanow_courier/widgets/app_map.dart';

Future<MapCamera> _camera(WidgetTester tester, CourierMap map) async {
  tester.view.physicalSize = const Size(390 * 3, 844 * 3);
  tester.view.devicePixelRatio = 3;
  addTearDown(tester.view.reset);
  await tester.pumpWidget(MaterialApp(theme: buildAppTheme(dark: false), home: map));
  await tester.runAsync(
    () => Future<void>.delayed(const Duration(milliseconds: 100)),
  );
  await tester.pumpAndSettle();
  return tester
      .widget<FlutterMap>(find.byType(FlutterMap))
      .mapController!
      .camera;
}

void main() {
  testWidgets(
    'a map with nothing to frame shows the whole state and its outline',
    (tester) async {
      final camera = await _camera(
        tester,
        const CourierMap(enableTiles: false),
      );
      expect(camera.zoom, lessThan(8));
      expect(camera.visibleBounds.containsBounds(stateBounds), isTrue);
      expect(find.byType(PolylineLayer<Object>), findsOneWidget);
    },
  );

  testWidgets('a map with stops still frames them', (tester) async {
    final camera = await _camera(
      tester,
      const CourierMap(
        enableTiles: false,
        stops: [
          MapStopMarker(
            key: 'a',
            point: GeoPoint(-22.7161, -43.5553),
            badge: '1',
            kind: MapStopKind.single,
          ),
          MapStopMarker(
            key: 'b',
            point: GeoPoint(-22.7192, -43.5521),
            badge: '2',
            kind: MapStopKind.single,
          ),
        ],
      ),
    );
    expect(camera.zoom, greaterThan(12));
  });

  test('reads that a stop has historical statistics only', () {
    expect(
      RiskSources.fromJson({'historyOnlyStops': true}).historyOnlyStops,
      isTrue,
    );
    expect(RiskSources.fromJson(<String, dynamic>{}).historyOnlyStops, isFalse);
  });
}
