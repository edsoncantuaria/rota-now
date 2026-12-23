import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../app_scope.dart';
import '../core/geo.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../models/models.dart';
import '../models/planner_models.dart';
import '../state/planner_controller.dart';
import '../widgets/app_map.dart';
import '../widgets/common.dart';
import '../widgets/vehicles.dart';
import 'route_tab.dart';

/// Sheet answer asking for the map instead of an address.
const _toMap = 'map';

class _Picking {
  const _Picking(this.mode, {this.id});

  final String mode;
  final String? id;
}

class PlannerTab extends StatefulWidget {
  const PlannerTab({super.key, this.onStartNavigation});

  final VoidCallback? onStartNavigation;

  @override
  State<PlannerTab> createState() => _PlannerTabState();
}

class _PlannerTabState extends State<PlannerTab> {
  _Picking? _picking;

  /// How new pairs and stops are added: typing the addresses or tapping the map.
  bool _addOnMap = false;

  void _startPicking(_Picking picking, PlannerController planner) {
    planner.clearResult();
    setState(() => _picking = picking);
  }

  void _onMapTap(GeoPoint point, PlannerController planner) {
    final picking = _picking;
    if (picking == null) return;
    final draft = planner.draft;
    switch (picking.mode) {
      case 'start':
        final current = draft.start;
        planner.updateDraft(
          (d) => d.copyWith(
            start: current.copyWith(
              lat: point.lat,
              lng: point.lng,
              text: formatLatLng(point),
            ),
          ),
        );
        setState(() => _picking = null);
      case 'end':
        planner.updateDraft(
          (d) => d.copyWith(
            endMode: 'end',
            end: PlaceDraft(lat: point.lat, lng: point.lng, text: formatLatLng(point)),
          ),
        );
        setState(() => _picking = null);
      case 'newPairPickup':
        final id = planner.newPairId();
        planner.updateDraft(
          (d) => d.copyWith(
            pairs: [
              ...d.pairs,
              PairDraft(id: id, pickup: PlaceDraft.at(point), dropoff: const PlaceDraft()),
            ],
          ),
        );
        setState(() => _picking = _Picking('newPairDropoff', id: id));
        showSnack(context, AppStrings.of(context)('planner.pickPairAdded'));
      case 'newPairDropoff':
        planner.updateDraft(
          (d) => d.copyWith(
            pairs: [
              for (final pair in d.pairs)
                if (pair.id == picking.id)
                  pair.copyWith(dropoff: PlaceDraft.at(point))
                else
                  pair,
            ],
          ),
        );
        setState(() => _picking = null);
      case 'newSinglePickup':
      case 'newSingleDropoff':
        final type = picking.mode == 'newSinglePickup' ? 'pickup' : 'dropoff';
        planner.updateDraft(
          (d) => d.copyWith(
            singles: [
              ...d.singles,
              SingleDraft(id: planner.newSingleId(), type: type, place: PlaceDraft.at(point)),
            ],
          ),
        );
        setState(() => _picking = null);
      case 'pairPickup':
        planner.updateDraft(
          (d) => d.copyWith(
            pairs: [
              for (final pair in d.pairs)
                if (pair.id == picking.id)
                  pair.copyWith(pickup: PlaceDraft.at(point))
                else
                  pair,
            ],
          ),
        );
        setState(() => _picking = null);
      case 'pairDropoff':
        planner.updateDraft(
          (d) => d.copyWith(
            pairs: [
              for (final pair in d.pairs)
                if (pair.id == picking.id)
                  pair.copyWith(dropoff: PlaceDraft.at(point))
                else
                  pair,
            ],
          ),
        );
        setState(() => _picking = null);
      case 'single':
        planner.updateDraft(
          (d) => d.copyWith(
            singles: [
              for (final single in d.singles)
                if (single.id == picking.id)
                  single.copyWith(place: PlaceDraft.at(point))
                else
                  single,
            ],
          ),
        );
        setState(() => _picking = null);
    }
  }

  String? _pickingLabel(AppStrings t) {
    final picking = _picking;
    if (picking == null) return null;
    return switch (picking.mode) {
      'start' => t('planner.pickStart'),
      'end' => t('planner.pickEnd'),
      'newPairPickup' => t('planner.pickPairPickup'),
      'newPairDropoff' => t('planner.pickPairDropoff'),
      'newSinglePickup' || 'newSingleDropoff' => t('planner.pickSingle'),
      'pairPickup' => t('planner.pickPairPickup'),
      'pairDropoff' => t('planner.pickPairDropoff'),
      _ => t('planner.pickSingle'),
    };
  }

