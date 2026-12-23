/* Splits a typed Brazilian-style address into street, house number, city and postal code. */

export interface ParsedAddress {
  street: string;
  number: string;
  city: string;
  cep: string;
}

const NUMBER = /^(?:n[º°.o]?\s*)?(\d{1,6}[A-Za-z]?)$/i;
const TRAILING_NUMBER = /^(\S+\s+.*?\S)\s+(?:n[º°.o]?\s*)?(\d{1,6}[A-Za-z]?)$/i;
const CEP = /(?:\bCEP:?\s*)?\b(\d{5})-?(\d{3})\b/i;
const NOT_A_CITY = /^(brasil|brazil|[A-Z]{2})$/i;

export function parseAddress(query: string): ParsedAddress {
  const cepMatch = CEP.exec(query);
  const cep = cepMatch ? `${cepMatch[1]}${cepMatch[2]}` : '';
  const segments = query
    .replace(CEP, '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
  let street = segments[0] ?? '';
  let rest = segments.slice(1);
  let number = '';
  const own = NUMBER.exec(rest[0] ?? '');
  if (own) {
    number = own[1] ?? '';
    rest = rest.slice(1);
  } else {
    const trailing = TRAILING_NUMBER.exec(street);
    if (trailing) {
      street = trailing[1] ?? street;
      number = trailing[2] ?? '';
    }
  }
  const last = rest.filter((part) => !NOT_A_CITY.test(part)).at(-1) ?? '';
  const city = last.replace(/\s*[-/]\s*[A-Z]{2}$/, '');
  return { street, number, city, cep };
}

/** Puts the typed house number after the street when the geocoder's label lacks it. */
export function withNumber(label: string, number: string): string {
  if (!number) return label;
  const parts = label.split(',').map((part) => part.trim());
  if (parts.includes(number)) return label;
  return [parts[0], number, ...parts.slice(1)].join(', ');
}
