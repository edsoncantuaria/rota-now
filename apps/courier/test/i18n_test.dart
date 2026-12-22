import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:rotanow_courier/core/i18n.dart';

void main() {
  test('EN, pt-BR and es dictionaries have the same keys and no empty values', () {
    final en = dictionaryFor('en');
    final pt = dictionaryFor('pt');
    final es = dictionaryFor('es');
    expect(en.length, greaterThan(180));
    expect(pt.keys.toSet(), en.keys.toSet());
    expect(es.keys.toSet(), en.keys.toSet());
    for (final map in [en, pt, es]) {
      for (final entry in map.entries) {
        expect(entry.value.trim(), isNotEmpty, reason: 'empty ${entry.key}');
      }
    }
    expect(languageNames.keys.toSet(), {'en', 'pt', 'es'});
    expect(supportedLocales.map((l) => l.languageCode).toSet(), {'en', 'pt', 'es'});
    expect(en['appName'], 'RotaNow Courier');
    expect(pt['tab.route'], isNotNull);
    expect(es['tab.route'], isNotNull);
  });

  test('interpolation, fallback and error lookup work per language', () {
    final pt = AppStrings('pt');
    expect(pt('sync.pending', {'n': 3}), '3 pendentes');
    final en = AppStrings('en');
    expect(en('planner.wait', {'min': 4}), 'waits 4 min');
    expect(en.errorText('wrong_pin'), contains('Wrong PIN'));
    expect(en.errorText('not_a_real_code'), en('error.unexpected'));
    final es = AppStrings('es');
    expect(es('route.stopCount', {'n': 2}), '2 paradas');
    expect(es.errorText('geocode_failed'), contains('búsqueda'));
  });

  test('copy avoids first-person voice across all languages', () {
    final banned = RegExp(
      r'\b(i|we|our|my|me|eu|nós|meu|minha|nosso|nossa|yo|nosotros|nuestra|nuestro|mi|mis)\b',
      caseSensitive: false,
    );
    for (final language in ['en', 'pt', 'es']) {
      final map = dictionaryFor(language);
      for (final entry in map.entries) {
        // 'mi' appears inside "min" placeholders and must not trigger.
        final cleaned = entry.value
            .replaceAll(RegExp(r'\{[^}]+\}'), '')
            .replaceAll(' min', '');
        expect(
          banned.hasMatch(cleaned),
          isFalse,
          reason: 'first person in ${entry.key} ($language): ${entry.value}',
        );
      }
    }
  });

  test('no TODO, FIXME or lorem ipsum markers remain in the app sources', () {
    final files = Directory('lib')
        .listSync(recursive: true)
        .whereType<File>()
        .where((f) => f.path.endsWith('.dart'));
    for (final file in files) {
      final content = file.readAsStringSync();
      expect(content.contains('TODO'), isFalse, reason: file.path);
      expect(content.contains('FIXME'), isFalse, reason: file.path);
      expect(content.toLowerCase().contains('lorem ipsum'), isFalse, reason: file.path);
    }
  });
}
