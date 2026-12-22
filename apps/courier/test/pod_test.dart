import 'dart:convert';
import 'dart:typed_data';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:rotanow_courier/core/theme.dart';
import 'package:rotanow_courier/data/photo_source.dart';
import 'package:rotanow_courier/widgets/signature_pad.dart';

import 'fakes.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  test('processPhoto re-encodes a PNG into a JPEG data URL under the server limit', () {
    final dataUrl = processPhoto(tinyPng());
    expect(dataUrl.startsWith('data:image/jpeg;base64,'), isTrue);
    final bytes = base64Decode(dataUrl.split(',').last);
    expect(bytes.length, lessThanOrEqualTo(photoMaxBytes));
    expect(bytes[0], 0xFF);
    expect(bytes[1], 0xD8);
    expect(bytes[2], 0xFF);
    expect(dataUrl.length, greaterThan(16));
  });

  test('processPhoto rejects bytes that are not an image', () {
    expect(
      () => processPhoto(Uint8List.fromList(List.filled(64, 7))),
      throwsFormatException,
    );
  });

  test('signature controller exports a PNG within the server limit', () async {
    final controller = SignatureController();
    expect(controller.isEmpty, isTrue);
    controller.start(const Offset(0.1, 0.5));
    controller.extend(const Offset(0.4, 0.3));
    controller.extend(const Offset(0.8, 0.7));
    expect(controller.isEmpty, isFalse);
    expect(controller.pointCount, 3);
    final png = await controller.exportPng();
    expect(png.length, greaterThan(16));
    expect(png.length, lessThanOrEqualTo(128 * 1024));
    expect(png.sublist(0, 8), [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]);
    controller.clear();
    expect(controller.isEmpty, isTrue);
  });

  testWidgets('signature pad captures a finger stroke and clears', (tester) async {
    final controller = SignatureController();
    await tester.pumpWidget(
      MaterialApp(
        theme: buildAppTheme(dark: false),
        home: Scaffold(
          body: Padding(
            padding: const EdgeInsets.all(16),
            child: SignaturePad(controller: controller, placeholder: 'Sign here'),
          ),
        ),
      ),
    );
    expect(find.text('Sign here'), findsOneWidget);
    final pad = find.byKey(const Key('signaturePad'));
    final gesture = await tester.startGesture(tester.getCenter(pad));
    await gesture.moveBy(const Offset(40, 20));
    await gesture.moveBy(const Offset(50, -15));
    await gesture.up();
    await tester.pump();
    expect(controller.isEmpty, isFalse);
    expect(controller.pointCount, greaterThanOrEqualTo(3));
    controller.clear();
    await tester.pump();
    expect(find.text('Sign here'), findsOneWidget);
  });
}
