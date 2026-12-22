import 'package:flutter/foundation.dart';
import 'package:flutter/widgets.dart';

import 'strings_en.dart';
import 'strings_es.dart';
import 'strings_pt.dart';

/// App languages: EN is the default, pt-BR and es follow the selector.
const List<Locale> supportedLocales = [
  Locale('en'),
  Locale('pt', 'BR'),
  Locale('es'),
];

const Map<String, String> languageNames = {
  'en': 'English',
  'pt': 'Português (Brasil)',
  'es': 'Español',
};

Map<String, String> dictionaryFor(String languageCode) => switch (languageCode) {
  'pt' => stringsPt,
  'es' => stringsEs,
  _ => stringsEn,
};

class AppStrings {
  const AppStrings(this.language);

  final String language;

  static AppStrings of(BuildContext context) {
    final code = Localizations.localeOf(context).languageCode;
    return AppStrings(dictionaryFor(code).containsKey('appName') ? code : 'en');
  }

  String call(String key, [Map<String, Object> vars = const {}]) {
    var text = dictionaryFor(language)[key] ?? stringsEn[key] ?? key;
    for (final entry in vars.entries) {
      text = text.replaceAll('{${entry.key}}', '${entry.value}');
    }
    return text;
  }

  String errorText(String? code) {
    final key = 'error.${code ?? 'unexpected'}';
    return dictionaryFor(language).containsKey(key) ? call(key) : call('error.unexpected');
  }
}

class AppStringsDelegate extends LocalizationsDelegate<AppStrings> {
  const AppStringsDelegate();

  @override
  bool isSupported(Locale locale) => const ['en', 'pt', 'es'].contains(locale.languageCode);

  @override
  Future<AppStrings> load(Locale locale) => SynchronousFuture(AppStrings(locale.languageCode));

  @override
  bool shouldReload(AppStringsDelegate old) => false;
}
