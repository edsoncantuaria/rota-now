/* Whether a geocoder row is about the street that was typed. A provider answers "Rua Cleudes da
 * Silva 111" with any other "… da Silva" that has a number 111: those rows must not pass.
 *
 * - The query names a street when its first segment starts with a street type (Rua, Av., …) or
 *   carries a house number. Then every significant word of it has to be in the row's street or
 *   name; words after the first may also be in the rest of the row (district, city).
 * - Otherwise it is a place, district or city: its words may be anywhere in the row. */

import { foldSpelling } from './spelling';

const STREET_TYPES = new Set(
  (
    'rua r avenida av estrada estr est travessa trav tv alameda al praca pca largo rodovia rod via ' +
    'viela beco ladeira servidao street st avenue ave road rd calle cl carrera'
  )
    .split(' ')
    .map(foldSpelling),
);
const CONNECTORS = new Set(['de', 'da', 'do', 'das', 'dos', 'e', 'del', 'la', 'las', 'los', 'of']);
const ABBREVIATIONS: Record<string, string> = {
  sra: 'senhora',
  sr: 'senhor',
  dr: 'doutor',
  dra: 'doutora',
  prof: 'professor',
  gen: 'general',
  cap: 'capitao',
  pres: 'presidente',
  sto: 'santo',
  sta: 'santa',
  mal: 'marechal',
  eng: 'engenheiro',
  cel: 'coronel',
  ten: 'tenente',
  gov: 'governador',
  sen: 'senador',
  dep: 'deputado',
};

const words = (text: string): string[] =>
  text
    // Before the accents go: "Iguaçu" is also written "Iguassu", not "Iguacu".
    .replace(/ç/gi, 's')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((word) => ABBREVIATIONS[word] ?? foldSpelling(word));

/** The words that tell one street from another. */
function significant(tokens: string[]): string[] {
  const rest = tokens.length > 1 && STREET_TYPES.has(tokens[0]!) ? tokens.slice(1) : tokens;
  const kept = rest.filter((word) => !CONNECTORS.has(word));
  return kept.length ? kept : rest;
}

export interface MatchableRow {
  label: string;
  street?: string;
  name?: string;
  district?: string;
  city?: string;
}

/** `partial` accepts an unfinished last word, as while the address is being typed. */
export function matchesStreet(
  typed: string,
  hasNumber: boolean,
  row: MatchableRow,
  partial = false,
): boolean {
  const tokens = words(typed);
  const wanted = significant(tokens);
  if (!wanted.length) return true;
  const namesStreet = hasNumber || (tokens.length > 1 && STREET_TYPES.has(tokens[0]!));
  const own = words([row.street, row.name].filter(Boolean).join(' ') || row.label);
  const around = [...own, ...words([row.label, row.district, row.city].filter(Boolean).join(' '))];
  return wanted.every((word, index) => {
    const where = namesStreet && index === 0 ? own : around;
    const open = partial && index === wanted.length - 1;
    return where.some((found) => (open ? found.startsWith(word) : found === word));
  });
}
