/* Address search and reverse geocoding through a configurable provider: Nominatim (default, the
 * public OSM service; the usage policy asks for identification, one request per second and no
 * type-ahead), Photon or Mapbox, with Photon as fallback and ViaCEP for Brazilian postal codes.
 * Every provider is normalized to {label, lat, lng, number?, approximate?}. */
import { parseAddress, withNumber, type ParsedAddress } from '../domain/address';
import { matchesStreet } from '../domain/street-match';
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

/** Another street is never an answer, whatever number it has. */
const onTypedStreet = (
  rows: GeoResult[],
  { street, number }: ParsedAddress,
  partial = false,
): GeoResult[] => rows.filter((row) => matchesStreet(street, !!number, row, partial));

const atNumber = (rows: GeoResult[], number: string): GeoResult[] =>
  rows.filter((row) => row.number?.toLowerCase() === number.toLowerCase());

/** Keeps the typed number on street-level rows; another house's number is taken out first. */
const approximate = (rows: GeoResult[], number: string): GeoResult[] =>
  rows.map(({ number: other, ...row }) => {
    const parts = row.label.split(',').map((part) => part.trim());
    const street = parts.filter((part) => part !== other).join(', ');
    return { ...row, label: withNumber(street, number), approximate: true };
  });

/** The address without number and neighbourhood, for providers that choke on the full text. */
const streetAndCity = ({ street, city }: ParsedAddress): string =>
  [street, city].filter(Boolean).join(', ');

async function resolve(config: GeocodeConfig, query: string): Promise<GeoResult[] | null> {
  const parsed = await withCep(config, parseAddress(query));
  const { street, number, city } = parsed;
  const matching = (rows: GeoResult[] | null) => rows && onTypedStreet(rows, parsed);
  if (!number) {
    const found = matching(
      await primary(config, parsed.cep && street ? `${street}, ${city}` : query),
    );
    if (found?.length || !config.fallbackUrl) return found;
    return matching(await photon(config, config.fallbackUrl, query)) ?? found;
  }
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
  if (onStreet.length) return approximate(onStreet, number);
  return failed ? null : [];
}

const cache = new Map<string, { at: number; rows: GeoResult[] }>();

async function cached(
  key: string,
  load: () => Promise<GeoResult[] | null>,
): Promise<GeoResult[] | null> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.rows;
  const rows = await load();
  if (rows?.length) {
    if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
    cache.set(key, { at: Date.now(), rows });
  }
  return rows;
}

const keyOf = (config: GeocodeConfig, kind: string, value: string): string =>
  `${kind}|${config.provider}|${config.url}|${value.toLowerCase()}`;

/** Searches one query. Null means every provider failed (the route answers 502). */
export function searchAddress(config: GeocodeConfig, query: string): Promise<GeoResult[] | null> {
  return cached(keyOf(config, 'q', query), () => resolve(config, query));
}

/** Type-ahead: never sent to the public Nominatim, whose policy forbids it. */
export function suggestAddress(config: GeocodeConfig, query: string): Promise<GeoResult[] | null> {
  return cached(keyOf(config, 's', query), () => suggest(config, query));
}

/** A suggestion is as honest as a full search about a street or number it could not find. */
async function suggest(config: GeocodeConfig, query: string): Promise<GeoResult[] | null> {
  const parsed = parseAddress(query);
  const { street, number } = parsed;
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
  const rows = await cached(keyOf(config, 'r', `${lat.toFixed(5)},${lng.toFixed(5)}`), async () => {
    const found = await reversePrimary(config, lat, lng);
    if (found?.length || !config.fallbackUrl) return found;
    return (await reversePhoton(config, config.fallbackUrl, lat, lng)) ?? found;
  });
  return rows && rows.map((row) => ({ ...row, lat, lng }));
}
