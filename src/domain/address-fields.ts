/* The structured address, shared by the server and the web app. `address` columns stay as the
 * composed display text; these are the pieces behind it. The house number is `houseNumber`
 * because `number` already names a load. */

export const ADDRESS_KEYS = [
  'cep',
  'street',
  'houseNumber',
  'complement',
  'district',
  'city',
  'uf',
  'reference',
] as const;

export type AddressKey = (typeof ADDRESS_KEYS)[number];
export type AddressParts = Record<AddressKey, string>;

export const ADDRESS_MAX: Record<AddressKey, number> = {
  cep: 9,
  street: 100,
  houseNumber: 12,
  complement: 60,
  district: 60,
  city: 60,
  uf: 2,
  reference: 120,
};

/** Longest composed address kept in the display column. */
export const ADDRESS_TEXT_MAX = 200;

type Source = Partial<Record<AddressKey, unknown>>;

export const emptyParts = (): AddressParts => ({
  cep: '',
  street: '',
  houseNumber: '',
  complement: '',
  district: '',
  city: '',
  uf: '',
  reference: '',
});

/** Every key, taken from any object that carries some of them. */
export function partsOf(source: Source): AddressParts {
  const parts = emptyParts();
  for (const key of ADDRESS_KEYS) {
    const value = source[key];
    if (typeof value === 'string') parts[key] = value;
  }
  return parts;
}

/** Only the pieces that say something, for request bodies and responses. */
export function filledParts(source: Source): Partial<AddressParts> {
  return Object.fromEntries(Object.entries(partsOf(source)).filter(([, v]) => v.trim()));
}

export const cepDigits = (value: string): string => value.replace(/\D/g, '').slice(0, 8);

/** 21745680 → 21745-680; partial input keeps what was typed. */
export function maskCep(value: string): string {
  const digits = cepDigits(value);
  return digits.length > 5 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits;
}

const joined = (parts: string[], separator: string): string =>
  parts
    .map((part) => part.trim())
    .filter(Boolean)
    .join(separator);

/**
 * "Rua X, 111, apto 2, Bairro, Cidade - UF, CEP 00000-000". The reference point is left out on
 * purpose: it is internal and the composed text is shown on public tracking.
 */
export function composeAddress(source: Source): string {
  const p = partsOf(source);
  const city = joined([p.city, p.uf], ' - ');
  const cep = cepDigits(p.cep);
  const postal = cep ? `CEP ${maskCep(cep)}` : '';
  return joined([p.street, p.houseNumber, p.complement, p.district, city, postal], ', ').slice(
    0,
    ADDRESS_TEXT_MAX,
  );
}

/** The text a geocoder is asked about: no complement, reference or postal code. */
export function searchQuery(source: Source): string {
  const p = partsOf(source);
  const city = joined([p.city, p.uf], ' - ');
  return joined([p.street, p.houseNumber, p.district, city], ', ').slice(0, 120);
}

const STATES: Record<string, string> = {
  acre: 'AC',
  alagoas: 'AL',
  amapa: 'AP',
  amazonas: 'AM',
  bahia: 'BA',
  ceara: 'CE',
  'distrito federal': 'DF',
  'espirito santo': 'ES',
  goias: 'GO',
  maranhao: 'MA',
  'mato grosso': 'MT',
  'mato grosso do sul': 'MS',
  'minas gerais': 'MG',
  para: 'PA',
  paraiba: 'PB',
  parana: 'PR',
  pernambuco: 'PE',
  piaui: 'PI',
  'rio de janeiro': 'RJ',
  'rio grande do norte': 'RN',
  'rio grande do sul': 'RS',
  rondonia: 'RO',
  roraima: 'RR',
  'santa catarina': 'SC',
  'sao paulo': 'SP',
  sergipe: 'SE',
  tocantins: 'TO',
};

/** Two-letter state from a provider's "BR-RJ", "RJ" or "Rio de Janeiro"; '' when unknown. */
export function ufOf(value: string | undefined): string {
  const text = (value ?? '').trim();
  const code = /^(?:BR-)?([A-Za-z]{2})$/.exec(text);
  if (code) return code[1]!.toUpperCase();
  return STATES[text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()] ?? '';
}
