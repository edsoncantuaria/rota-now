import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter_test/flutter_test.dart';
import 'package:rotanow_courier/print/saved_printer.dart';
import 'package:rotanow_courier/print/zebra_net.dart';

const _zebra = '\u0002ZD421-203dpi ZPL,V84.20.1Z,8,8176KB\u0003\r\n';

/// A printer on loopback that records each job and answers `~HI`.
Future<(ServerSocket, List<String>)> _printer({String reply = _zebra}) async {
  final jobs = <String>[];
  final server = await ServerSocket.bind(InternetAddress.loopbackIPv4, 0);
  server.listen((socket) {
    final data = StringBuffer();
    socket.listen(
      (chunk) {
        data.write(utf8.decode(chunk));
        if (data.toString().startsWith('~HI')) socket.write(reply);
      },
      onDone: () {
        jobs.add(data.toString());
        socket.destroy();
      },
      onError: (Object _) {},
    );
  });
  return (server, jobs);
}

Future<void> _until(bool Function() done) async {
  for (var i = 0; i < 100 && !done(); i++) {
    await Future<void>.delayed(const Duration(milliseconds: 20));
  }
}

void main() {
  const net = ZebraNet(replyTimeout: Duration(milliseconds: 200));

  test('identifies a Zebra and keeps quiet about anything else', () async {
    final (zebra, _) = await _printer();
    final (other, _) = await _printer(reply: 'HTTP/1.1 400 Bad Request\r\n');
    addTearDown(zebra.close);
    addTearDown(other.close);
    expect(await net.identify('127.0.0.1', zebra.port), 'ZD421-203dpi ZPL');
    expect(await net.identify('127.0.0.1', other.port), isNull);
  });

  test('sends every byte of the ZPL', () async {
    final (server, jobs) = await _printer();
    addTearDown(server.close);
    final zpl = '^XA^FDção${'x' * 100000}^FS^XZ';
    await net.send('127.0.0.1', server.port, zpl);
    await _until(() => jobs.isNotEmpty);
    expect(jobs.single, zpl);
  });

  test('fails when nothing listens on the address', () async {
    final server = await ServerSocket.bind(InternetAddress.loopbackIPv4, 0);
    final port = server.port;
    await server.close();
    await expectLater(
      net.send('127.0.0.1', port, '^XA^XZ'),
      throwsA(isA<SocketException>()),
    );
    await expectLater(
      net.identify('127.0.0.1', port),
      throwsA(isA<SocketException>()),
    );
  });

  test('scans in batches with progress, listing what answered', () async {
    final (server, _) = await _printer();
    addTearDown(server.close);
    final steps = await net
        .scan(
          ['127.0.0.2', '127.0.0.1', '127.0.0.3'],
          port: server.port,
          batch: 2,
        )
        .toList();
    expect(steps.map((s) => s.done), [2, 3]);
    expect(steps.last.total, 3);
    expect(steps.last.found.single.host, '127.0.0.1');
    expect(steps.last.found.single.model, 'ZD421-203dpi ZPL');
  });

  test('stops probing once the search is cancelled', () async {
    final (server, _) = await _printer();
    addTearDown(server.close);
    final seen = <int>[];
    final first = Completer<void>();
    late StreamSubscription<ScanProgress> search;
    search = net
        .scan(List.filled(6, '127.0.0.1'), port: server.port, batch: 2)
        .listen((step) {
          seen.add(step.done);
          unawaited(search.cancel());
          first.complete();
        });
    await first.future;
    await Future<void>.delayed(const Duration(milliseconds: 500));
    expect(seen, [2]);
  });

  test('scans only the local network, never mobile data or tunnels', () {
    final hosts = subnetHosts([
      (interface: 'wlan0', address: '192.168.1.20'),
      (interface: 'rmnet_data0', address: '10.20.30.40'),
      (interface: 'tun0', address: '10.8.0.2'),
      (interface: 'eth0', address: '8.8.8.8'),
      (interface: 'lo', address: '127.0.0.1'),
    ]);
    expect(hosts, hasLength(253));
    expect(hosts.first, '192.168.1.1');
    expect(hosts, isNot(contains('192.168.1.20')));
  });

  test('saves and restores the chosen printer', () {
    const printer = SavedPrinter(
      host: '192.168.1.9',
      port: 9100,
      model: 'ZD220',
    );
    final back = SavedPrinter.decode(printer.encode())!;
    expect((back.host, back.port, back.name), ('192.168.1.9', 9100, 'ZD220'));
    expect(SavedPrinter.decode('nonsense'), isNull);
    expect(SavedPrinter.decode('{"host":1}'), isNull);
    expect(const SavedPrinter(host: 'h', port: 1).name, 'h:1');
  });
}
