/* Address search and reverse geocoding through a configurable provider: Nominatim (default, the
 * public OSM service; the usage policy asks for identification, one request per second and no
 * type-ahead), Photon or Mapbox, with Photon as fallback and ViaCEP for Brazilian postal codes.
 * Every provider is normalized to {label, lat, lng, number?, approximate?}. */
import { parseAddress, withNumber, type ParsedAddress } from '../domain/address';
import { spellingVariants } from '../domain/spelling';
import { matchesStreet } from '../domain/street-match';
import { arcgis, google } from './geocode-precise';
import {
  DEFAULTS,
  fetchJson,
  nominatim,
  photon,
  primary,
  reversePhoton,
  reversePrimary,
  type GeocodeConfig,
  type GeoResult,
} from './geocode-providers';

export {
  geocodeConfig,
  knownProvider,
  userAgentFor,
  type GeocodeConfig,
  type GeoResult,
} from './geocode-providers';

const CACHE_MS = 60 * 60_000;
const CACHE_MAX = 500;

/** ViaCEP fills street and city for a postal code. */
async function withCep(config: GeocodeConfig, parsed: ParsedAddress): Promise<ParsedAddress> {
  if (!parsed.cep || !config.cepUrl) return parsed;
  const url = new URL(`/ws/${parsed.cep}/json/`, config.cepUrl);
  const data = (await fetchJson(config, url)) as {
    logradouro?: string;
    localidade?: string;
  } | null;
  if (!data?.logradouro) return parsed;
  const typedStreet = /^\d*$/.test(parsed.street) ? '' : parsed.street;
  return {
    ...parsed,
    street: data.logradouro,
    city: data.localidade ?? parsed.city,
    // "01310-100, 1578" leaves the number where the street would be.
    number: parsed.number || (typedStreet ? '' : parsed.street),
  };
}

/** Past this a search stops trying more spellings and answers with what it has. */
const BUDGET_MS = 9_000;

const sameNumber = (row: GeoResult, number: string): boolean =>
  row.number?.toLowerCase() === number.toLowerCase();

/** Rows naming more of what was typed after the street (district, city) come first. */
function byPlace(rows: GeoResult[], query: string): GeoResult[] {
  const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
  const typed = query
    .split(',')
    .slice(1)
    .map(fold)
    .filter((part) => part.length > 2 && !/^\d/.test(part));
  const hits = (row: GeoResult) => {
    const said = fold([row.label, row.district, row.city].join(' '));
    return typed.filter((part) => said.includes(part)).length;
  };
  return [...rows].sort((x, y) => hits(y) - hits(x));
}

/**
 * Google, then Esri. `house` holds the rows at the typed number; `rest` the other rows on the
 * typed street, kept in case nobody knows the number.
 */
async function precise(
  config: GeocodeConfig,
  query: string,
  parsed: ParsedAddress,
): Promise<{ house: GeoResult[]; rest: GeoResult[] }> {
  const { street, number, city, cep } = parsed;
  // The CEP lookup may have filled the street in.
  const text =
    cep && street ? [`${street}, ${number}`, city, cep].filter(Boolean).join(', ') : query;
  let rest: GeoResult[] = [];
  for (const provider of [google, arcgis]) {
    const rows = onTypedStreet((await provider(config, text)) ?? [], parsed);
    const house = rows.filter((row) => row.precision === 'house' && sameNumber(row, number));
    if (house.length) return { house: byPlace(house, query), rest };
    if (!rest.length) rest = rows;
  }
  return { house: [], rest };
}

/** Another street is never an answer, whatever number it has. */
const onTypedStreet = (
  rows: GeoResult[],
  { street, number }: ParsedAddress,
  partial = false,
): GeoResult[] => rows.filter((row) => matchesStreet(street, !!number, row, partial));

const atNumber = (rows: GeoResult[], number: string): GeoResult[] =>
  rows.filter((row) => sameNumber(row, number));

/** Keeps the typed number on street-level rows; another house's number is taken out first. */
const approximate = (rows: GeoResult[], number: string): GeoResult[] =>
  rows.map(({ number: other, ...row }) => {
    const parts = row.label.split(',').map((part) => part.trim());
    const street = parts.filter((part) => part !== other).join(', ');
    return { ...row, label: withNumber(street, number), approximate: true, precision: 'street' };
  });