  Future<void> _pickSingleTypeThenMap(PlannerController planner) async {
    final t = AppStrings.of(context);
    final type = await showModalBottomSheet<String>(
      context: context,
      builder: (sheetContext) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(t('planner.addSingleTitle'), style: AppText.displayStyle(sheetContext, size: 18)),
              const SizedBox(height: 8),
              OutlinedButton(
                key: const Key('singleMapPickup'),
                onPressed: () => Navigator.pop(sheetContext, 'pickup'),
                child: Text(t('planner.singlePickup')),
              ),
              const SizedBox(height: 8),
              OutlinedButton(
                key: const Key('singleMapDropoff'),
                onPressed: () => Navigator.pop(sheetContext, 'dropoff'),
                child: Text(t('planner.singleDropoff')),
              ),
            ],
          ),
        ),
      ),
    );
    if (type == null || !mounted) return;
    _startPicking(_Picking(type == 'pickup' ? 'newSinglePickup' : 'newSingleDropoff'), planner);
  }

  Future<void> _addPairByAddress(PlannerController planner) async {
    final result = await showModalBottomSheet<Object>(
      context: context,
      isScrollControlled: true,
      builder: (_) => _AddPairSheet(planner: planner),
    );
    if (!mounted) return;
    if (result == _toMap) return _startPicking(const _Picking('newPairPickup'), planner);
    if (result is! PairDraft) return;
    planner.updateDraft((d) => d.copyWith(pairs: [...d.pairs, result]));
  }

  Future<void> _addSingleByAddress(PlannerController planner) async {
    final result = await showModalBottomSheet<Object>(
      context: context,
      isScrollControlled: true,
      builder: (_) => _AddSingleSheet(planner: planner),
    );
    if (!mounted) return;
    if (result == _toMap) return _pickSingleTypeThenMap(planner);
    if (result is! SingleDraft) return;
    planner.updateDraft((d) => d.copyWith(singles: [...d.singles, result]));
  }

  @override
  Widget build(BuildContext context) {
    final scope = AppScope.of(context);
    final planner = scope.planner;
    final controller = scope.controller;
    final t = AppStrings.of(context);
    final palette = context.palette;
    return ListenableBuilder(
      listenable: planner,
      builder: (context, _) {
        final draft = planner.draft;
        final result = planner.result;
        final markers = <MapStopMarker>[];
        var polyline = const <GeoPoint>[];
        if (result != null) {
          var number = 1;
          for (final stop in result.stops) {
            final isTerminal = stop.type == 'start' || stop.type == 'end';
            markers.add(
              MapStopMarker(
                key: 'result-${stop.id}-${stop.order}',
                point: stop.point,
                badge: stop.type == 'start'
                    ? 'A'
                    : stop.type == 'end'
                        ? 'B'
                        : '$number',
                kind: stop.type == 'start'
                    ? MapStopKind.start
                    : stop.type == 'end'
                        ? MapStopKind.end
                        : mapKindFor(stop.type),
                label: stop.label,
                feasible: stop.feasible,
                reason: stop.reason,
              ),
            );
            if (!isTerminal) number += 1;
          }
          polyline = result.geometry.points;
        } else {
          if (draft.start.located) {
            markers.add(
              MapStopMarker(
                key: 'draft-start',
                point: draft.start.point!,
                badge: 'A',
                kind: MapStopKind.start,
                label: draft.start.text,
              ),
            );
          }
          if (draft.endMode == 'end' && draft.end.located) {
            markers.add(
              MapStopMarker(
                key: 'draft-end',
                point: draft.end.point!,
                badge: 'B',
                kind: MapStopKind.end,
                label: draft.end.text,
              ),
            );
          }
          for (var i = 0; i < draft.pairs.length; i += 1) {
            final pair = draft.pairs[i];
            if (pair.pickup.located) {
              markers.add(
                MapStopMarker(
                  key: 'pair-pickup-${pair.id}',
                  point: pair.pickup.point!,
                  badge: '${i + 1}',
                  kind: MapStopKind.pickup,
                  label: pair.pickup.text,
                ),
              );
            }
            if (pair.dropoff.located) {
              markers.add(
                MapStopMarker(
                  key: 'pair-dropoff-${pair.id}',
                  point: pair.dropoff.point!,
                  badge: '${i + 1}',
                  kind: MapStopKind.dropoff,
                  label: pair.dropoff.text,
                ),
              );
            }
          }
          for (var i = 0; i < draft.singles.length; i += 1) {
            final single = draft.singles[i];
            if (single.place.located) {
              markers.add(
                MapStopMarker(
                  key: 'single-${single.id}',
                  point: single.place.point!,
                  badge: 'S${i + 1}',
                  kind: MapStopKind.single,
                  label: single.place.text,
                ),
              );
            }
          }
          polyline = const [];
        }
        final draftSignature = [
          if (draft.start.located) '${draft.start.lat},${draft.start.lng}',
          if (draft.endMode == 'end' && draft.end.located) '${draft.end.lat},${draft.end.lng}',
          for (final p in draft.pairs) ...[
            if (p.pickup.located) '${p.pickup.lat},${p.pickup.lng}',
            if (p.dropoff.located) '${p.dropoff.lat},${p.dropoff.lng}',
          ],
          for (final s in draft.singles)
            if (s.place.located) '${s.place.lat},${s.place.lng}',
        ].join('|');
        final fitKey = result != null
            ? 'result:${identityHashCode(result)}'
            : 'draft:$draftSignature';
        final pickingLabel = _pickingLabel(t);
        final mapHeight = (MediaQuery.sizeOf(context).height * 0.30).clamp(180.0, 280.0);
        return Column(
          children: [
            SizedBox(
              height: mapHeight,
              child: Stack(
                fit: StackFit.expand,
                children: [
                  CourierMap(
                    stops: markers,
                    polyline: polyline,
                    courierPosition: controller.position,
                    initialCenter: draft.start.point ?? controller.position,
                    fitKey: fitKey,
                    onTap: _picking == null ? null : (point) => _onMapTap(point, planner),
                    enableTiles: scope.enableMapTiles,
                    attributionAlignment: Alignment.bottomLeft,
                  ),
                  if (pickingLabel != null)
                    Positioned(
                      left: 10,
                      right: 10,
                      top: 10,
                      child: NoticeCard(
                        key: const Key('pickingBanner'),
                        tone: NoticeTone.info,
                        icon: Icons.touch_app_outlined,
                        message: pickingLabel,
                        actionLabel: t('planner.cancelPicking'),
                        onAction: () => setState(() => _picking = null),
                      ),
                    ),
                ],
              ),
            ),
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(14, 12, 14, 24),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Eyebrow(t('tab.planner')),
                              Text(t('planner.title'), style: AppText.displayStyle(context, size: 20)),
                            ],
                          ),
                        ),
                        TextButton(
                          key: const Key('clearPlan'),
                          onPressed: () {
                            setState(() => _picking = null);
                            planner.reset();
                          },
                          child: Text(t('planner.clear')),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Row(
                      children: [
                        Expanded(
                          child: Wrap(
                            spacing: 6,
                            children: [
                              ChoiceChip(
                                key: const Key('modeSimple'),
                                label: Text(t('planner.simple')),
                                selected: !draft.windows,
                                onSelected: (_) => planner.updateDraft((d) => d.copyWith(windows: false)),
                              ),
                              ChoiceChip(
                                key: const Key('modeWindows'),
                                label: Text(t('planner.windows')),
                                selected: draft.windows,
                                onSelected: (_) => planner.updateDraft((d) => d.copyWith(windows: true)),
                              ),
                            ],
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Wrap(
                      spacing: 6,
                      crossAxisAlignment: WrapCrossAlignment.center,
                      children: [
                        Text(t('planner.vehicle'), style: AppText.bodyStyle(context, size: 12, color: palette.soft)),
                        for (final id in fleetVehicles)
                          ChoiceChip(
                            key: Key('vehicle-$id'),
                            avatar: Icon(vehicleIcon(id), size: 16),
                            showCheckmark: false,
                            label: Text(t('vehicle.$id')),
                            selected: draft.vehicle == id,
                            onSelected: (_) => planner.updateDraft((d) => d.copyWith(vehicle: id)),
                          ),
                      ],
                    ),
                    if (draft.windows) ...[
                      const SizedBox(height: 10),
                      _SmallField(
                        fieldKey: const Key('departure'),
                        label: t('planner.departure'),
                        hint: t('planner.departureHint'),
                        value: draft.departure,
                        onChanged: (value) => planner.updateDraft((d) => d.copyWith(departure: value)),
                      ),
                    ],
                    const SizedBox(height: 14),
                    Text(t('planner.start'), style: AppText.bodyStyle(context, size: 13, weight: FontWeight.w600)),
                    const SizedBox(height: 6),
                    _PlaceEditor(
                      id: 'start',
                      place: draft.start,
                      windows: draft.windows,
                      showDwell: false,
                      showLocation: true,
                      showMapPick: true,
                      onChanged: (place) => planner.updateDraft((d) => d.copyWith(start: place)),
                      onPickOnMap: () => _startPicking(const _Picking('start'), planner),
                    ),
                    const SizedBox(height: 12),
                    Text(t('planner.endMode'), style: AppText.bodyStyle(context, size: 13, weight: FontWeight.w600)),
                    const SizedBox(height: 6),
                    Row(
                      children: [
                        Expanded(
                          child: ChoiceChip(
                            key: const Key('endReturn'),
                            label: Text(t('planner.return')),
                            selected: draft.endMode != 'end',
                            onSelected: (_) => planner.updateDraft((d) => d.copyWith(endMode: 'return')),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: ChoiceChip(
                            key: const Key('endAt'),
                            label: Text(t('planner.endAt')),
                            selected: draft.endMode == 'end',
                            onSelected: (_) => planner.updateDraft((d) => d.copyWith(endMode: 'end')),
                          ),
                        ),
                      ],
                    ),
                    if (draft.endMode == 'end') ...[
                      const SizedBox(height: 8),
                      _PlaceEditor(
                        id: 'end',
                        place: draft.end,
                        windows: draft.windows,
                        showDwell: false,
                        showMapPick: true,
                        onChanged: (place) => planner.updateDraft((d) => d.copyWith(end: place)),
                        onPickOnMap: () => _startPicking(const _Picking('end'), planner),
                      ),
                    ],
                    const SizedBox(height: 16),
                    Text(t('planner.addBy'), style: AppText.bodyStyle(context, size: 13, weight: FontWeight.w600)),
                    const SizedBox(height: 6),
                    Wrap(
                      spacing: 6,
                      children: [
                        for (final onMap in const [false, true])
                          ChoiceChip(
                            key: Key(onMap ? 'addByMap' : 'addByType'),
                            label: Text(t(onMap ? 'planner.how.map' : 'planner.how.type')),
                            selected: _addOnMap == onMap,
                            onSelected: (_) => setState(() {
                              _addOnMap = onMap;
                              _picking = null;
                            }),
                          ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            t('planner.pairs'),
                            style: AppText.bodyStyle(context, size: 13, weight: FontWeight.w600),
                          ),
                        ),
                        TextButton.icon(
                          key: Key(_addOnMap ? 'addPairMap' : 'addPairAddress'),
                          onPressed: () => _addOnMap
                              ? _startPicking(const _Picking('newPairPickup'), planner)
                              : _addPairByAddress(planner),
                          icon: const Icon(Icons.add, size: 18),
                          label: Text(t('planner.addPair')),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    for (var i = 0; i < draft.pairs.length; i += 1)
                      _PairCard(
                        key: ValueKey(draft.pairs[i].id),
                        index: i,
                        pair: draft.pairs[i],
                        windows: draft.windows,
                        onChanged: (pair) => planner.updateDraft(
                          (d) => d.copyWith(
                            pairs: [for (final item in d.pairs) if (item.id == pair.id) pair else item],
                          ),
                        ),
                        onRemove: () => planner.updateDraft(
                          (d) => d.copyWith(pairs: d.pairs.where((item) => item.id != draft.pairs[i].id).toList()),
                        ),
                        onPickPickup: () => _startPicking(
                          _Picking('pairPickup', id: draft.pairs[i].id),
                          planner,
                        ),
                        onPickDropoff: () => _startPicking(
                          _Picking('pairDropoff', id: draft.pairs[i].id),
                          planner,
                        ),
                      ),
                    const SizedBox(height: 14),
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            t('planner.singles'),
                            style: AppText.bodyStyle(context, size: 13, weight: FontWeight.w600),
                          ),
                        ),
                        TextButton.icon(
                          key: Key(_addOnMap ? 'addSingleMap' : 'addSingleAddress'),
                          onPressed: () => _addOnMap
                              ? _pickSingleTypeThenMap(planner)
                              : _addSingleByAddress(planner),
                          icon: const Icon(Icons.add, size: 18),
                          label: Text(t('planner.addSingle')),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    for (var i = 0; i < draft.singles.length; i += 1)
                      _SingleCard(
                        key: ValueKey(draft.singles[i].id),
                        index: i,
                        single: draft.singles[i],
                        windows: draft.windows,
                        onChanged: (single) => planner.updateDraft(
                          (d) => d.copyWith(
                            singles: [
                              for (final item in d.singles) if (item.id == single.id) single else item,
                            ],
                          ),
                        ),
                        onRemove: () => planner.updateDraft(
                          (d) => d.copyWith(singles: d.singles.where((item) => item.id != draft.singles[i].id).toList()),
                        ),
                        onPick: () => _startPicking(
                          _Picking('single', id: draft.singles[i].id),
                          planner,
                        ),
                      ),
                    if (planner.draftError != null) ...[
                      const SizedBox(height: 8),
                      NoticeCard(
                        key: const Key('plannerDraftError'),
                        tone: NoticeTone.danger,
                        message: t(planner.draftError!),
                      ),
                    ],
                    if (planner.errorCode != null) ...[
                      const SizedBox(height: 8),
                      NoticeCard(
                        key: const Key('plannerError'),
                        tone: NoticeTone.danger,
                        message: t.errorText(planner.errorCode),
                      ),
                    ],
                    const SizedBox(height: 14),
                    LoadingButton(
                      key: const Key('calculateRoute'),
                      label: t('planner.calculate'),
                      busyLabel: t('planner.calculating'),
                      icon: Icons.auto_awesome,
                      busy: planner.busy,
                      onPressed: planner.compute,
                    ),
                    if (result != null) ...[
                      const SizedBox(height: 16),
                      _PlanResultPanel(
                        result: result,
                        onStart: () {
                          controller.startPlannerNavigation(result);
                          widget.onStartNavigation?.call();
                        },
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ],
        );
      },
    );
  }
}

const _suggestDelay = Duration(milliseconds: 600);

class _PlaceEditor extends StatefulWidget {
  const _PlaceEditor({
    required this.id,
    required this.place,
    required this.windows,
    required this.onChanged,
    required this.onPickOnMap,
    this.showDwell = true,
    this.showLocation = false,
    this.showMapPick = true,
    this.onMapExit,
  });

  final String id;
  final PlaceDraft place;
  final bool windows;
  final bool showDwell;
  final bool showLocation;
  final bool showMapPick;
  final ValueChanged<PlaceDraft> onChanged;
  final VoidCallback onPickOnMap;

  /// Leaves a sheet, which has no map of its own, to pick the point on the planner map.
  final VoidCallback? onMapExit;

  @override
  State<_PlaceEditor> createState() => _PlaceEditorState();
}

class _PlaceEditorState extends State<_PlaceEditor> {
  late final TextEditingController _text = TextEditingController(text: widget.place.text);
  bool _searching = false;
  String? _problem;
  /// The problem came from the provider: offer to try again.
  bool _failed = false;
  List<PlaceSuggestion>? _results;
  String _how = 'type';
  Timer? _delay;
  // Only the latest request may answer: typing, choosing or searching again outdates the rest.
  int _request = 0;

  void _forget() {
    _request += 1;
    _delay?.cancel();
    _searching = false;
    _problem = null;
    _failed = false;
    _results = null;
  }

  void _useLocation() {
    final position = AppScope.of(context).controller.position;
    if (position == null) {
      showSnack(context, AppStrings.of(context)('pod.gpsWaiting'));
      return;
    }
    setState(_forget);
    _text.text = formatLatLng(position);
    widget.onChanged(
      widget.place.copyWith(lat: position.lat, lng: position.lng, text: formatLatLng(position)),
    );
  }

  void _choose(String how) {
    setState(() {
      _how = how;
      _forget();
    });
    if (how == 'map') widget.onPickOnMap();
    if (how == 'mine') _useLocation();
  }

  @override
  void didUpdateWidget(covariant _PlaceEditor oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.place.text != _text.text) {
      _forget();
      _text.text = widget.place.text;
    }
  }

  @override
  void dispose() {
    _delay?.cancel();
    _text.dispose();
    super.dispose();
  }

  void _typed(String value) {
    setState(_forget);
    widget.onChanged(widget.place.copyWith(text: value, clearCoords: true));
    if (value.trim().length < 4) return;
    _delay = Timer(_suggestDelay, () => _search(suggest: true));
  }

  Future<void> _search({bool suggest = false}) async {
    final planner = AppScope.of(context).planner;
    setState(() {
      _forget();
      _searching = true;
    });
    final request = _request;
    final outcome = await planner.searchPlaces(_text.text, suggest: suggest);
    if (!mounted || request != _request) return;
    final t = AppStrings.of(context);
    final error = outcome.error;
    setState(() {
      _searching = false;
      if (error == null || error == 'planner.noResults') {
        _results = outcome.results;
      } else if (error.startsWith('planner.')) {
        _problem = t(error);
      } else {
        _problem = t.errorText(error);
        _failed = true;
      }
    });
  }

  void _pick(PlaceSuggestion picked) {
    setState(_forget);
    FocusScope.of(context).unfocus();
    _text.text = picked.label;
    widget.onChanged(
      widget.place.copyWith(
        lat: picked.lat,
        lng: picked.lng,
        text: picked.label,
        approximate: picked.approximate,
      ),
    );
  }

  /// Visible under the field: searching, the suggestions, nothing found or a way out of an error.
  List<Widget> _answers(AppStrings t, AppPalette palette) {
    final small = AppText.bodyStyle(context, size: 11.5, color: palette.soft);
    final warn = AppText.bodyStyle(context, size: 11.5, color: palette.danger);
    final mapExit = widget.showMapPick ? () => _choose('map') : widget.onMapExit;
    final results = _results;
    return [
      if (_searching)
        Padding(
          key: Key('searching-${widget.id}'),
          padding: const EdgeInsets.only(top: 4),
          child: Text(t('planner.searching'), style: small),
        ),
      if (results != null && results.isEmpty)
        Padding(
          padding: const EdgeInsets.only(top: 4),
          child: Text(t('planner.noResults'), style: small),
        ),
      if (results != null)
        for (var i = 0; i < results.length; i += 1)
          ListTile(
            key: Key('suggestion-${widget.id}-$i'),
            dense: true,
            contentPadding: EdgeInsets.zero,
            leading: const Icon(Icons.place_outlined, size: 18),
            title: Text(results[i].label),
            subtitle: results[i].approximate
                ? Text(t('planner.approximate'), style: small)
                : null,
            onTap: () => _pick(results[i]),
          ),
      if (_problem != null)
        Padding(
          padding: const EdgeInsets.only(top: 4),
          child: Text(_problem!, style: warn),
        ),
      if (_failed || (results != null && results.isEmpty))
        Wrap(
          spacing: 6,
          children: [
            if (_failed)
              TextButton.icon(
                key: Key('retry-${widget.id}'),
                onPressed: _search,
                icon: const Icon(Icons.refresh, size: 16),
                label: Text(t('common.retry')),
              ),
            if (mapExit != null)
              TextButton.icon(
                key: Key('mapExit-${widget.id}'),
                onPressed: mapExit,
                icon: const Icon(Icons.map_outlined, size: 16),
                label: Text(t('planner.pickOnMap')),
              ),
          ],
        ),
      if (widget.place.approximate && widget.place.located)
        Padding(
          key: Key('approximate-${widget.id}'),
          padding: const EdgeInsets.only(top: 4),
          child: Text(t('planner.approximate'), style: small),
        ),
    ];
  }

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    final palette = context.palette;
    final ways = [
      'type',
      if (widget.showMapPick) 'map',
      if (widget.showLocation) 'mine',
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        if (ways.length > 1) ...[
          Wrap(
            spacing: 6,
            children: [
              for (final how in ways)
                ChoiceChip(
                  key: Key(switch (how) {
                    'map' => 'mapPick-${widget.id}',
                    'mine' => 'location-${widget.id}',
                    _ => 'type-${widget.id}',
                  }),
                  label: Text(t('planner.how.$how')),
                  selected: _how == how,
                  onSelected: (_) => _choose(how),
                ),
            ],
          ),
          const SizedBox(height: 4),
        ],
        if (_how == 'type')
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: TextField(
                  key: Key('place-${widget.id}'),
                  controller: _text,
                  decoration: InputDecoration(
                    hintText: t('planner.placeHint'),
                    isDense: true,
                    prefixIcon: widget.place.located
                        ? Icon(Icons.place_outlined, size: 18, color: palette.route)
                        : null,
                  ),
                  onChanged: _typed,
                  onSubmitted: (_) => _search(),
                ),
              ),
              const SizedBox(width: 4),
              IconButton(
                key: Key('search-${widget.id}'),
                tooltip: t('common.search'),
                onPressed: _searching ? null : _search,
                icon: _searching
                    ? const SizedBox(width: 16, height: 16, child: CircularProgressIndicator(strokeWidth: 2))
                    : const Icon(Icons.search, size: 20),
              ),
            ],
          )
        else
          Row(
            key: Key('placeValue-${widget.id}'),
            children: [
              Icon(
                widget.place.located ? Icons.check_circle_outline : Icons.more_horiz,
                size: 18,
                color: widget.place.located ? palette.route : palette.soft,
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  widget.place.located
                      ? widget.place.text
                      : t(_how == 'map' ? 'planner.pickOnMap' : 'pod.gpsWaiting'),
                  style: AppText.bodyStyle(context, size: 13),
                ),
              ),
            ],
          ),
        ..._answers(t, palette),
        if (widget.windows) ...[
          const SizedBox(height: 6),
          Row(
            children: [
              Expanded(
                child: _SmallField(
                  fieldKey: Key('ready-${widget.id}'),
                  label: t('planner.readyShort'),
                  hint: 'HH:MM',
                  value: widget.place.readyFrom,
                  onChanged: (value) => widget.onChanged(widget.place.copyWith(readyFrom: value)),
                ),
              ),
              const SizedBox(width: 6),
              Expanded(
                child: _SmallField(
                  fieldKey: Key('due-${widget.id}'),
                  label: t('planner.dueShort'),
                  hint: 'HH:MM',
                  value: widget.place.dueBy,
                  onChanged: (value) => widget.onChanged(widget.place.copyWith(dueBy: value)),
                ),
              ),
              if (widget.showDwell) ...[
                const SizedBox(width: 6),
                SizedBox(
                  width: 72,
                  child: _SmallField(
                    fieldKey: Key('dwell-${widget.id}'),
                    label: t('planner.dwell'),
                    hint: '3',
                    value: widget.place.dwell,
                    numeric: true,
                    onChanged: (value) => widget.onChanged(widget.place.copyWith(dwell: value)),
                  ),
                ),
              ],
            ],
          ),
        ],
      ],
    );
  }
}

