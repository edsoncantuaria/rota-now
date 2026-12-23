import 'dart:convert';

/// The network printer chosen on this phone.
class SavedPrinter {
  const SavedPrinter({required this.host, required this.port, this.model});

  final String host;
  final int port;
  final String? model;

  String get name => model ?? '$host:$port';

  String encode() => jsonEncode({'host': host, 'port': port, 'model': model});

  static SavedPrinter? decode(String? raw) {
    if (raw == null) return null;
    try {
      final map = jsonDecode(raw);
      if (map is! Map || map['host'] is! String || map['port'] is! int) {
        return null;
      }
      return SavedPrinter(
        host: map['host'] as String,
        port: map['port'] as int,
        model: map['model'] as String?,
      );
    } on FormatException {
      return null;
    }
  }
}
