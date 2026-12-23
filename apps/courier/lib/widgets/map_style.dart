/// The OpenFreeMap styles the web map uses, drawn here as vector tiles: no key, same look.
library;

import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_map_vector_tiles/flutter_map_vector_tiles.dart' as vt;
import 'package:http/http.dart' as http;

/// Loads the style of one theme; replaced by tests.
typedef MapStyleLoader = Future<vt.Style> Function({required bool dark});

abstract final class MapStyles {
  static const lightUrl = 'https://tiles.openfreemap.org/styles/positron';
  static const darkUrl = 'https://tiles.openfreemap.org/styles/dark';
  static const attribution = 'OpenFreeMap © OpenMapTiles © OpenStreetMap';

  /// The source of the streets in both styles; without it there is no map to show.
  static const streetSource = 'openmaptiles';

  /// Tile errors in a row before the raster map is put underneath.
  static const _failureLimit = 4;

  static const _userAgent = 'br.com.edsondev.rotanow_courier';

  static final Map<bool, Future<vt.Style>> _styles = {};
  static int _failures = 0;

  /// True while the vector tiles keep failing.
  static final ValueNotifier<bool> tilesFailing = ValueNotifier(false);

  /// One style per theme for the whole app; a failed load is tried again by the next map.
  static Future<vt.Style> load({required bool dark}) {
    final cached = _styles[dark];
    if (cached != null) return cached;
    final loading = _read(dark);
    _styles[dark] = loading;
    loading.then<void>(
      (_) {},
      onError: (Object _) {
        _styles.remove(dark);
      },
    );
    return loading;
  }

  static Future<vt.Style> _read(bool dark) async {
    final url = dark ? darkUrl : lightUrl;
    final style = await vt.StyleReader(
      uri: url,
      headers: const {'user-agent': _userAgent},
      // Lives as long as the style: glyphs and refreshes go through it.
      httpClient: _TintingClient(Uri.parse(url), dark),
    ).read().timeout(const Duration(seconds: 20));
    final streets = style.providers[streetSource];
    if (streets == null) {
      style.dispose();
      throw StateError('map style without streets');
    }
    return vt.Style(
      theme: style.theme,
      providers: vt.TileProviders({
        ...style.providers.providers,
        streetSource: _WatchedProvider(streets, report),
      }, promoteIds: style.providers.promoteIds),
      rasterSources: style.rasterSources,
      sprites: style.sprites,
      glyphs: style.glyphs,
    );
  }

  @visibleForTesting
  static void report(bool loaded) {
    _failures = loaded ? 0 : _failures + 1;
    tilesFailing.value = _failures >= _failureLimit;
  }
}

/// Shifts the stock styles toward the product paper and ink, as web/src/map/style.ts does.
Map<String, dynamic> tintMapStyle(
  Map<String, dynamic> style, {
  required bool dark,
}) {
  final paints = dark
      ? const {
          'background': ('background-color', '#0d1218'),
          'water': ('fill-color', '#152535'),
        }
      : const {
          'background': ('background-color', '#f1f1ec'),
          'water': ('fill-color', '#c9dde3'),
          'park': ('fill-color', '#dfe8da'),
        };
  final major = RegExp('motorway|major|trunk|primary');
  for (final layer
      in (style['layers'] as List<dynamic>).cast<Map<String, dynamic>>()) {
    final id = '${layer['id']}';
    var change = paints[id];
    // The stock dark style hides streets; a driver has to read them.
    if (dark &&
        layer['type'] == 'line' &&
        layer['source-layer'] == 'transportation') {
      change = ('line-color', major.hasMatch(id) ? '#3a4a60' : '#253141');
    }
    if (change == null) continue;
    layer['paint'] = {
      ...?layer['paint'] as Map<String, dynamic>?,
      change.$1: change.$2,
    };
  }
  // The finished-tile cache is keyed by the theme name.
  style['name'] = 'rotanow-${dark ? 'dark' : 'light'}';
  return style;
}

/// Tints the style document on its way in; everything else passes through.
class _TintingClient extends http.BaseClient {
  _TintingClient(this.styleUrl, this.dark);

  final Uri styleUrl;
  final bool dark;
  final http.Client _inner = http.Client();

  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) async {
    final response = await _inner.send(request);
    if (request.url != styleUrl || response.statusCode != 200) return response;
    final style = jsonDecode(
      await response.stream.bytesToString(),
    ) as Map<String, dynamic>;
    final body = utf8.encode(jsonEncode(tintMapStyle(style, dark: dark)));
    return http.StreamedResponse(
      Stream.value(body),
      200,
      contentLength: body.length,
      headers: {'content-type': 'application/json'},
    );
  }

  @override
  void close() => _inner.close();
}

class _WatchedProvider extends vt.VectorTileProvider {
  _WatchedProvider(this.inner, this.onResult);

  final vt.VectorTileProvider inner;
  final void Function(bool loaded) onResult;

  @override
  int get maximumZoom => inner.maximumZoom;

  @override
  int get minimumZoom => inner.minimumZoom;

  @override
  String get cacheKey => inner.cacheKey;

  @override
  bool get cacheBytesToDisk => inner.cacheBytesToDisk;

  @override
  Future<vt.TileResponse> load(
    vt.TileKey tile, {
    vt.CancellationToken? cancellation,
  }) async {
    final response = await inner.load(tile, cancellation: cancellation);
    if (response is vt.TileResponseData) onResult(true);
    if (response is vt.TileResponseError) onResult(false);
    return response;
  }

  @override
  void dispose() => inner.dispose();
}