class _SmallField extends StatefulWidget {
  const _SmallField({
    required this.fieldKey,
    required this.label,
    required this.hint,
    required this.value,
    required this.onChanged,
    this.numeric = false,
  });

  final Key fieldKey;
  final String label;
  final String hint;
  final String value;
  final ValueChanged<String> onChanged;
  final bool numeric;

  @override
  State<_SmallField> createState() => _SmallFieldState();
}

class _SmallFieldState extends State<_SmallField> {
  late final TextEditingController _controller = TextEditingController(text: widget.value);

  @override
  void didUpdateWidget(covariant _SmallField oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.value != _controller.text) {
      _controller.text = widget.value;
    }
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => TextField(
    key: widget.fieldKey,
    controller: _controller,
    keyboardType: widget.numeric ? TextInputType.number : TextInputType.datetime,
    inputFormatters: widget.numeric
        ? [FilteringTextInputFormatter.digitsOnly, LengthLimitingTextInputFormatter(3)]
        : [LengthLimitingTextInputFormatter(5)],
    style: AppText.monoStyle(context, size: 12, weight: FontWeight.w600),
    decoration: InputDecoration(
      labelText: widget.label,
      hintText: widget.hint,
      isDense: true,
      contentPadding: const EdgeInsets.symmetric(horizontal: 8, vertical: 8),
    ),
    onChanged: widget.onChanged,
  );
}

