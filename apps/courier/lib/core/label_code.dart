import '../models/models.dart';

/// Offline check of a scanned shipping label (format in docs/labels.md).
enum LabelVerdict { match, otherLoad, unassigned, notRotaNow, noCode }

class LabelCheck {
  const LabelCheck(this.verdict, this.code, [this.other]);

  final LabelVerdict verdict;
  final String code;

  /// The assigned load the label belongs to, when it is not the expected one.
  final CourierOrder? other;
}

LabelCheck checkLabel(
  String raw,
  CourierOrder expected,
  Iterable<CourierOrder> assigned,
) {
  final code = raw.trim().toUpperCase();
  if (!code.startsWith('RN1-')) {
    return LabelCheck(LabelVerdict.notRotaNow, code);
  }
  if (expected.labelCode.isEmpty) {
    return LabelCheck(LabelVerdict.noCode, code);
  }
  if (code == expected.labelCode.toUpperCase()) {
    return LabelCheck(LabelVerdict.match, code);
  }
  for (final order in assigned) {
    if (order.id != expected.id && order.labelCode.toUpperCase() == code) {
      return LabelCheck(LabelVerdict.otherLoad, code, order);
    }
  }
  return LabelCheck(LabelVerdict.unassigned, code);
}
