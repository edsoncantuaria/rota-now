/// Route Planner draft model and request builder (mirrors the web planner contract).
library;

import '../models/address.dart';
import '../models/models.dart';

class PlaceDraft {
  const PlaceDraft({
    this.lat,
    this.lng,
    this.text = '',
    this.readyFrom = '',
    this.dueBy = '',
    this.dwell = '3',
    this.approximate = false,
    this.parts = const AddressParts(),
    this.fromMap = false,
    this.auto = false,
  });

  factory PlaceDraft.at(GeoPoint point, [String? label]) => PlaceDraft(
    lat: point.lat,
    lng: point.lng,
    text: label ?? _coordinates(point),
    fromMap: true,
  );

  final double? lat;
  final double? lng;

  /// The composed address, or the coordinates of a bare point.
  final String text;
  final String readyFrom;
  final String dueBy;
  final String dwell;

  /// The point is on the street, not at the typed number.
  final bool approximate;
  final AddressParts parts;

  /// The pin was placed by hand: it stays while the fields change.
  final bool fromMap;

  /// The fields were read from a map point, so another point may replace them.
  final bool auto;

  bool get located => lat != null && lng != null;

  bool get hasPlace => located || text.trim().length >= 3;

  GeoPoint? get point => located ? GeoPoint(lat!, lng!) : null;

  PlaceDraft copyWith({
    double? lat,
    double? lng,
    String? text,
    String? readyFrom,
    String? dueBy,
    String? dwell,
    bool? approximate,
    AddressParts? parts,
    bool? fromMap,
    bool? auto,
    bool clearCoords = false,
  }) => PlaceDraft(
    lat: clearCoords ? null : (lat ?? this.lat),
    lng: clearCoords ? null : (lng ?? this.lng),
    text: text ?? this.text,
    readyFrom: readyFrom ?? this.readyFrom,
    dueBy: dueBy ?? this.dueBy,
    dwell: dwell ?? this.dwell,
    // A new or removed point is not the one that was approximate.
    approximate: approximate ?? (!clearCoords && lat == null && this.approximate),
    parts: parts ?? this.parts,
    fromMap: fromMap ?? this.fromMap,
    auto: auto ?? this.auto,
  );

  /// Fields typed or filled: the text follows, and a searched pin that no longer fits goes.
  PlaceDraft edit(AddressParts typed) {
    // Number, district and CEP read from a map point belong to the street read with them.
    final next = auto && typed.street != parts.street
        ? typed.copyWith(houseNumber: '', district: '', cep: '')
        : typed;
    final moved =
        next.street != parts.street ||
        next.city != parts.city ||
        next.uf != parts.uf ||
        next.cep != parts.cep ||
        (next.houseNumber != parts.houseNumber && !approximate);
    final composed = next.compose();
    return copyWith(
      parts: next,
      text: next.street.isNotEmpty || parts.street.isNotEmpty || text.isEmpty ? composed : text,
      clearCoords: moved && !fromMap,
      auto: false,
    );
  }

  /// A point placed by hand; typed fields stay, fields read from the previous point go.
  PlaceDraft atPoint(GeoPoint point) {
    final kept = auto
        ? AddressParts(complement: parts.complement, reference: parts.reference)
        : parts;
    return copyWith(
      lat: point.lat,
      lng: point.lng,
      parts: kept,
      text: kept.street.isEmpty ? _coordinates(point) : kept.compose(),
      approximate: false,
      fromMap: true,
      auto: false,
    );
  }

  /// What the map knows about a point only fills what is empty.
  PlaceDraft withPointAddress(PlaceSuggestion found) {
    String or(String typed, String? value) => typed.isEmpty ? (value ?? '') : typed;
    if (parts.street.isNotEmpty) {
      final next = parts.copyWith(
        city: or(parts.city, found.city ?? parseLabel(found.label).city),
        uf: or(parts.uf, found.uf),
      );
      return copyWith(parts: next, text: next.compose());
    }
    final read = parseLabel(found.label);
    final next = parts.copyWith(
      street: found.street ?? read.street,
      houseNumber: or(parts.houseNumber, found.number ?? read.number),
      district: or(parts.district, found.district),
      city: or(parts.city, found.city ?? read.city),
      uf: or(parts.uf, found.uf),
      cep: or(parts.cep, found.cep),
    );
    return copyWith(
      parts: next,
      text: next.compose(),
      auto: parts.district.isEmpty && parts.city.isEmpty && parts.cep.isEmpty,
    );
  }