class _PairCard extends StatelessWidget {
  const _PairCard({
    super.key,
    required this.index,
    required this.pair,
    required this.windows,
    required this.onChanged,
    required this.onRemove,
    required this.onPickPickup,
    required this.onPickDropoff,
  });

  final int index;
  final PairDraft pair;
  final bool windows;
  final ValueChanged<PairDraft> onChanged;
  final VoidCallback onRemove;
  final VoidCallback onPickPickup;
  final VoidCallback onPickDropoff;

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: SheetPanel(
        padding: const EdgeInsets.all(10),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(
                  child: Eyebrow(t('planner.pairTitle', {'n': index + 1})),
                ),
                IconButton(
                  key: Key('removePair-${pair.id}'),
                  tooltip: t('planner.remove'),
                  onPressed: onRemove,
                  icon: const Icon(Icons.delete_outline, size: 18),
                  visualDensity: VisualDensity.compact,
                ),
              ],
            ),
            _PlaceEditor(
              id: 'pair-${pair.id}-pickup',
              place: pair.pickup,
              windows: windows,
              onChanged: (place) => onChanged(pair.copyWith(pickup: place)),
              onPickOnMap: onPickPickup,
            ),
            const SizedBox(height: 6),
            _PlaceEditor(
              id: 'pair-${pair.id}-dropoff',
              place: pair.dropoff,
              windows: windows,
              onChanged: (place) => onChanged(pair.copyWith(dropoff: place)),
              onPickOnMap: onPickDropoff,
            ),
          ],
        ),
      ),
    );
  }
}

