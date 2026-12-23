import 'dart:typed_data';

import 'package:flutter/services.dart' show rootBundle;
import 'package:pdf/pdf.dart';
import 'package:pdf/widgets.dart' as pw;

const double _mm = PdfPageFormat.mm;
const _sizes = {'100x150': (100.0, 150.0), '100x50': (100.0, 50.0)};

int _int(Object? value) => (value as num).toInt();

/// Smallest bar or cell of a symbol, to know how many modules it is wide.
double _module(pw.Barcode barcode, String value) {
  final bars = barcode
      .make(value, width: 1000, height: 1000)
      .whereType<pw.BarcodeBar>()
      .where((bar) => bar.black);
  return bars.map((bar) => bar.width).reduce((a, b) => a < b ? a : b);
}

/// The black runs of a `^GFA` field, in printer dots.
List<(int, int, int)> gfaRuns(String gfa) {
  final match = RegExp(r'^\^GFA,\d+,(\d+),(\d+),([0-9A-F]+)$').firstMatch(gfa);
  if (match == null) return const [];
  final total = int.parse(match.group(1)!);
  final rowBytes = int.parse(match.group(2)!);
  final hex = match.group(3)!;
  if (rowBytes == 0 || hex.length < total * 2) return const [];
  bool dark(int x, int y) {
    final at = (y * rowBytes + x ~/ 8) * 2;
    final byte = int.parse(hex.substring(at, at + 2), radix: 16);
    return byte & (0x80 >> (x % 8)) != 0;
  }

  final runs = <(int, int, int)>[];
  for (var y = 0; y < total ~/ rowBytes; y++) {
    var x = 0;
    while (x < rowBytes * 8) {
      if (!dark(x, y)) {
        x++;
        continue;
      }
      final start = x;
      while (x < rowBytes * 8 && dark(x, y)) {
        x++;
      }
      runs.add((start, y, x - start));
    }
  }
  return runs;
}

pw.Widget _element(Map<String, dynamic> e, double dot, pw.Font bold) {
  final x = _int(e['x']) * dot;
  final y = _int(e['y']) * dot;
  pw.Widget place(pw.Widget child) =>
      pw.Positioned(left: x, top: y, child: child);
  switch (e['type']) {
    case 'text':
      final height = _int(e['h']) * dot;
      return place(
        pw.SizedBox(
          width: _int(e['width']) * dot,
          height: height,
          child: pw.FittedBox(
            fit: pw.BoxFit.scaleDown,
            alignment: pw.Alignment.centerLeft,
            child: pw.Text(
              '${e['text']}',
              style: pw.TextStyle(font: bold, fontSize: height),
            ),
          ),
        ),
      );
    case 'line':
      return place(
        pw.Container(
          width: _int(e['w']) * dot,
          height: _int(e['thickness']) * dot,
          color: PdfColors.black,
        ),
      );
    case 'code128':
      final value = '${e['value']}';
      final barcode = pw.Barcode.code128(
        useCode128A: false,
        useCode128C: false,
      );
      final modules = (1000 / _module(barcode, value)).round();
      return place(
        pw.BarcodeWidget(
          barcode: barcode,
          data: value,
          drawText: false,
          textStyle: pw.TextStyle(font: bold),
          width: modules * _int(e['module']) * dot,
          height: _int(e['height']) * dot,
        ),
      );
    case 'qr':
      final value = '${e['value']}';
      final barcode = pw.Barcode.qrCode(
        errorCorrectLevel: pw.BarcodeQRCorrectionLevel.quartile,
      );
      final side =
          (1000 / _module(barcode, value)).round() *
          _int(e['magnification']) *
          dot;
      return place(
        pw.BarcodeWidget(
          barcode: barcode,
          data: value,
          width: side,
          height: side,
        ),
      );
    case 'graphic':
      final runs = gfaRuns('${e['gfa']}');
      final height = _int(e['height']) * dot;
      return place(
        pw.CustomPaint(
          size: PdfPoint(_int(e['width']) * dot, height),
          painter: (canvas, size) {
            canvas.setFillColor(PdfColors.black);
            for (final (rx, ry, length) in runs) {
              canvas.drawRect(
                rx * dot,
                height - (ry + 1) * dot,
                length * dot,
                dot,
              );
            }
            canvas.fillPath();
          },
        ),
      );
    default:
      return pw.SizedBox();
  }
}

/// Dashed cutting line and crop marks around the label, which sits centred on the page.
void _guides(
  PdfGraphics canvas,
  double left,
  double bottom,
  double width,
  double height,
) {
  canvas
    ..setStrokeColor(PdfColors.black)
    ..setLineWidth(0.25 * _mm)
    ..setLineDashPattern([2 * _mm, 1.5 * _mm])
    ..drawRect(left, bottom, width, height)
    ..strokePath()
    ..setLineDashPattern();
  const offset = 0.8 * _mm;
  const length = 2.5 * _mm;
  for (final (cx, dx) in [(left, -1.0), (left + width, 1.0)]) {
    for (final (cy, dy) in [(bottom, -1.0), (bottom + height, 1.0)]) {
      canvas
        ..drawLine(cx + dx * offset, cy, cx + dx * (offset + length), cy)
        ..drawLine(cx, cy + dy * offset, cx, cy + dy * (offset + length));
    }
  }
  canvas.strokePath();
}

/// One label of the API, at its real size, centred on an A4 sheet to be cut out.
Future<Uint8List> buildA4Label(Map<String, dynamic> label) async {
  final bold = pw.Font.ttf(
    await rootBundle.load('assets/fonts/Inter-Bold.ttf'),
  );
  final (widthMm, heightMm) = _sizes[label['size']] ?? _sizes['100x150']!;
  final width = widthMm * _mm;
  final height = heightMm * _mm;
  final dot = width / _int(label['width']);
  const page = PdfPageFormat.a4;
  final left = (page.width - width) / 2;
  final top = (page.height - height) / 2;
  final document =
      pw.Document(
        theme: pw.ThemeData.withFont(base: bold, bold: bold),
      )..addPage(
        pw.Page(
          pageFormat: page,
          margin: pw.EdgeInsets.zero,
          build: (_) => pw.Stack(
            children: [
              pw.CustomPaint(
                size: PdfPoint(page.width, page.height),
                painter: (canvas, size) =>
                    _guides(canvas, left, top, width, height),
              ),
              pw.Positioned(
                left: left,
                top: top,
                child: pw.SizedBox(
                  width: width,
                  height: height,
                  child: pw.Stack(
                    children: [
                      for (final element in label['elements'] as List)
                        _element(element as Map<String, dynamic>, dot, bold),
                    ],
                  ),
                ),
              ),
            ],
          ),
        ),
      );
  return document.save();
}