  /// A suggestion chosen by the driver: its street and place, the number and notes they typed.
  PlaceDraft withSuggestion(PlaceSuggestion found) {
    final read = parseLabel(found.label);
    final next = parts.copyWith(
      street: found.street ?? read.street,
      houseNumber: parts.houseNumber.isNotEmpty ? parts.houseNumber : found.number ?? read.number,
      district: found.district ?? parts.district,
      city: found.city ?? (read.city.isEmpty ? parts.city : read.city),
      uf: found.uf ?? parts.uf,
      cep: found.cep ?? parts.cep,
    );
    return copyWith(
      lat: found.lat,
      lng: found.lng,
      parts: next,
      text: next.compose(),
      approximate: found.approximate,
      fromMap: false,
      auto: false,
    );
  }

  /// The pin found by "locate on map": the typed fields stay as typed.
  PlaceDraft pinnedAt(PlaceSuggestion found) {
    final next = parts.copyWith(
      district: parts.district.isEmpty ? found.district : null,
      uf: parts.uf.isEmpty ? found.uf : null,
    );
    return copyWith(
      lat: found.lat,
      lng: found.lng,
      parts: next,
      text: next.compose(),
      approximate: found.approximate,
      fromMap: false,
    );
  }
}

String _coordinates(GeoPoint point) =>
    '${point.lat.toStringAsFixed(5)}, ${point.lng.toStringAsFixed(5)}';

class PairDraft {
  const PairDraft({
    required this.id,
    required this.pickup,
    required this.dropoff,
    this.orderId,
  });

  final String id;
  final PlaceDraft pickup;
  final PlaceDraft dropoff;
  final String? orderId;

  PairDraft copyWith({PlaceDraft? pickup, PlaceDraft? dropoff}) => PairDraft(
    id: id,
    pickup: pickup ?? this.pickup,
    dropoff: dropoff ?? this.dropoff,
    orderId: orderId,
  );
}

class SingleDraft {
  const SingleDraft({required this.id, required this.type, required this.place});

  final String id;
  final String type; // pickup | dropoff
  final PlaceDraft place;

  SingleDraft copyWith({String? type, PlaceDraft? place}) =>
      SingleDraft(id: id, type: type ?? this.type, place: place ?? this.place);
}

class PlanDraft {
  const PlanDraft({
    required this.windows,
    required this.departure,
    required this.vehicle,
    required this.start,
    required this.endMode,
    required this.end,
    required this.pairs,
    required this.singles,
  });

  factory PlanDraft.empty() => const PlanDraft(
    windows: false,
    departure: '',
    vehicle: 'moto',
    start: PlaceDraft(),
    endMode: 'return',
    end: PlaceDraft(),
    pairs: [],
    singles: [],
  );

  final bool windows;
  final String departure;
  final String vehicle;
  final PlaceDraft start;
  final String endMode; // return | end
  final PlaceDraft end;
  final List<PairDraft> pairs;
  final List<SingleDraft> singles;

  PlanDraft copyWith({
    bool? windows,
    String? departure,
    String? vehicle,
    PlaceDraft? start,
    String? endMode,
    PlaceDraft? end,
    List<PairDraft>? pairs,
    List<SingleDraft>? singles,
  }) => PlanDraft(
    windows: windows ?? this.windows,
    departure: departure ?? this.departure,
    vehicle: vehicle ?? this.vehicle,
    start: start ?? this.start,
    endMode: endMode ?? this.endMode,
    end: end ?? this.end,
    pairs: pairs ?? this.pairs,
    singles: singles ?? this.singles,
  );

  int get stopCount => pairs.length + singles.length;
}

int _idCounter = 0;

String newDraftId(String prefix) {
  _idCounter += 1;
  return '$prefix-${DateTime.now().microsecondsSinceEpoch}-$_idCounter';
}

