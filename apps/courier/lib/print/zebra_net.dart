import 'dart:async';
import 'dart:convert';
import 'dart:io';

/// Raw printing port of Zebra and most label printers.
const int printerPort = 9100;

/// One printer that answered on the network. [model] is null when it did not say it is a Zebra.
class FoundPrinter {
  const FoundPrinter(this.host, {this.port = printerPort, this.model});

  final String host;
  final int port;
  final String? model;
}

class ScanProgress {
  const ScanProgress(this.done, this.total, this.found);

  final int done;
  final int total;
  final List<FoundPrinter> found;
}

/// Model of the `~HI` answer `<STX>model,firmware,dpmm,memory<ETX>`; null for anything else.
String? zebraModel(String reply) {
  final line = RegExp('\u0002?([^\u0002\u0003\r\n]+)')
      .firstMatch(reply)
      ?.group(1);
  final fields = line?.split(',') ?? const <String>[];
  if (fields.length < 4) return null;
  final model = fields.first.trim();
  return RegExp(r'^[A-Za-z0-9 ._+-]{2,40}$').hasMatch(model) ? model : null;
}

/// The other addresses of the /24 around each local network address. Mobile data and tunnels are
/// left out: a printer is never there, and probing a carrier network is not acceptable.
List<String> subnetHosts(List<({String interface, String address})> addresses) {
  final local = RegExp(r'^(wlan|eth|en|ap|swlan|wl|br)');
  final hosts = <String>{};
  for (final item in addresses) {
    if (!local.hasMatch(item.interface) || !_isPrivate(item.address)) continue;
    final base = item.address.substring(0, item.address.lastIndexOf('.'));
    for (var last = 1; last < 255; last++) {
      final host = '$base.$last';
      if (host != item.address) hosts.add(host);
    }
  }
  return hosts.toList();
}

bool _isPrivate(String address) {
  final parts = address.split('.').map(int.tryParse).toList();
  if (parts.length != 4 || parts.contains(null)) return false;
  final [a, b, _, _] = parts.cast<int>();
  return a == 10 || (a == 172 && b >= 16 && b <= 31) || (a == 192 && b == 168);
}

/// TCP to label printers on the phone's own network.
class ZebraNet {
  const ZebraNet({
    this.connectTimeout = const Duration(seconds: 5),
    this.probeTimeout = const Duration(milliseconds: 600),
    this.replyTimeout = const Duration(milliseconds: 1200),
  });

  final Duration connectTimeout;
  final Duration probeTimeout;
  final Duration replyTimeout;

  Future<List<String>> localHosts() async {
    final interfaces = await NetworkInterface.list(
      type: InternetAddressType.IPv4,
    );
    return subnetHosts([
      for (final interface in interfaces)
        for (final address in interface.addresses)
          (interface: interface.name, address: address.address),
    ]);
  }

  /// Connects and asks who is there. Throws when the address cannot be reached.
  Future<String?> identify(String host, int port, {Duration? timeout}) async {
    final socket = await Socket.connect(
      host,
      port,
      timeout: timeout ?? connectTimeout,
    );
    try {
      socket.write('~HI\r\n');
      await socket.flush();
      final reply = StringBuffer();
      try {
        await for (final chunk in socket.timeout(replyTimeout)) {
          reply.write(latin1.decode(chunk));
          if (reply.length > 256 || reply.toString().contains('\u0003')) break;
        }
      } on TimeoutException {
        // Silent printers are fine: connected is what was asked.
      }
      return zebraModel(reply.toString());
    } finally {
      socket.destroy();
    }
  }

  /// Completes once every byte left the phone and the connection closed cleanly.
  Future<void> send(String host, int port, String zpl) async {
    final socket = await Socket.connect(host, port, timeout: connectTimeout);
    try {
      socket.add(utf8.encode(zpl));
      await socket.flush().timeout(connectTimeout);
      await socket.close().timeout(connectTimeout);
    } finally {
      socket.destroy();
    }
  }

  /// Probes [hosts] in small batches. Cancelling the subscription stops after the current one.
  Stream<ScanProgress> scan(
    List<String> hosts, {
    int port = printerPort,
    int batch = 32,
  }) async* {
    final found = <FoundPrinter>[];
    for (var start = 0; start < hosts.length; start += batch) {
      final slice = hosts.skip(start).take(batch).toList();
      await Future.wait([
        for (final host in slice)
          identify(host, port, timeout: probeTimeout).then(
            (model) => found.add(FoundPrinter(host, port: port, model: model)),
            onError: (Object _) {},
          ),
      ]);
      yield ScanProgress(
        start + slice.length,
        hosts.length,
        List.unmodifiable(found),
      );
    }
  }
}