/** The address without number and neighbourhood, for providers that choke on the full text. */
const streetAndCity = ({ street, city }: ParsedAddress): string =>
  [street, city].filter(Boolean).join(', ');

/** The same search under the other ways the street is written (Souza, Sousa). */
async function respelled(
  config: GeocodeConfig,
  parsed: ParsedAddress,
  deadline: number,
): Promise<GeoResult[]> {
  for (const street of spellingVariants(parsed.street)) {
    if (Date.now() >= deadline) break;
    const text = streetAndCity({ ...parsed, street });
    const rows = await (config.fallbackUrl
      ? photon(config, config.fallbackUrl, text)
      : primary(config, text));
    const found = onTypedStreet(rows ?? [], parsed);
    if (found.length) return found;
  }
  return [];
}

/** A search without a house number: a street, a district, a landmark. */
async function resolvePlace(
  config: GeocodeConfig,
  query: string,
  parsed: ParsedAddress,
): Promise<GeoResult[] | null> {
  const deadline = Date.now() + BUDGET_MS;
  const matching = (rows: GeoResult[] | null) => rows && onTypedStreet(rows, parsed);
  const fromGoogle = matching(await google(config, query));
  if (fromGoogle?.length) return fromGoogle;
  const text = parsed.cep && parsed.street ? `${parsed.street}, ${parsed.city}` : query;
  let found = matching(await primary(config, text));
  if (!found?.length && config.fallbackUrl)
    found = matching(await photon(config, config.fallbackUrl, query)) ?? found;
  if (found?.length || found === null) return found;
  return respelled(config, parsed, deadline);
}

async function resolveHouse(
  config: GeocodeConfig,
  query: string,
  parsed: ParsedAddress,
): Promise<GeoResult[] | null> {
  const deadline = Date.now() + BUDGET_MS;
  const { street, number, city } = parsed;
  const known = await precise(config, query, parsed);
  if (known.house.length) return known.house;
  const matching = (rows: GeoResult[] | null) => rows && onTypedStreet(rows, parsed);
  let failed = true;
  let onStreet: GeoResult[] = [];
  /** Runs one attempt; returns exact hits, otherwise remembers the first street-level ones. */
  const attempt = async (search: Promise<GeoResult[] | null>): Promise<GeoResult[]> => {
    const rows = matching(await search);
    if (rows) failed = false;
    if (rows?.length && !onStreet.length) onStreet = rows;
    return atNumber(rows ?? [], number);
  };
  if (config.provider === 'nominatim' && city) {
    const exact = await attempt(nominatim(config, { street: `${number} ${street}`, city }));
    if (exact.length) return exact;
  }
  // A structured answer on the street makes the free-text call to the same service redundant.
  if (!onStreet.length) {
    const exact = await attempt(primary(config, query));
    if (exact.length) return exact;
  }
  const { fallbackUrl } = config;
  if (fallbackUrl) {
    const exact = await attempt(photon(config, fallbackUrl, query));
    if (exact.length) return exact;
  }
  if (!onStreet.length) {
    // Different hosts, so both street-only searches run at once.
    const simpler = streetAndCity(parsed);
    const answers = await Promise.all([
      primary(config, simpler),
      fallbackUrl ? photon(config, fallbackUrl, simpler) : null,
    ]);
    // A missing fallback is not an answer: it must not turn "all failed" into "nothing found".
    for (const rows of fallbackUrl ? answers : answers.slice(0, 1)) {
      const exact = await attempt(Promise.resolve(rows));
      if (exact.length) return exact;
    }
  }
  // The geocoder that knew the street but not the number is closer than the middle of a segment.
  if (known.rest.length) return approximate(known.rest, number);
  if (!onStreet.length && !failed) onStreet = await respelled(config, parsed, deadline);
  if (onStreet.length) return approximate(onStreet, number);
  return failed ? null : [];
}

/** Rows of the free providers say their precision like the others. */
const labelled = (rows: GeoResult[]): GeoResult[] =>
  rows.map((row) => ({
    precision: row.number ? 'house' : row.street ? 'street' : 'area',
    source: 'osm',
    ...row,
  }));

async function resolve(config: GeocodeConfig, query: string): Promise<GeoResult[] | null> {
  const parsed = await withCep(config, parseAddress(query));
  const rows = parsed.number
    ? await resolveHouse(config, query, parsed)
    : await resolvePlace(config, query, parsed);
  return rows && labelled(rows);
}