/// "HH:MM" on the day of [base], epoch milliseconds; null when malformed.
int? parseClock(String value, int base) {
  final match = RegExp(r'^([01]?\d|2[0-3]):([0-5]\d)$').firstMatch(value.trim());
  if (match == null) return null;
  final date = DateTime.fromMillisecondsSinceEpoch(base);
  return DateTime(date.year, date.month, date.day, int.parse(match.group(1)!), int.parse(match.group(2)!))
      .millisecondsSinceEpoch;
}

class PlanRequestOutcome {
  const PlanRequestOutcome.ok(this.body) : error = null;

  const PlanRequestOutcome.error(this.error) : body = null;

  final Map<String, dynamic>? body;
  final String? error;
}

/// Body of POST /api/courier/route/plan, or the translation key of the first missing field.
PlanRequestOutcome toPlanRequest(PlanDraft draft, int now) {
  if (!draft.start.hasPlace) return const PlanRequestOutcome.error('planner.needStart');
  if (draft.endMode == 'end' && !draft.end.hasPlace) {
    return const PlanRequestOutcome.error('planner.needEnd');
  }
  final pairs = draft.pairs
      .where((p) => p.pickup.hasPlace && p.dropoff.hasPlace)
      .toList(growable: false);
  final singles = draft.singles.where((s) => s.place.hasPlace).toList(growable: false);
  if (pairs.isEmpty && singles.isEmpty) {
    return const PlanRequestOutcome.error('planner.needStops');
  }

  var valid = true;
  Map<String, dynamic> convert(PlaceDraft place, {bool windows = true}) {
    final body = <String, dynamic>{...place.parts.toJson()};
    if (place.located) {
      body['lat'] = place.lat;
      body['lng'] = place.lng;
    } else {
      body['address'] = place.text.trim();
    }
    final label = place.text.trim();
    if (label.isNotEmpty) body['label'] = label.length > 120 ? label.substring(0, 120) : label;
    if (draft.windows && windows) {
      for (final field in ['readyFrom', 'dueBy']) {
        final raw = field == 'readyFrom' ? place.readyFrom : place.dueBy;
        if (raw.trim().isEmpty) continue;
        final at = parseClock(raw, now);
        if (at == null) {
          valid = false;
        } else {
          body[field] = at;
        }
      }
      final dwell = int.tryParse(place.dwell.trim().isEmpty ? '3' : place.dwell.trim());
      if (dwell == null || dwell < 0 || dwell > 240) {
        valid = false;
      } else {
        body['serviceMinutes'] = dwell;
      }
    }
    return body;
  }

  Map<String, dynamic> withDefaultService(Map<String, dynamic> place) =>
      draft.windows ? place : {...place, 'serviceMinutes': 3};

  final start = convert(draft.start);
  start.remove('serviceMinutes');
  final body = <String, dynamic>{
    'start': start,
    if (draft.endMode == 'return' || draft.endMode != 'end')
      'end': {'mode': 'return'}
    else
      'end': {
        ...draft.end.parts.toJson(),
        if (draft.end.located) ...{'lat': draft.end.lat, 'lng': draft.end.lng}
        else 'address': draft.end.text.trim(),
        if (draft.end.text.trim().isNotEmpty)
          'label': draft.end.text.trim().length > 120
              ? draft.end.text.trim().substring(0, 120)
              : draft.end.text.trim(),
      },
    if (draft.endMode != 'end') 'returnToStart': true,
    'items': [
      for (final pair in pairs)
        {
          'id': pair.id,
          if (pair.orderId != null) 'orderId': pair.orderId,
          'pickup': withDefaultService(convert(pair.pickup)),
          'dropoff': withDefaultService(convert(pair.dropoff)),
        },
    ],
    'singles': [
      for (final single in singles)
        {...withDefaultService(convert(single.place)), 'type': single.type},
    ],
    'vehicle': draft.vehicle,
  };
  final departureAt = draft.windows && draft.departure.trim().isNotEmpty
      ? parseClock(draft.departure, now)
      : now;
  if (departureAt == null) valid = false;
  if (!valid) return const PlanRequestOutcome.error('planner.invalidTime');
  body['departureAt'] = departureAt;
  return PlanRequestOutcome.ok(body);
}