class _SingleCard extends StatelessWidget {
  const _SingleCard({
    super.key,
    required this.index,
    required this.single,
    required this.windows,
    required this.onChanged,
    required this.onRemove,
    required this.onPick,
  });

  final int index;
  final SingleDraft single;
  final bool windows;
  final ValueChanged<SingleDraft> onChanged;
  final VoidCallback onRemove;
  final VoidCallback onPick;

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: SheetPanel(
        padding: const EdgeInsets.all(10),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Row(
              children: [
                Expanded(child: Eyebrow(t('planner.singleTitle', {'n': index + 1}))),
                IconButton(
                  key: Key('removeSingle-${single.id}'),
                  tooltip: t('planner.remove'),
                  onPressed: onRemove,
                  icon: const Icon(Icons.delete_outline, size: 18),
                  visualDensity: VisualDensity.compact,
                ),
              ],
            ),
            Wrap(
              spacing: 6,
              children: [
                ChoiceChip(
                  label: Text(t('planner.singlePickup')),
                  selected: single.type == 'pickup',
                  onSelected: (_) => onChanged(single.copyWith(type: 'pickup')),
                ),
                ChoiceChip(
                  label: Text(t('planner.singleDropoff')),
                  selected: single.type == 'dropoff',
                  onSelected: (_) => onChanged(single.copyWith(type: 'dropoff')),
                ),
              ],
            ),
            const SizedBox(height: 4),
            _PlaceEditor(
              id: 'single-${single.id}',
              place: single.place,
              windows: windows,
              onChanged: (place) => onChanged(single.copyWith(place: place)),
              onPickOnMap: onPick,
            ),
          ],
        ),
      ),
    );
  }
}

