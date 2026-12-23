import 'package:flutter/foundation.dart';

import '../data/api.dart';
import '../data/credentials.dart';
import '../models/history.dart';
import 'courier_controller.dart';

enum HistoryPeriod { today, week, month }

/// Filters and pages of the history screen, for one company or all of them.
class HistoryLoader extends ChangeNotifier {
  HistoryLoader(this.controller);

  final CourierController controller;

  HistoryPeriod period = HistoryPeriod.week;
  String status = 'all';
  bool allCompanies = false;
  bool loading = false;
  bool failed = false;
  List<HistoryItem> items = const [];
  HistoryTotals mine = const HistoryTotals();
  HistoryTotals company = const HistoryTotals();

  /// Companies that did not answer; their rows are missing from the list.
  List<String> unreachable = const [];

  final Map<Credential, String> _cursors = {};
  int _request = 0;
  bool _disposed = false;

  bool get hasMore => _cursors.isNotEmpty;

  int get _from {
    final now = DateTime.fromMillisecondsSinceEpoch(controller.now);
    final today = DateTime(now.year, now.month, now.day);
    final days = switch (period) {
      HistoryPeriod.today => 0,
      HistoryPeriod.week => 6,
      HistoryPeriod.month => 29,
    };
    return DateTime(today.year, today.month, today.day - days).millisecondsSinceEpoch;
  }

  List<Credential> get _companies => allCompanies
      ? controller.credentials
      : [
          for (final item in controller.credentials)
            if (item.id == controller.credentialId) item,
        ];

  void setPeriod(HistoryPeriod next) {
    period = next;
    load();
  }

  void setStatus(String next) {
    status = next;
    load();
  }

  void setAllCompanies(bool next) {
    allCompanies = next;
    load();
  }

  Future<void> load() => _fetch({for (final item in _companies) item: null}, append: false);

  Future<void> loadMore() => _fetch(Map.of(_cursors), append: true);

  Future<void> _fetch(Map<Credential, String?> wanted, {required bool append}) async {
    final request = ++_request;
    loading = true;
    failed = false;
    if (!append) {
      items = const [];
      mine = const HistoryTotals();
      company = const HistoryTotals();
    }
    notifyListeners();
    final missing = <String>[];
    final pages = await Future.wait([
      for (final MapEntry(key: credential, value: cursor) in wanted.entries)
        controller
            .historyPage(credential, from: _from, status: status, cursor: cursor)
            .then<(Credential, HistoryPage?)>((page) => (credential, page))
            .onError<ApiException>((_, _) {
              missing.add(credential.business);
              return (credential, null);
            }),
    ]);
    // A newer filter may have been chosen while this one was on the way.
    if (_disposed || request != _request) return;
    final added = <HistoryItem>[];
    var own = const HistoryTotals();
    var all = const HistoryTotals();
    _cursors.clear();
    for (final (credential, page) in pages) {
      if (page == null) continue;
      added.addAll(page.items);
      own += page.mine;
      all += page.company;
      final next = page.nextCursor;
      if (next != null) _cursors[credential] = next;
    }
    items = [...items, ...added]..sort((a, b) => b.at.compareTo(a.at));
    if (!append) {
      mine = own;
      company = all;
    }
    unreachable = missing.length == wanted.length ? const [] : missing;
    failed = wanted.isNotEmpty && missing.length == wanted.length;
    loading = false;
    notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    super.dispose();
  }
}
