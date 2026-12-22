import 'package:flutter_secure_storage/flutter_secure_storage.dart';

/// The device token lives in the platform keystore.
abstract class TokenStore {
  Future<String?> read();

  Future<void> write(String? token);
}

class SecureTokenStore implements TokenStore {
  const SecureTokenStore();

  static const _key = 'rotanow.device_token';
  static const _storage = FlutterSecureStorage();

  @override
  Future<String?> read() => _storage.read(key: _key);

  @override
  Future<void> write(String? token) => token == null
      ? _storage.delete(key: _key)
      : _storage.write(key: _key, value: token);
}