class _AddPairSheet extends StatefulWidget {
  const _AddPairSheet({required this.planner});

  final PlannerController planner;

  @override
  State<_AddPairSheet> createState() => _AddPairSheetState();
}

class _AddPairSheetState extends State<_AddPairSheet> {
  PlaceDraft _pickup = const PlaceDraft();
  PlaceDraft _dropoff = const PlaceDraft();
  String? _error;

  void _confirm() {
    final t = AppStrings.of(context);
    if (!_pickup.hasPlace || !_dropoff.hasPlace) {
      setState(() => _error = t('planner.addressMissing'));
      return;
    }
    Navigator.pop(
      context,
      PairDraft(id: widget.planner.newPairId(), pickup: _pickup, dropoff: _dropoff),
    );
  }

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(t('planner.addPairTitle'), style: AppText.displayStyle(context, size: 18)),
              const SizedBox(height: 10),
              Text(t('planner.pickupPlace'), style: AppText.bodyStyle(context, size: 12, weight: FontWeight.w600)),
              const SizedBox(height: 4),
              _PlaceEditor(
                id: 'sheet-pickup',
                place: _pickup,
                windows: false,
                showDwell: false,
                showMapPick: false,
                onMapExit: () => Navigator.pop(context, _toMap),
                onChanged: (place) => setState(() {
                  _pickup = place;
                  _error = null;
                }),
                onPickOnMap: () {},
              ),
              const SizedBox(height: 10),
              Text(t('planner.dropoffPlace'), style: AppText.bodyStyle(context, size: 12, weight: FontWeight.w600)),
              const SizedBox(height: 4),
              _PlaceEditor(
                id: 'sheet-dropoff',
                place: _dropoff,
                windows: false,
                showDwell: false,
                showMapPick: false,
                onMapExit: () => Navigator.pop(context, _toMap),
                onChanged: (place) => setState(() {
                  _dropoff = place;
                  _error = null;
                }),
                onPickOnMap: () {},
              ),
              if (_error != null) ...[
                const SizedBox(height: 8),
                NoticeCard(tone: NoticeTone.danger, message: _error!),
              ],
              const SizedBox(height: 12),
              FilledButton(
                key: const Key('addPairConfirm'),
                onPressed: _confirm,
                child: Text(t('common.add')),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _AddSingleSheet extends StatefulWidget {
  const _AddSingleSheet({required this.planner});

  final PlannerController planner;

  @override
  State<_AddSingleSheet> createState() => _AddSingleSheetState();
}

class _AddSingleSheetState extends State<_AddSingleSheet> {
  PlaceDraft _place = const PlaceDraft();
  String _type = 'dropoff';
  String? _error;

  void _confirm() {
    final t = AppStrings.of(context);
    if (!_place.hasPlace) {
      setState(() => _error = t('planner.addressMissing'));
      return;
    }
    Navigator.pop(
      context,
      SingleDraft(id: widget.planner.newSingleId(), type: _type, place: _place),
    );
  }

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.fromLTRB(16, 12, 16, 16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text(t('planner.addSingleTitle'), style: AppText.displayStyle(context, size: 18)),
              const SizedBox(height: 8),
              Wrap(
                spacing: 6,
                children: [
                  ChoiceChip(
                    label: Text(t('planner.singlePickup')),
                    selected: _type == 'pickup',
                    onSelected: (_) => setState(() => _type = 'pickup'),
                  ),
                  ChoiceChip(
                    label: Text(t('planner.singleDropoff')),
                    selected: _type == 'dropoff',
                    onSelected: (_) => setState(() => _type = 'dropoff'),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              _PlaceEditor(
                id: 'sheet-single',
                place: _place,
                windows: false,
                showDwell: false,
                showMapPick: false,
                onMapExit: () => Navigator.pop(context, _toMap),
                onChanged: (place) => setState(() {
                  _place = place;
                  _error = null;
                }),
                onPickOnMap: () {},
              ),
              if (_error != null) ...[
                const SizedBox(height: 8),
                NoticeCard(tone: NoticeTone.danger, message: _error!),
              ],
              const SizedBox(height: 12),
              FilledButton(
                key: const Key('addSingleConfirm'),
                onPressed: _confirm,
                child: Text(t('common.add')),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _PlanResultPanel extends StatelessWidget {
  const _PlanResultPanel({required this.result, required this.onStart});

  final PlanResult result;
  final VoidCallback onStart;

  String _reason(AppStrings t, PlanStop stop) {
    if (!stop.feasible && stop.reason.isNotEmpty) return stop.reason;
    if (!stop.feasible && stop.marginMin != null) {
      return t('planner.lateBy', {'min': stop.marginMin!.abs().round()});
    }
    final parts = <String>[];
    if (stop.waitMs >= 60000) {
      parts.add(t('planner.wait', {'min': (stop.waitMs / 60000).round()}));
    }
    if (stop.dueBy != null && stop.marginMin != null) {
      parts.add(t('planner.margin', {'min': stop.marginMin!.round()}));
    }
    return parts.join(' · ');
  }

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    final operational = result.operationalStops.length;
    return SheetPanel(
      key: const Key('planResult'),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(t('planner.result'), style: AppText.displayStyle(context, size: 18)),
          const SizedBox(height: 8),
          Row(
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Eyebrow(t('planner.distance')),
                    Text(formatDistance(result.distanceM), style: AppText.monoStyle(context, size: 15, weight: FontWeight.w700)),
                  ],
                ),
              ),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Eyebrow(t('planner.duration')),
                    Text(formatDuration(result.durationS), style: AppText.monoStyle(context, size: 15, weight: FontWeight.w700)),
                  ],
                ),
              ),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Eyebrow(t('planner.stops')),
                    Text('$operational', style: AppText.monoStyle(context, size: 15, weight: FontWeight.w700)),
                  ],
                ),
              ),
            ],
          ),
          if (!result.feasible) ...[
            const SizedBox(height: 8),
            NoticeCard(
              key: const Key('planInfeasible'),
              tone: NoticeTone.danger,
              title: t('planner.infeasible'),
              message: result.infeasibleReason.isEmpty
                  ? t('planner.infeasible')
                  : t('planner.infeasibleReason', {'reason': result.infeasibleReason}),
            ),
          ],
          if (result.geometrySource == 'geodesic') ...[
            const SizedBox(height: 8),
            NoticeCard(
              tone: NoticeTone.warning,
              message: t('planner.geodesic'),
            ),
          ],
          const SizedBox(height: 10),
          for (var i = 0; i < result.stops.length; i += 1) ...[
            _TimelineRow(
              index: i,
              stop: result.stops[i],
              reason: _reason(t, result.stops[i]),
            ),
          ],
          const SizedBox(height: 10),
          FilledButton.icon(
            key: const Key('startPlannerNav'),
            onPressed: onStart,
            icon: const Icon(Icons.navigation_outlined, size: 18),
            label: Text(t('planner.startNav')),
          ),
        ],
      ),
    );
  }
}

