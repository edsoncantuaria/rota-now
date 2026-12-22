import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:http/testing.dart';
import 'package:rotanow_courier/data/api.dart';
import 'package:rotanow_courier/models/models.dart';
import 'package:rotanow_courier/models/planner_models.dart';
import 'package:rotanow_courier/state/planner_controller.dart';

import 'fakes.dart';

const now = 1700000000000;

PlanDraft baseDraft({
  bool windows = false,
  String departure = '',
  PlaceDraft? start,
  String endMode = 'return',
  PlaceDraft? end,
  List<PairDraft>? pairs,
  List<SingleDraft>? singles,
  String vehicle = 'moto',
}) => PlanDraft(
  windows: windows,
  departure: departure,
  vehicle: vehicle,
  start: start ?? PlaceDraft.at(const GeoPoint(-22.901, -43.218), 'Ponto A'),
  endMode: endMode,
  end: end ?? const PlaceDraft(),
  pairs: pairs ?? const [],
  singles: singles ?? const [],
);

void main() {
  test('simple plan request sends point A, return to A, pairs, singles and default dwell', () {
    final draft = baseDraft(
      pairs: const [
        PairDraft(
          id: 'pair-1',
          pickup: PlaceDraft(lat: -22.904, lng: -43.177, text: 'Av. Rio Branco, 100'),
          dropoff: PlaceDraft(lat: -22.967, lng: -43.179, text: 'Av. Atlântica, 2000'),
        ),
      ],
      singles: const [
        SingleDraft(
          id: 'single-1',
          type: 'pickup',
          place: PlaceDraft(lat: -22.91, lng: -43.2, text: 'Depósito'),
        ),
      ],
    );
    final outcome = toPlanRequest(draft, now);
    expect(outcome.error, isNull);
    final body = outcome.body!;
    expect(body['vehicle'], 'moto');
    expect(body['departureAt'], now);
    expect(body['returnToStart'], isTrue);
    expect(body['end'], {'mode': 'return'});
    expect((body['start'] as Map<String, dynamic>)['lat'], -22.901);
    expect((body['start'] as Map<String, dynamic>).containsKey('serviceMinutes'), isFalse);
    final items = body['items'] as List<dynamic>;
    expect(items.length, 1);
    final item = items.single as Map<String, dynamic>;
    expect(item['id'], 'pair-1');
    expect((item['pickup'] as Map<String, dynamic>)['serviceMinutes'], 3);
    expect((item['dropoff'] as Map<String, dynamic>)['serviceMinutes'], 3);
    final singles = body['singles'] as List<dynamic>;
    expect((singles.single as Map<String, dynamic>)['type'], 'pickup');
    expect((singles.single as Map<String, dynamic>)['serviceMinutes'], 3);
  });

  test('advanced windows parse HH:MM, dwell and end at B', () {
    final draft = baseDraft(
      windows: true,
      departure: '08:30',
      start: const PlaceDraft(
        lat: -22.901,
        lng: -43.218,
        text: 'Ponto A',
        readyFrom: '08:00',
        dueBy: '09:00',
        dwell: '0',
      ),
      endMode: 'end',
      end: const PlaceDraft(lat: -22.95, lng: -43.2, text: 'Ponto B'),
      pairs: const [
        PairDraft(
          id: 'pair-1',
          pickup: PlaceDraft(
            lat: -22.904,
            lng: -43.177,
            text: 'Coleta',
            readyFrom: '08:10',
            dwell: '5',
          ),
          dropoff: PlaceDraft(
            lat: -22.967,
            lng: -43.179,
            text: 'Entrega',
            dueBy: '09:30',
            dwell: '2',
          ),
        ),
      ],
    );
    final outcome = toPlanRequest(draft, now);
    expect(outcome.error, isNull);
    final body = outcome.body!;
    expect(body['returnToStart'], isNull);
    final end = body['end'] as Map<String, dynamic>;
    expect(end['lat'], -22.95);
    expect(end['label'], 'Ponto B');
    final start = body['start'] as Map<String, dynamic>;
    final base = DateTime.fromMillisecondsSinceEpoch(now);
    expect(
      start['readyFrom'],
      DateTime(base.year, base.month, base.day, 8, 0).millisecondsSinceEpoch,
    );
    expect(
      start['dueBy'],
      DateTime(base.year, base.month, base.day, 9, 0).millisecondsSinceEpoch,
    );
    expect(
      body['departureAt'],
      DateTime(base.year, base.month, base.day, 8, 30).millisecondsSinceEpoch,
    );
    final item = (body['items'] as List<dynamic>).single as Map<String, dynamic>;
    final pickup = item['pickup'] as Map<String, dynamic>;
    expect(pickup['serviceMinutes'], 5);
    expect(
      pickup['readyFrom'],
      DateTime(base.year, base.month, base.day, 8, 10).millisecondsSinceEpoch,
    );
    final dropoff = item['dropoff'] as Map<String, dynamic>;
    expect(dropoff['serviceMinutes'], 2);
    expect(
      dropoff['dueBy'],
      DateTime(base.year, base.month, base.day, 9, 30).millisecondsSinceEpoch,
    );
  });

  test('address-only places are sent as address for server geocoding', () {
    final outcome = toPlanRequest(
      baseDraft(
        start: const PlaceDraft(text: 'Avenida Rio Branco, 100'),
        singles: const [
          SingleDraft(id: 's1', type: 'dropoff', place: PlaceDraft(text: 'Avenida Atlântica, 2000')),
        ],
      ),
      now,
    );
    expect(outcome.error, isNull);
    final start = outcome.body!['start'] as Map<String, dynamic>;
    expect(start['address'], 'Avenida Rio Branco, 100');
    expect(start.containsKey('lat'), isFalse);
    final single = (outcome.body!['singles'] as List<dynamic>).single as Map<String, dynamic>;
    expect(single['address'], 'Avenida Atlântica, 2000');
    expect(single.containsKey('lat'), isFalse);
  });

  test('validation reports missing start, stops, end and malformed times', () {
    expect(toPlanRequest(PlanDraft.empty(), now).error, 'planner.needStart');
    expect(toPlanRequest(baseDraft(), now).error, 'planner.needStops');
    expect(
      toPlanRequest(
        baseDraft(
          endMode: 'end',
          singles: const [
            SingleDraft(id: 's1', type: 'dropoff', place: PlaceDraft(lat: -22.9, lng: -43.2)),
          ],
        ),
        now,
      ).error,
      'planner.needEnd',
    );
    expect(
      toPlanRequest(
        baseDraft(
          windows: true,
          departure: '25:99',
          singles: const [
            SingleDraft(id: 's1', type: 'dropoff', place: PlaceDraft(lat: -22.9, lng: -43.2)),
          ],
        ),
        now,
      ).error,
      'planner.invalidTime',
    );
    expect(
      toPlanRequest(
        baseDraft(
          windows: true,
          singles: const [
            SingleDraft(
              id: 's1',
              type: 'dropoff',
              place: PlaceDraft(lat: -22.9, lng: -43.2, dwell: 'abc'),
            ),
          ],
        ),
        now,
      ).error,
      'planner.invalidTime',
    );
  });

  test('parseClock accepts valid times on the base day and rejects garbage', () {
    final base = DateTime(2026, 12, 22, 15, 0).millisecondsSinceEpoch;
    final parsed = parseClock('08:05', base);
    expect(parsed, DateTime(2026, 12, 22, 8, 5).millisecondsSinceEpoch);
    expect(parseClock('8:05', base), isNotNull);
    expect(parseClock('', base), isNull);
    expect(parseClock('24:00', base), isNull);
  });

  test('PlannerController calls the backend planning endpoint and maps the result', () async {
    final backend = FakeBackend();
    final api = CourierApi(baseUrl: 'http://test.local', client: backend.client)
      ..token = 'device-token';
    final planner = PlannerController(
      api: api,
      now: () => now,
      newId: (prefix) => '$prefix-fixed',
    );
    planner.updateDraft(
      (d) => d.copyWith(
        start: PlaceDraft.at(const GeoPoint(-22.901, -43.218), 'Ponto A'),
        singles: const [
          SingleDraft(
            id: 'single-1',
            type: 'dropoff',
            place: PlaceDraft(lat: -22.967, lng: -43.179, text: 'Av. Atlântica, 2000'),
          ),
        ],
      ),
    );
    await planner.compute();
    expect(planner.busy, isFalse);
    expect(planner.errorCode, isNull);
    expect(planner.draftError, isNull);
    final result = planner.result!;
    expect(result.feasible, isTrue);
    expect(result.geometrySource, 'osrm');
    expect(result.distanceM, 5200);
    expect(result.stops.length, 4);
    expect(result.operationalStops.length, 2);
    expect(result.operationalStops.first.label, 'Av. Rio Branco, 100');
    final posted = backend.mutations.lastWhere((m) => m['path'] == '/api/courier/route/plan');
    expect((posted['body'] as Map<String, dynamic>)['singles'], isNotEmpty);
    expect(posted['mutationId'], isNull);

    planner.clearResult();
    expect(planner.result, isNull);
  });

  test('PlannerController surfaces validation and backend failures', () async {
    final backend = FakeBackend();
    final api = CourierApi(baseUrl: 'http://test.local', client: backend.client)
      ..token = 'device-token';
    final planner = PlannerController(api: api, now: () => now);
    await planner.compute();
    expect(planner.draftError, 'planner.needStart');
    expect(planner.result, isNull);

    planner.updateDraft(
      (d) => d.copyWith(
        start: PlaceDraft.at(const GeoPoint(-22.901, -43.218), 'Ponto A'),
        singles: const [
          SingleDraft(id: 's1', type: 'dropoff', place: PlaceDraft(lat: -22.9, lng: -43.2)),
        ],
      ),
    );
    backend.planFail = true;
    await planner.compute();
    expect(planner.errorCode, 'geocode_failed');
    expect(planner.result, isNull);

    final found = await planner.searchPlaces('Avenida Rio');
    expect(found.error, isNull);
    expect(found.results.length, 2);
    expect(found.results.first.label, contains('Rio Branco'));

    final short = await planner.searchPlaces('ab');
    expect(short.error, 'planner.addressMissing');
    backend.geocodeFail = true;
    final failed = await planner.searchPlaces('Avenida Rio');
    expect(failed.error, 'geocode_failed');
  });

  test('PlannerController serializes request body through API contract', () async {
    String? captured;
    final api = CourierApi(
      baseUrl: 'http://test.local',
      client: MockClient((request) async {
        captured = request.body;
        return jsonResponse(FakeBackend.planResultJson());
      }),
    )..token = 'device-token';
    final planner = PlannerController(api: api, now: () => now);
    planner.updateDraft(
      (d) => d.copyWith(
        windows: true,
        departure: '09:00',
        start: PlaceDraft.at(const GeoPoint(-22.901, -43.218), 'Ponto A'),
        pairs: [
          PairDraft(
            id: planner.newPairId(),
            pickup: const PlaceDraft(lat: -22.904, lng: -43.177, text: 'Coleta'),
            dropoff: const PlaceDraft(lat: -22.967, lng: -43.179, text: 'Entrega'),
          ),
        ],
      ),
    );
    await planner.compute();
    final body = jsonDecode(captured!) as Map<String, dynamic>;
    expect(body['windows'], isNull);
    expect((body['items'] as List<dynamic>).length, 1);
    expect(body['departureAt'], isNotNull);
    expect(planner.result, isNotNull);
  });
}
