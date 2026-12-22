import 'package:flutter/widgets.dart';

import 'strings.dart';

/// EN is the default; Portuguese and Spanish follow the phone language.
const supportedLocales = [Locale('en'), Locale('pt'), Locale('es')];

class Texts {
  const Texts(this.language);

  final String language;

  static Texts of(BuildContext context) {
    final code = Localizations.localeOf(context).languageCode;
    return Texts(dictionaries.containsKey(code) ? code : 'en');
  }

  String call(String key, [Map<String, Object> vars = const {}]) {
    var text = dictionaries[language]![key] ?? dictionaries['en']![key] ?? key;
    for (final entry in vars.entries) {
      text = text.replaceAll('{${entry.key}}', '${entry.value}');
    }
    return text;
  }
}
