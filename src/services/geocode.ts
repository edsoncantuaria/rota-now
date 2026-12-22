/* Address search and reverse geocoding through a configurable provider: Nominatim (default, the
 * public OSM service; the usage policy asks for identification, one request per second and no
 * type-ahead), Photon or Mapbox, with Photon as fallback and ViaCEP for Brazilian postal codes.
 * Every provider is normalized to {label, lat, lng, number?, approximate?}. */
import { parseAddress, withNumber, type ParsedAddress } from '../domain/address';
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

const atNumber = (rows: GeoResult[], number: string): GeoResult[] =>
  rows.filter((row) => row.number?.toLowerCase() === number.toLowerCase());

const approximate = (rows: GeoResult[], number: string): GeoResult[] =>
  rows.map((row) => ({
    ...row,
    label: withNumber(row.label, number),
    approximate: true,
  }));

async function resolve(config: GeocodeConfig, query: string): Promise<GeoResult[] | null> {
  const parsed = await withCep(config, parseAddress(query));
  const { street, number, city } = parsed;
  if (!number) {
    const found = await primary(config, parsed.cep && street ? `${street}, ${city}` : query);
    if (found?.length || !config.fallbackUrl) return found;
    return (await photon(config, config.fallbackUrl, query)) ?? found;
  }
  let failed = true;
  let onStreet: GeoResult[] = [];
  /** Runs one attempt; returns exact hits, otherwise remembers the first street-level ones. */
  const attempt = async (search: Promise<GeoResult[] | null>): Promise<GeoResult[]> => {
    const rows = await search;
    if (rows) failed = false;
    if (rows?.length && !onStreet.length) onStreet = rows;
    return atNumber(rows ?? [], number);
  };
  if (config.provider === 'nominatim' && city) {
    const exact = await attempt(nominatim(config, { street: `${number} ${street}`, city }));
    if (exact.length) return exact;
  }
  const exact = await attempt(primary(config, query));
  if (exact.length) return exact;
  if (config.fallbackUrl) {
    const other = await attempt(photon(config, config.fallbackUrl, query));
    if (other.length) return other;
  }
  if (!onStreet.length) await attempt(primary(config, [street, city].filter(Boolean).join(', ')));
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
  return cached(keyOf(config, 's', query), async () => {
    const found = await typeAhead(config, query);
    const { number } = parseAddress(query);
    if (!found || !number) return found;
    // A suggestion is as honest as a full search about a number it could not find.
    const exact = atNumber(found, number);
    return exact.length ? exact : approximate(found, number);
  });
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
