import 'package:flutter/material.dart';
import 'package:flutter_map/flutter_map.dart';
import 'package:flutter_map_vector_tiles/flutter_map_vector_tiles.dart' as vt;
import 'package:flutter_test/flutter_test.dart';
import 'package:rotanow_courier/core/theme.dart';
import 'package:rotanow_courier/models/risk_models.dart';
import 'package:rotanow_courier/widgets/app_map.dart';
import 'package:rotanow_courier/widgets/map_style.dart';

class _BlankTiles extends TileProvider {
  @override
  ImageProvider getImage(TileCoordinates coordinates, TileLayer options) =>
      transparentTile();
}

Map<String, dynamic> _style() => <String, dynamic>{
  'version': 8,
  'layers': [
    <String, dynamic>{
      'id': 'background',
      'type': 'background',
      'paint': <String, dynamic>{},
    },
    <String, dynamic>{
      'id': 'water',
      'type': 'fill',
      'source': 'openmaptiles',
      'source-layer': 'water',
    },
    <String, dynamic>{
      'id': 'highway_primary',
      'type': 'line',
      'source': 'openmaptiles',
      'source-layer': 'transportation',
      'paint': <String, dynamic>{'line-width': 2},
    },
  ],
};

vt.Style _loaded() => vt.Style(
  theme: vt.ThemeReader().read(_style()),
  providers: vt.TileProviders({
    MapStyles.streetSource: vt.MemoryVectorTileProvider(tiles: const {}),
  }),
);

Future<void> _pump(WidgetTester tester, CourierMap map) async {
  await tester.pumpWidget(
    MaterialApp(theme: buildAppTheme(dark: false), home: map),
  );
  await tester.pump(const Duration(milliseconds: 100));
}

void main() {
  setUp(() => MapStyles.report(true));

  testWidgets('draws the vector style, with its attribution', (tester) async {
    await _pump(
      tester,
      CourierMap(styleLoader: ({required bool dark}) async => _loaded()),
    );
    expect(find.byType(vt.VectorTileLayer), findsOneWidget);
    expect(find.byType(TileLayer), findsNothing);
    expect(find.text(MapStyles.attribution), findsOneWidget);
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(seconds: 1));
  });

  testWidgets('shows raster tiles when the style cannot be read', (
    tester,
  ) async {
    await _pump(
      tester,
      CourierMap(
        tileProvider: _BlankTiles(),
        styleLoader: ({required bool dark}) async =>
            throw StateError('offline'),
      ),
    );
    expect(find.byType(TileLayer), findsOneWidget);
    expect(find.byType(vt.VectorTileLayer), findsNothing);
    expect(find.text(AppTiles.attribution), findsOneWidget);
  });

  testWidgets('puts raster tiles underneath while vector tiles keep failing', (
    tester,
  ) async {
    await _pump(
      tester,
      CourierMap(
        tileProvider: _BlankTiles(),
        styleLoader: ({required bool dark}) async => _loaded(),
      ),
    );
    for (var i = 0; i < 4; i += 1) {
      MapStyles.report(false);
    }
    await tester.pump();
    expect(find.byType(TileLayer), findsOneWidget);
    expect(find.byType(vt.VectorTileLayer), findsOneWidget);
    MapStyles.report(true);
    await tester.pump();
    expect(find.byType(TileLayer), findsNothing);
    await tester.pumpWidget(const SizedBox());
    await tester.pump(const Duration(seconds: 1));
  });

  testWidgets('draws a district with no alert faintly', (tester) async {
    final zones = [
      for (final band in ['free', 'attention'])
        RiskZone.fromJson({
          'id': band,
          'band': band,
          'score': band == 'free' ? 0.2 : 0.4,
          'geometry': {
            'coordinates': [
              [
                [
                  [-43.5, -22.8],
                  [-43.4, -22.8],
                  [-43.4, -22.7],
                  [-43.5, -22.8],
                ],
              ],
            ],
          },
        }),
    ];
    await _pump(tester, CourierMap(enableTiles: false, zones: zones));
    final drawn = tester
        .widget<PolygonLayer<Object>>(find.byType(PolygonLayer<Object>))
        .polygons;
    expect(drawn, hasLength(2));
    expect(drawn.first.color!.a, lessThan(drawn.last.color!.a));
  });

  test('tints the styles like the web map', () {
    final light = tintMapStyle(_style(), dark: false);
    final dark = tintMapStyle(_style(), dark: true);
    Map<String, dynamic> paint(Map<String, dynamic> style, int layer) =>
        (style['layers'] as List<dynamic>)[layer]['paint']
            as Map<String, dynamic>;
    expect(paint(light, 0)['background-color'], '#f1f1ec');
    expect(paint(light, 1)['fill-color'], '#c9dde3');
    expect(paint(dark, 2), {'line-width': 2, 'line-color': '#3a4a60'});
    expect(light['name'], isNot(dark['name']));
  });
}
