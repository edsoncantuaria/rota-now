import 'dart:typed_data';

import 'package:pdf/pdf.dart';
import 'package:printing/printing.dart';

/// Hands a finished PDF to the print dialog of the system; false when it was dismissed.
typedef SystemPrint = Future<bool> Function(Uint8List pdf, String name);

Future<bool> printWithSystem(Uint8List pdf, String name) => Printing.layoutPdf(
  onLayout: (_) async => pdf,
  name: name,
  format: PdfPageFormat.a4,
);
