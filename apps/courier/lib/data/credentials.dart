import 'dart:convert';

import 'package:uuid/uuid.dart';

import 'secure_store.dart';

/// One company that credentialed this driver. Each has its own token and local data.
class Credential {
  const Credential({
    required this.id,
    required this.token,
    required this.serverUrl,
    this.business = '',
    this.courierName = '',
  });

  factory Credential.fromJson(Map<String, dynamic> json) => Credential(
    id: json['id'] as String,
    token: json['token'] as String,
    serverUrl: json['serverUrl'] as String,
    business: json['business'] as String? ?? '',
    courierName: json['courierName'] as String? ?? '',
  );

  /// Id of the token kept by app versions that knew a single company.
  static const legacyId = 'legacy';

  /// The driver id the company gave.
  final String id;
  final String token;
  final String serverUrl;
  final String business;
  final String courierName;

  /// Name of the local database of this company; the legacy one keeps the original file.
  String get scope => id == legacyId ? '' : id;

  Credential named(String business, String courierName) => Credential(
    id: id,
    token: token,
    serverUrl: serverUrl,
    business: business,
    courierName: courierName,
  );

  Map<String, dynamic> toJson() => {
    'id': id,
    'token': token,
    'serverUrl': serverUrl,
    'business': business,
    'courierName': courierName,
  };
}

/// The credentials of this installation, the selected one and the installation id.
class CredentialVault {
  CredentialVault(this._secrets);

  static const listKey = 'rotanow.credentials';
  static const selectedKey = 'rotanow.selected';
  static const deviceKey = 'rotanow.device_id';
  static const legacyTokenKey = 'rotanow.device_token';

  final SecretStore _secrets;
  List<Credential> _items = const [];
  String? _selectedId;
  String _deviceId = '';

  List<Credential> get items => _items;

  String get deviceId => _deviceId;

  Credential? get selected {
    for (final item in _items) {
      if (item.id == _selectedId) return item;
    }
    return _items.isEmpty ? null : _items.first;
  }

  Future<void> load(String defaultServer) async {
    var device = await _secrets.get(deviceKey);
    if (device == null) {
      device = const Uuid().v4();
      await _secrets.set(deviceKey, device);
    }
    _deviceId = device;
    final raw = await _secrets.get(listKey);
    if (raw != null) {
      try {
        _items = [
          for (final item in jsonDecode(raw) as List<dynamic>)
            Credential.fromJson(item as Map<String, dynamic>),
        ];
      } on FormatException {
        _items = const [];
      }
    }
    _selectedId = await _secrets.get(selectedKey);
    final legacy = await _secrets.get(legacyTokenKey);
    if (legacy != null) {
      if (_items.isEmpty) {
        await put(
          Credential(id: Credential.legacyId, token: legacy, serverUrl: defaultServer),
        );
      }
      await _secrets.set(legacyTokenKey, null);
    }
  }

  /// Adds or replaces a credential and selects it.
  Future<void> put(Credential credential) async {
    _items = [
      for (final item in _items)
        if (item.id != credential.id) item,
      credential,
    ];
    await _save();
    await select(credential.id);
  }

  /// Updates the names of a credential without changing the selection.
  Future<void> update(Credential credential) async {
    _items = [
      for (final item in _items) item.id == credential.id ? credential : item,
    ];
    await _save();
  }

  Future<void> select(String id) async {
    _selectedId = id;
    await _secrets.set(selectedKey, id);
  }

  Future<void> remove(String id) async {
    _items = [
      for (final item in _items)
        if (item.id != id) item,
    ];
    await _save();
  }

  Future<void> _save() => _secrets.set(
    listKey,
    _items.isEmpty ? null : jsonEncode([for (final item in _items) item.toJson()]),
  );
}
