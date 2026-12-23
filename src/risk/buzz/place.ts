/*
 * Which area a mentions search is about. Only a neighborhood or city name leaves the server:
 * never a street, a house number or a customer's name.
 */

/** About 2 km of latitude. */
const CELL_DEG = 0.02;
const COARSE_DEG = 0.5;
const STREET =
  /^(r\.?|rua|av\.?|avenida|estr\.?|estrada|rod\.?|rodovia|pra[cç]a|praia|travessa|tv\.?|alameda|largo|beco|calle|street|road)\s/i;

export interface Place {
  /** Cache key: the area name inside a coarse cell, or a cell of about 2 km. */
  key: string;
  /** Neighborhood or city; empty when the text names none. */
  name: string;
  lat: number;
  lng: number;
}

const snap = (value: number, size: number): number =>
  Math.round(Math.round(value / size) * size * 100) / 100;

/** The last parts of an address that name an area: what follows the street and number. */
export function areaName(label: string): string {
  return label
    .split(/[,;–]| - /)
    .slice(1)
    .map((part) =>
      part
        .replace(/[^\p{L}\s'.-]/gu, ' ')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((part) => part.length > 2 && !STREET.test(part))
    .slice(-2)
    .join(', ')
    .slice(0, 60);
}

export function placeOf(lat: number, lng: number, label: string): Place {
  const name = areaName(label);
  const cell = { lat: snap(lat, CELL_DEG), lng: snap(lng, CELL_DEG) };
  const key = name
    ? `area:${name.toLowerCase()}@${snap(lat, COARSE_DEG)},${snap(lng, COARSE_DEG)}`
    : `cell:${cell.lat},${cell.lng}`;
  return { key, name, ...cell };
}
