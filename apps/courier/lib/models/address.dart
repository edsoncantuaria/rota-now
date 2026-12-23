/// The structured address (mirrors src/domain/address-fields.ts).
library;

class AddressParts {
  const AddressParts({
    this.cep = '',
    this.street = '',
    this.houseNumber = '',
    this.complement = '',
    this.district = '',
    this.city = '',
    this.uf = '',
    this.reference = '',
  });

  factory AddressParts.fromJson(Object? json) {
    final map = json is Map ? json : const <String, dynamic>{};
    String read(String key) => map[key] is String ? map[key] as String : '';
    return AddressParts(
      cep: read('cep'),
      street: read('street'),
      houseNumber: read('houseNumber'),
      complement: read('complement'),
      district: read('district'),
      city: read('city'),
      uf: read('uf'),
      reference: read('reference'),
    );
  }

  /// 8 digits, without the dash.
  final String cep;
  final String street;
  final String houseNumber;
  final String complement;
  final String district;
  final String city;
  final String uf;
  final String reference;

  /// Only the pieces that say something.
  Map<String, String> toJson() => {
    for (final entry in {
      'cep': cep,
      'street': street,
      'houseNumber': houseNumber,
      'complement': complement,
      'district': district,
      'city': city,
      'uf': uf,
      'reference': reference,
    }.entries)
      if (entry.value.trim().isNotEmpty) entry.key: entry.value,
  };

  AddressParts copyWith({
    String? cep,
    String? street,
    String? houseNumber,
    String? complement,
    String? district,
    String? city,
    String? uf,
    String? reference,
  }) => AddressParts(
    cep: cep ?? this.cep,
    street: street ?? this.street,
    houseNumber: houseNumber ?? this.houseNumber,
    complement: complement ?? this.complement,
    district: district ?? this.district,
    city: city ?? this.city,
    uf: uf ?? this.uf,
    reference: reference ?? this.reference,
  );

  /// The display text; the reference point is not part of it.
  String compose() => _joined([
    street,
    houseNumber,
    complement,
    district,
    _joined([city, uf], ' - '),
    if (cep.length == 8) 'CEP ${maskCep(cep)}',
  ], ', ');

  /// What a geocoder is asked about.
  String searchQuery() {
    final query = _joined([street, houseNumber, district, _joined([city, uf], ' - ')], ', ');
    return query.length > 120 ? query.substring(0, 120) : query;
  }

  /// Shown apart when the composed address does not carry them (no street of its own).
  String get apart => street.isEmpty ? _joined([houseNumber, complement], ', ') : '';
}

String _joined(List<String> parts, String separator) =>
    parts.map((part) => part.trim()).where((part) => part.isNotEmpty).join(separator);

String maskCep(String digits) =>
    digits.length > 5 ? '${digits.substring(0, 5)}-${digits.substring(5)}' : digits;

/// Street, number and city out of a provider label such as "Rua X, 111, Bairro, Cidade".
({String street, String number, String city}) parseLabel(String label) {
  final segments = label
      .split(',')
      .map((part) => part.trim())
      .where((part) => part.isNotEmpty)
      .toList();
  final street = segments.isEmpty ? '' : segments.first;
  var rest = segments.skip(1).toList();
  var number = '';
  if (rest.isNotEmpty && RegExp(r'^\d{1,6}[A-Za-z]?$').hasMatch(rest.first)) {
    number = rest.first;
    rest = rest.sublist(1);
  }
  final places = rest.where(
    (part) => !RegExp(r'^(brasil|brazil|[A-Z]{2})$', caseSensitive: false).hasMatch(part),
  );
  return (street: street, number: number, city: places.isEmpty ? '' : places.last);
}