const cache = new Map<string, { at: number; rows: GeoResult[] }>();

function remember(key: string, rows: GeoResult[]): void {
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
  cache.set(key, { at: Date.now(), rows });
}

/**
 * Memory, then the database when `lasting` is given, then the providers. Only answers that
 * `lasting` accepts are stored: a street-only answer may be one outage away from the door.
 */
async function cached(
  config: GeocodeConfig,
  key: string,
  load: () => Promise<GeoResult[] | null>,
  lasting?: (rows: GeoResult[]) => boolean,
): Promise<GeoResult[] | null> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.rows;
  const stored = lasting && (await config.store?.read(key));
  if (stored) {
    remember(key, stored);
    return stored;
  }
  const rows = await load();
  if (rows?.length) {
    remember(key, rows);
    if (lasting?.(rows)) await config.store?.write(key, rows);
  }
  return rows;
}

const keyOf = (config: GeocodeConfig, kind: string, value: string): string =>
  `${kind}|${config.provider}|${config.url}|${config.googleKey ? 'g' : ''}|${config.arcgisUrl}|${value}`;

/** Case, accents, commas and spacing do not make another address; the number is kept apart. */
export function normalizedAddress(query: string): string {
  const { number } = parseAddress(query);
  const words = query
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  const at = number ? words.indexOf(number.toLowerCase()) : -1;
  if (at >= 0) words.splice(at, 1);
  return `${words.join(' ')}#${number.toLowerCase()}`;
}

/** A number typed must be a number found. */
const lastingFor = (query: string) => (rows: GeoResult[]) =>
  !parseAddress(query).number || rows[0]?.precision === 'house';

/** Searches one query. Null means every provider failed (the route answers 502). */
export function searchAddress(config: GeocodeConfig, query: string): Promise<GeoResult[] | null> {
  const key = keyOf(config, 'q', normalizedAddress(query));
  return cached(config, key, () => resolve(config, query), lastingFor(query));
}

/** Type-ahead: never sent to the public Nominatim, whose policy forbids it. */
export async function suggestAddress(
  config: GeocodeConfig,
  query: string,
): Promise<GeoResult[] | null> {
  const parsed = parseAddress(query);
  const load = async () => {
    const rows = await suggest(config, query, parsed);
    return rows && labelled(rows);
  };
  // A door already found by a full search answers the suggestion too.
  if (parsed.number) {
    const found = await config.store?.read(keyOf(config, 'q', normalizedAddress(query)));
    if (found) return found;
  }
  const key = keyOf(config, 's', query.toLowerCase());
  return cached(config, key, load, parsed.number ? lastingFor(query) : undefined);
}

/** A suggestion is as honest as a full search about a street or number it could not find. */
async function suggest(
  config: GeocodeConfig,
  query: string,
  parsed: ParsedAddress,
): Promise<GeoResult[] | null> {
  const { street, number } = parsed;
  if (number) {
    const { house } = await precise(config, query, parsed);
    if (house.length) return house;
  }
  const answer = await typeAhead(config, query);
  const found = answer && onTypedStreet(answer, parsed, true);
  if (!number) return found;
  let rows = found;
  if (!rows?.length && street) {
    const simpler = await typeAhead(config, streetAndCity(parsed));
    rows = simpler ? onTypedStreet(simpler, parsed, true) : found;
  }
  if (!rows) return null;
  const exact = atNumber(rows, number);
  return exact.length ? exact : approximate(rows, number);
}

async function typeAhead(config: GeocodeConfig, query: string): Promise<GeoResult[] | null> {
  if (config.fallbackUrl) return photon(config, config.fallbackUrl, query);
  if (config.url.startsWith(DEFAULTS['nominatim']!)) return [];
  return primary(config, query);
}

/** Address at a map point. The point itself is kept: only the text comes from the provider. */
export async function reverseAddress(
  config: GeocodeConfig,
  lat: number,
  lng: number,
): Promise<GeoResult[] | null> {
  const key = keyOf(config, 'r', `${lat.toFixed(5)},${lng.toFixed(5)}`);
  const rows = await cached(config, key, async () => {
    const found = await reversePrimary(config, lat, lng);
    if (found?.length || !config.fallbackUrl) return found;
    return (await reversePhoton(config, config.fallbackUrl, lat, lng)) ?? found;
  });
  return rows && rows.map((row) => ({ ...row, lat, lng }));
}
