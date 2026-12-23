import 'package:shared_preferences/shared_preferences.dart';

import '../core/config.dart';
import '../models/models.dart';
import '../print/saved_printer.dart';

/// User preferences: theme, language, server URL and consent record.
class PrefsStore {
  PrefsStore(this._prefs);

  static Future<PrefsStore> open() async => PrefsStore(await SharedPreferences.getInstance());

  final SharedPreferences _prefs;

  static const _themeKey = 'rotanow.theme';
  static const _languageKey = 'rotanow.language';
  static const _serverKey = 'rotanow.server';
  static const _consentVersionKey = 'rotanow.consent_version';
  static const _consentedAtKey = 'rotanow.consented_at';
  static const _lastAckPlanKey = 'rotanow.last_ack_plan';

  ThemeChoice get theme {
    final raw = _prefs.getString(_themeKey);
    return switch (raw) {
      'light' => ThemeChoice.light,
      'dark' => ThemeChoice.dark,
      _ => ThemeChoice.system,
    };
  }

  Future<void> setTheme(ThemeChoice choice) => _prefs.setString(_themeKey, choice.name);

  String get language {
    final raw = _prefs.getString(_languageKey);
    return const {'en', 'pt', 'es'}.contains(raw) ? raw! : 'en';
  }

  Future<void> setLanguage(String language) => _prefs.setString(_languageKey, language);

  String get serverUrl => _prefs.getString(_serverKey) ?? defaultServerUrl;

  Future<void> setServerUrl(String url) => _prefs.setString(_serverKey, url);

  String get consentVersion => _prefs.getString(_consentVersionKey) ?? '';

  int? get consentedAt => _prefs.getInt(_consentedAtKey);

  Future<void> recordConsent(String version, int at) async {
    await _prefs.setString(_consentVersionKey, version);
    await _prefs.setInt(_consentedAtKey, at);
  }

  static const _lastAckPlanAssignedKey = 'rotanow.last_ack_plan_assigned';

  String? get lastAckPlanId => _prefs.getString(_lastAckPlanKey);

  int? get lastAckPlanAssignedAt => _prefs.getInt(_lastAckPlanAssignedKey);

  Future<void> setLastAckPlan(String id, int? assignedAt) async {
    await _prefs.setString(_lastAckPlanKey, id);
    if (assignedAt == null) {
      await _prefs.remove(_lastAckPlanAssignedKey);
    } else {
      await _prefs.setInt(_lastAckPlanAssignedKey, assignedAt);
    }
  }

  static const _printerKey = 'rotanow.printer';

  SavedPrinter? get printer => SavedPrinter.decode(_prefs.getString(_printerKey));

  Future<void> setPrinter(SavedPrinter printer) =>
      _prefs.setString(_printerKey, printer.encode());

  static const _alertsAskedKey = 'rotanow.alerts_asked';

  bool get alertsAsked => _prefs.getBool(_alertsAskedKey) ?? false;

  Future<void> setAlertsAsked() => _prefs.setBool(_alertsAskedKey, true);

  static const _floatingAskedKey = 'rotanow.floating_asked';

  bool get floatingAsked => _prefs.getBool(_floatingAskedKey) ?? false;

  Future<void> setFloatingAsked() => _prefs.setBool(_floatingAskedKey, true);

  static const _onboardedKey = 'rotanow.onboarded';

  bool get onboarded => _prefs.getBool(_onboardedKey) ?? false;

  Future<void> setOnboarded() => _prefs.setBool(_onboardedKey, true);

  /// True once the driver picked a language in the app.
  bool get languageChosen => _prefs.containsKey(_languageKey);

  static const _pendingOfflineKey = 'rotanow.pending_offline';

  /// Companies that still have to be told this driver went offline.
  List<String> get pendingOffline => _prefs.getStringList(_pendingOfflineKey) ?? const [];

  Future<void> setPendingOffline(String id, {required bool pending}) => _prefs.setStringList(
    _pendingOfflineKey,
    [...pendingOffline.where((item) => item != id), if (pending) id],
  );

  Future<void> clearConsent() async {
    await _prefs.remove(_consentVersionKey);
    await _prefs.remove(_consentedAtKey);
  }

  AppPreferences snapshot() => AppPreferences(
    theme: theme,
    language: language,
    serverUrl: serverUrl,
    consentVersion: consentVersion,
    consentedAt: consentedAt,
    lastAckPlanId: lastAckPlanId,
  );
}
