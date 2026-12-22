import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// Small key/value store backed by the platform keystore.
abstract class SecretStore {
  Future<String?> get(String key);

  Future<void> set(String key, String? value);
}

class SecureSecretStore implements SecretStore {
  const SecureSecretStore();

  static const _storage = FlutterSecureStorage();

  @override
  Future<String?> get(String key) => _storage.read(key: key);

  @override
  Future<void> set(String key, String? value) => value == null
      ? _storage.delete(key: key)
      : _storage.write(key: key, value: value);
}
