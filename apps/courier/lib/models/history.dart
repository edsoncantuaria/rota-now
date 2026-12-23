/// One thing this driver did, as the server recorded it.
class HistoryItem {
  const HistoryItem({
    required this.id,
    required this.type,
    required this.at,
    required this.label,
    required this.place,
    required this.address,
    this.offSite = false,
    this.reason = '',
    this.business = '',
  });

  factory HistoryItem.fromJson(Map<String, dynamic> json, String business) => HistoryItem(
    id: '${json['id']}',
    type: '${json['type']}',
    at: (json['at'] as num?)?.toInt() ?? 0,
    label: '${json['label'] ?? ''}',
    place: '${json['place'] ?? ''}',
    address: '${json['address'] ?? ''}',
    offSite: json['offSite'] == true,
    reason: '${json['reason'] ?? ''}',
    business: business,
  );

  final String id;

  /// `pickup`, `delivered` or `failed`.
  final String type;
  final int at;
  final String label;
  final String place;
  final String address;
  final bool offSite;
  final String reason;
  final String business;
}

class HistoryTotals {
  const HistoryTotals({this.pickups = 0, this.delivered = 0, this.failed = 0});

  factory HistoryTotals.fromJson(Object? json) {
    final map = json is Map<String, dynamic> ? json : const <String, dynamic>{};
    int of(String key) => (map[key] as num?)?.toInt() ?? 0;
    return HistoryTotals(pickups: of('pickups'), delivered: of('delivered'), failed: of('failed'));
  }

  final int pickups;
  final int delivered;
  final int failed;

  HistoryTotals operator +(HistoryTotals other) => HistoryTotals(
    pickups: pickups + other.pickups,
    delivered: delivered + other.delivered,
    failed: failed + other.failed,
  );
}

class HistoryPage {
  const HistoryPage({
    required this.items,
    required this.mine,
    required this.company,
    this.nextCursor,
  });

  factory HistoryPage.fromJson(Map<String, dynamic> json, String fallbackBusiness) {
    final business = '${json['business'] ?? fallbackBusiness}';
    return HistoryPage(
      items: [
        for (final item in (json['items'] as List? ?? const []))
          if (item is Map<String, dynamic>) HistoryItem.fromJson(item, business),
      ],
      mine: HistoryTotals.fromJson(json['totals']),
      company: HistoryTotals.fromJson(json['company']),
      nextCursor: json['nextCursor'] as String?,
    );
  }

  final List<HistoryItem> items;

  /// Totals of this driver and of the whole company in the period.
  final HistoryTotals mine;
  final HistoryTotals company;
  final String? nextCursor;
}
