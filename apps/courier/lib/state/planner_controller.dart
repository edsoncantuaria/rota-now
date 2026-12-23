import 'package:flutter/foundation.dart';

import '../data/api.dart';
import '../models/models.dart';
import '../models/planner_models.dart';

/// Draft editor and backend planning call for the courier Route Planner.
class PlannerController extends ChangeNotifier {
  PlannerController({
    required this.api,
    int Function()? now,
    String Function(String prefix)? newId,
  }) : _now = now ?? (() => DateTime.now().millisecondsSinceEpoch),
       _newId = newId ?? ((prefix) => newDraftId(prefix));

  final CourierApi api;
  final int Function() _now;
  final String Function(String prefix) _newId;

  PlanDraft draft = PlanDraft.empty();
  PlanResult? result;
  bool busy = false;
  String? errorCode;
  String? draftError;
  String? searchError;

  void updateDraft(PlanDraft Function(PlanDraft) update) {
    draft = update(draft);
    result = null;
    errorCode = null;
    draftError = null;
    notifyListeners();
  }

  void reset() {
    draft = PlanDraft.empty();
    result = null;
    busy = false;
    errorCode = null;
    draftError = null;
    searchError = null;
    notifyListeners();
  }

  void clearResult() {
    result = null;
    errorCode = null;
    notifyListeners();
  }

  String newPairId() => _newId('pair');

  String newSingleId() => _newId('single');

  Future<void> compute() async {
    if (busy) return;
    final outcome = toPlanRequest(draft, _now());
    if (outcome.body == null) {
      draftError = outcome.error;
      errorCode = null;
      result = null;
      notifyListeners();
      return;
    }
    busy = true;
    draftError = null;
    errorCode = null;
    notifyListeners();
    try {
      result = await api.planRoute(outcome.body!);
    } on ApiException catch (failure) {
      errorCode = failure.code;
      result = null;
    } finally {
      busy = false;
      notifyListeners();
    }
  }

  Future<({List<PlaceSuggestion> results, String? error})> searchPlaces(
    String query, {
    bool suggest = false,
  }) async {
    final trimmed = query.trim();
    if (trimmed.length < 4) {
      return (results: const <PlaceSuggestion>[], error: 'planner.addressMissing');
    }
    try {
      final results = await api.geocode(trimmed, suggest: suggest);
      return (results: results, error: results.isEmpty ? 'planner.noResults' : null);
    } on ApiException catch (failure) {
      return (results: const <PlaceSuggestion>[], error: failure.code);
    }
  }
}