class _TimelineRow extends StatelessWidget {
  const _TimelineRow({required this.index, required this.stop, required this.reason});

  final int index;
  final PlanStop stop;
  final String reason;

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    final palette = context.palette;
    final terminal = stop.terminal;
    final badge = stop.type == 'start'
        ? 'A'
        : stop.type == 'end'
            ? 'B'
            : '$index';
    final color = !stop.feasible
        ? palette.danger
        : terminal
            ? palette.ink
            : stop.type == 'pickup'
                ? palette.route
                : palette.select;
    final foreground = !stop.feasible
        ? palette.dangerInk
        : terminal
            ? palette.paper
            : stop.type == 'pickup'
                ? palette.routeInk
                : Colors.white;
    final label = stop.type == 'start'
        ? '${t('planner.startLabel')} · ${stop.label}'
        : stop.type == 'end'
            ? '${t('planner.endLabel')} · ${stop.label}'
            : stop.label;
    return Padding(
      key: Key('timelineStop-$index'),
      padding: const EdgeInsets.only(bottom: 10),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          SizedBox(
            width: 42,
            child: Text(
              formatClock(stop.eta),
              style: AppText.monoStyle(context, size: 12, weight: FontWeight.w700),
            ),
          ),
          Container(
            width: 26,
            height: 26,
            alignment: Alignment.center,
            decoration: BoxDecoration(
              color: terminal ? color : palette.sheet,
              border: Border.all(color: color, width: 2),
              borderRadius: BorderRadius.circular(stop.type == 'pickup' ? 4 : 999),
            ),
            child: Text(
              badge,
              style: AppText.monoStyle(
                context,
                size: 10,
                weight: FontWeight.w700,
                color: terminal ? foreground : color,
              ),
            ),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(label, style: AppText.bodyStyle(context, size: 13, weight: FontWeight.w600)),
                if (!terminal)
                  Eyebrow(switch (stop.type) {
                    'pickup' => t('route.pickup'),
                    'dropoff' => t('route.dropoff'),
                    _ => t('planner.single'),
                  }),
                if (reason.isNotEmpty)
                  Text(
                    reason,
                    style: AppText.bodyStyle(
                      context,
                      size: 10.5,
                      weight: stop.feasible ? FontWeight.w400 : FontWeight.w700,
                      color: stop.feasible ? palette.soft : palette.danger,
                    ),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
