import 'package:flutter/material.dart';

import '../data/prefs.dart';
import '../models/models.dart';
import '../print/saved_printer.dart';

/// Theme and language selection persisted across launches.
class AppSettingsController extends ChangeNotifier {
  AppSettingsController(this.prefs)
    : _theme = prefs.theme,
      _language = prefs.language;

  final PrefsStore prefs;
  ThemeChoice _theme;
  String _language;

  ThemeChoice get theme => _theme;

  String get language => _language;

  ThemeMode get themeMode => switch (_theme) {
    ThemeChoice.light => ThemeMode.light,
    ThemeChoice.dark => ThemeMode.dark,
    ThemeChoice.system => ThemeMode.system,
  };

  Locale get locale => _language == 'pt'
      ? const Locale('pt', 'BR')
      : Locale(_language == 'es' ? 'es' : 'en');

  SavedPrinter? get printer => prefs.printer;

  Future<void> setPrinter(SavedPrinter printer) async {
    await prefs.setPrinter(printer);
    notifyListeners();
  }

  Future<void> setTheme(ThemeChoice choice) async {
    _theme = choice;
    await prefs.setTheme(choice);
    notifyListeners();
  }

  Future<void> setLanguage(String language) async {
    if (!const {'en', 'pt', 'es'}.contains(language)) return;
    _language = language;
    await prefs.setLanguage(language);
    notifyListeners();
  }
}
