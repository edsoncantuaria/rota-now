/// One address of the planner: postal code first, free fields always editable, and one way of
/// pinning it at a time (locate what was typed, the map or the device's location).
library;

import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../app_scope.dart';
import '../core/i18n.dart';
import '../core/theme.dart';
import '../data/api.dart';
import '../models/address.dart';
import '../models/models.dart';
import '../models/planner_models.dart';
import 'common.dart';
import 'truck_loader.dart';

const _suggestDelay = Duration(milliseconds: 600);

const _maxLength = {
  'street': 100,
  'houseNumber': 12,
  'complement': 60,
  'district': 60,
  'city': 60,
  'uf': 2,
  'reference': 120,
};

enum _CepState { idle, loading, notFound, failed }

class _CepMask extends TextInputFormatter {
  @override
  TextEditingValue formatEditUpdate(TextEditingValue oldValue, TextEditingValue newValue) {
    var digits = newValue.text.replaceAll(RegExp(r'\D'), '');
    if (digits.length > 8) digits = digits.substring(0, 8);
    final text = maskCep(digits);
    return TextEditingValue(
      text: text,
      selection: TextSelection.collapsed(offset: text.length),
    );
  }
}

class AddressEditor extends StatefulWidget {
  const AddressEditor({
    super.key,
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
  State<AddressEditor> createState() => _AddressEditorState();
}

class _AddressEditorState extends State<AddressEditor> {
  late PlaceDraft _place = widget.place;
  late final Map<String, TextEditingController> _fields = {
    for (final key in _maxLength.keys) key: TextEditingController(text: _part(key)),
    'cep': TextEditingController(text: maskCep(widget.place.parts.cep)),
  };
  final _cepFocus = FocusNode();
  final _numberFocus = FocusNode();
  final _streetFocus = FocusNode();
  _CepState _cep = _CepState.idle;
  bool _searching = false;
  bool _missed = false;
  String? _failure;
  List<PlaceSuggestion>? _results;
  late String _how = widget.place.fromMap ? 'map' : 'type';
  Timer? _delay;
  // Only the latest request may answer: typing, choosing or searching again outdates the rest.
  int _request = 0;
  int _cepRequest = 0;

  String _part(String key) => _valueOf(widget.place.parts, key);

  static String _valueOf(AddressParts parts, String key) => switch (key) {
    'street' => parts.street,
    'houseNumber' => parts.houseNumber,
    'complement' => parts.complement,
    'district' => parts.district,
    'city' => parts.city,
    'uf' => parts.uf,
    _ => parts.reference,
  };

  void _forget() {
    _request += 1;
    _delay?.cancel();
    _searching = false;
    _missed = false;
    _failure = null;
    _results = null;
  }

  void _emit(PlaceDraft next) {
    _place = next;
    widget.onChanged(next);
  }

  void _sync() {
    for (final entry in _fields.entries) {
      final value = entry.key == 'cep'
          ? maskCep(_place.parts.cep)
          : _valueOf(_place.parts, entry.key);
      if (entry.value.text != value) entry.value.text = value;
    }
  }

  @override
  void didUpdateWidget(covariant AddressEditor oldWidget) {
    super.didUpdateWidget(oldWidget);
    _place = widget.place;
    _sync();
  }

  @override
  void initState() {
    super.initState();
    _cepFocus.addListener(() {
      final digits = _place.parts.cep;
      if (!_cepFocus.hasFocus && digits.isNotEmpty && digits.length < 8 && mounted) {
        setState(() => _cep = _CepState.notFound);
      }
    });
  }

  @override
  void dispose() {
    _delay?.cancel();
    for (final controller in _fields.values) {
      controller.dispose();
    }
    _cepFocus.dispose();
    _numberFocus.dispose();
    _streetFocus.dispose();
    super.dispose();
  }

  void _choose(String how) {
    setState(() {
      _how = how;
      _forget();
    });
    if (how == 'map') widget.onPickOnMap();
    if (how == 'mine') _useLocation();
  }

  void _useLocation() {
    final scope = AppScope.of(context);
    final position = scope.controller.position;
    if (position == null) {
      showSnack(context, AppStrings.of(context)('pod.gpsWaiting'));
      return;
    }
    _emit(_place.atPoint(position));
    scope.planner.describe(position);
  }

  void _typedCep(String text) {
    final digits = text.replaceAll(RegExp(r'\D'), '');
    if (digits == _place.parts.cep) return;
    _cepRequest += 1;
    setState(() {
      _forget();
      _cep = _CepState.idle;
    });
    _emit(_place.edit(_place.parts.copyWith(cep: digits)));
    if (digits.length == 8) _lookupCep(digits);
  }

  Future<void> _lookupCep(String digits) async {
    final planner = AppScope.of(context).planner;
    final request = ++_cepRequest;
    setState(() => _cep = _CepState.loading);
    try {
      final found = await planner.api.cep(digits);
      if (!mounted || request != _cepRequest) return;
      final keepFocus = _cepFocus.hasFocus;
      final parts = _place.parts;
      String or(String value, String typed) => value.isEmpty ? typed : value;
      setState(() {
        _cep = _CepState.idle;
        _forget();
      });
      _emit(
        _place.edit(
          parts.copyWith(
            cep: found.cep,
            street: or(found.street, parts.street),
            district: or(found.district, parts.district),
            city: or(found.city, parts.city),
            uf: or(found.uf, parts.uf),
          ),
        ),
      );
      _sync();
      // The number is the next thing to type; a city-wide code still lacks the street.
      if (keepFocus) (found.street.isEmpty ? _streetFocus : _numberFocus).requestFocus();
    } on ApiException catch (failure) {
      if (!mounted || request != _cepRequest) return;
      setState(
        () => _cep = failure.code == 'cep_not_found' || failure.code == 'invalid_data'
            ? _CepState.notFound
            : _CepState.failed,
      );
    }
  }

  void _typed(String key, String value) {
    final parts = _place.parts;
    setState(_forget);
    _emit(
      _place.edit(switch (key) {
        'street' => parts.copyWith(street: value),
        'houseNumber' => parts.copyWith(houseNumber: value),
        'complement' => parts.copyWith(complement: value),
        'district' => parts.copyWith(district: value),
        'city' => parts.copyWith(city: value),
        'uf' => parts.copyWith(uf: value.toUpperCase()),
        _ => parts.copyWith(reference: value),
      }),
    );
    if (key != 'street' || _how != 'type' || value.trim().length < 4) return;
    _delay = Timer(_suggestDelay, _suggest);
  }

  Future<void> _suggest() async {
    final parts = _place.parts;
    final query = [
      parts.street,
      parts.houseNumber,
      parts.city,
    ].where((part) => part.trim().isNotEmpty).join(', ');
    await _search(query, suggest: true);
  }

  Future<void> _locate() => _search(_place.parts.searchQuery(), suggest: false);

  Future<void> _search(String query, {required bool suggest}) async {
    final planner = AppScope.of(context).planner;
    setState(() {
      _forget();
      _searching = true;
    });
    final request = _request;
    final outcome = await planner.searchPlaces(query, suggest: suggest);
    if (!mounted || request != _request) return;
    final error = outcome.error;
    final answered = error == null || error == 'planner.noResults';
    setState(() {
      _searching = false;
      if (!answered) {
        _failure = AppStrings.of(context).errorText(error);
      } else if (suggest) {
        _results = outcome.results;
      } else {
        _missed = outcome.results.isEmpty;
      }
    });
    if (answered && !suggest && outcome.results.isNotEmpty) {
      _emit(_place.pinnedAt(outcome.results.first));
    }
  }

  void _pick(PlaceSuggestion picked) {
    setState(_forget);
    FocusScope.of(context).unfocus();
    _emit(_place.withSuggestion(picked));
    _sync();
  }

  Widget _field(AppStrings t, String key, {FocusNode? focus}) => TextField(
    key: Key(key == 'street' ? 'place-${widget.id}' : '$key-${widget.id}'),
    controller: _fields[key],
    focusNode: focus,
    textCapitalization: key == 'uf' ? TextCapitalization.characters : TextCapitalization.words,
    textInputAction: TextInputAction.next,
    inputFormatters: [LengthLimitingTextInputFormatter(_maxLength[key])],
    decoration: InputDecoration(labelText: t('address.$key'), isDense: true),
    onChanged: (value) => _typed(key, value),
  );

  Widget _busy(String key, String text, TextStyle style) => Padding(
    key: Key(key),
    padding: const EdgeInsets.only(top: 4),
    child: Row(
      children: [
        const TruckLoader.inline(),
        const SizedBox(width: 6),
        Flexible(child: Text(text, style: style)),
      ],
    ),
  );

  List<Widget> _cepAnswers(AppStrings t, AppPalette palette, TextStyle small) => [
    if (_cep == _CepState.loading)
      _busy('cepSearching-${widget.id}', t('address.cepSearching'), small),
    if (_cep == _CepState.notFound)
      Padding(
        key: Key('cepNotFound-${widget.id}'),
        padding: const EdgeInsets.only(top: 4),
        child: Text(t('address.cepNotFound'), style: small),
      ),
    if (_cep == _CepState.failed) ...[
      Padding(
        padding: const EdgeInsets.only(top: 4),
        child: Text(
          t('address.cepFailed'),
          style: AppText.bodyStyle(context, size: 11.5, color: palette.danger),
        ),
      ),
      Align(
        alignment: Alignment.centerLeft,
        child: TextButton.icon(
          key: Key('cepRetry-${widget.id}'),
          onPressed: () => _lookupCep(_place.parts.cep),
          icon: const Icon(Icons.refresh, size: 16),
          label: Text(t('common.retry')),
        ),
      ),
    ],
  ];

  /// Under the fields: locating, nothing on the map, a failure or the pinned summary.
  List<Widget> _answers(AppStrings t, AppPalette palette, TextStyle small) {
    final mapExit = widget.showMapPick ? () => _choose('map') : widget.onMapExit;
    final parts = _place.parts;
    final canLocate = parts.street.trim().isNotEmpty && parts.city.trim().isNotEmpty;
    final nearby = mapExit == null
        ? null
        : OutlinedButton.icon(
            key: Key('mapExit-${widget.id}'),
            onPressed: mapExit,
            icon: const Icon(Icons.map_outlined, size: 16),
            label: Text(t('address.markNearby')),
          );
    return [
      if (_searching) _busy('searching-${widget.id}', t('planner.searching'), small),
      if (_how == 'type' && !_place.located && canLocate && !_missed && _failure == null) ...[
        const SizedBox(height: 6),
        OutlinedButton.icon(
          key: Key('search-${widget.id}'),
          onPressed: _searching ? null : _locate,
          icon: const Icon(Icons.my_location, size: 16),
          label: Text(t('address.locate')),
        ),
      ],
      if (_missed && !_place.located) ...[
        Padding(
          padding: const EdgeInsets.symmetric(vertical: 4),
          child: Text(t('address.notOnMap'), style: AppText.bodyStyle(context, size: 12)),
        ),
        ?nearby,
      ],
      if (_failure != null && !_place.located) ...[
        Padding(
          padding: const EdgeInsets.only(top: 4),
          child: Text(
            _failure!,
            style: AppText.bodyStyle(context, size: 11.5, color: palette.danger),
          ),
        ),
        Wrap(
          spacing: 6,
          children: [
            TextButton.icon(
              key: Key('retry-${widget.id}'),
              onPressed: _locate,
              icon: const Icon(Icons.refresh, size: 16),
              label: Text(t('common.retry')),
            ),
            ?nearby,
          ],
        ),
      ],
      if (_place.located) _summary(t, palette, small),
    ];
  }

  Widget _summary(AppStrings t, AppPalette palette, TextStyle small) => Padding(
    key: Key('placeValue-${widget.id}'),
    padding: const EdgeInsets.only(top: 6),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Icon(Icons.check_circle_outline, size: 18, color: palette.route),
        const SizedBox(width: 8),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(_place.text, style: AppText.bodyStyle(context, size: 13)),
              if (_place.parts.reference.isNotEmpty)
                Text('${t('address.reference')}: ${_place.parts.reference}', style: small),
              Text(t(_place.fromMap ? 'address.markedOnMap' : 'address.located'), style: small),
              if (_place.approximate)
                Text(t('planner.approximate'), key: Key('approximate-${widget.id}'), style: small),
            ],
          ),
        ),
      ],
    ),
  );

  @override
  Widget build(BuildContext context) {
    final t = AppStrings.of(context);
    final palette = context.palette;
    final small = AppText.bodyStyle(context, size: 11.5, color: palette.soft);
    final ways = ['type', if (widget.showMapPick) 'map', if (widget.showLocation) 'mine'];
    final results = _results;
    const gap = SizedBox(height: 8);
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
        ],
        if (_how != 'type' && !_place.located)
          Text(t(_how == 'map' ? 'planner.pickOnMap' : 'pod.gpsWaiting'), style: small),
        gap,
        TextField(
          key: Key('cep-${widget.id}'),
          controller: _fields['cep'],
          focusNode: _cepFocus,
          keyboardType: TextInputType.number,
          inputFormatters: [_CepMask()],
          decoration: InputDecoration(
            labelText: t('address.cep'),
            hintText: '00000-000',
            isDense: true,
          ),
          onChanged: _typedCep,
        ),
        ..._cepAnswers(t, palette, small),
        gap,
        _field(t, 'street', focus: _streetFocus),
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
        if (results != null && PlaceSuggestion.creditFor(results).isNotEmpty)
          Align(
            alignment: Alignment.centerRight,
            child: Text(PlaceSuggestion.creditFor(results), style: small),
          ),
        gap,
        Row(
          children: [
            SizedBox(width: 96, child: _field(t, 'houseNumber', focus: _numberFocus)),
            const SizedBox(width: 6),
            Expanded(child: _field(t, 'complement')),
          ],
        ),
        gap,
        _field(t, 'district'),
        gap,
        Row(
          children: [
            Expanded(child: _field(t, 'city')),
            const SizedBox(width: 6),
            SizedBox(width: 72, child: _field(t, 'uf')),
          ],
        ),
        gap,
        _field(t, 'reference'),
        ..._answers(t, palette, small),
        if (widget.windows) ...[
          const SizedBox(height: 6),
          Row(
            children: [
              Expanded(
                child: SmallField(
                  fieldKey: Key('ready-${widget.id}'),
                  label: t('planner.readyShort'),
                  hint: 'HH:MM',
                  value: widget.place.readyFrom,
                  onChanged: (value) => _emit(_place.copyWith(readyFrom: value)),
                ),
              ),
              const SizedBox(width: 6),
              Expanded(
                child: SmallField(
                  fieldKey: Key('due-${widget.id}'),
                  label: t('planner.dueShort'),
                  hint: 'HH:MM',
                  value: widget.place.dueBy,
                  onChanged: (value) => _emit(_place.copyWith(dueBy: value)),
                ),
              ),
              if (widget.showDwell) ...[
                const SizedBox(width: 6),
                SizedBox(
                  width: 72,
                  child: SmallField(
                    fieldKey: Key('dwell-${widget.id}'),
                    label: t('planner.dwell'),
                    hint: '3',
                    value: widget.place.dwell,
                    numeric: true,
                    onChanged: (value) => _emit(_place.copyWith(dwell: value)),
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

/// A short time or minutes box.
class SmallField extends StatefulWidget {
  const SmallField({
    super.key,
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
  State<SmallField> createState() => _SmallFieldState();
}

class _SmallFieldState extends State<SmallField> {
  late final TextEditingController _controller = TextEditingController(text: widget.value);

  @override
  void didUpdateWidget(covariant SmallField oldWidget) {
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
