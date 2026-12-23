/* The providers themselves (Nominatim, Photon, Mapbox): configuration, requests and the
 * normalization of their answers to {label, lat, lng, number?}. */
import { cepDigits, ufOf } from '../domain/address-fields';

export const DEFAULTS: Record<string, string> = {
  nominatim: 'https://nominatim.openstreetmap.org',
  photon: 'https://photon.komoot.io',
  mapbox: 'https://api.mapbox.com',
};
const VIACEP = 'https://viacep.com.br';
const PUBLIC_SPACING_MS = 1_100;
const TIMEOUT_MS = 6_000;

export interface GeocodeConfig {
  provider: string;
  url: string;
  token: string;
  contact: string;
  /** Photon address used when the provider finds nothing and for type-ahead; empty = none. */
  fallbackUrl: string;
  cepUrl: string;
}

export interface GeoResult {
  label: string;
  lat: number;
  lng: number;
  /** House number the result is known to be at. */
  number?: string;
  /** The typed number was kept, but the point is only on the street. */
  approximate?: boolean;
  /** Pieces of the address, when the provider gives them. */
  street?: string;
  district?: string;
  city?: string;
  uf?: string;
  cep?: string;
  name?: string;
}

/** Only the pieces the provider actually sent. */
function pieces(found: Parts): Partial<GeoResult> {
  return Object.fromEntries(Object.entries(found).filter(([, value]) => value));
}

function addressPieces(address: Parts, name: string | undefined): Partial<GeoResult> {
  const cep = cepDigits(address['postcode'] ?? '');
  return pieces({
    name,
    street: address['road'] ?? address['pedestrian'] ?? address['street'],
    district: address['suburb'] ?? address['neighbourhood'] ?? address['district'],
    city: address['city'] ?? address['town'] ?? address['municipality'] ?? address['village'],
    uf: ufOf(address['ISO3166-2-lvl4'] ?? address['state']),
    cep: cep.length === 8 ? cep : '',
  });
}

export function geocodeConfig(env: {
  GEOCODE_PROVIDER?: string;
  GEOCODE_URL?: string;
  GEOCODE_TOKEN?: string;
  GEOCODE_CONTACT?: string;
  GEOCODE_FALLBACK_URL?: string;
  VIACEP_URL?: string;
}): GeocodeConfig {
  const provider = env.GEOCODE_PROVIDER || 'nominatim';
  // A custom provider address (self-hosted or a test double) never leaks to public services.
  const custom = !!env.GEOCODE_URL;
  return {
    provider,
    url: env.GEOCODE_URL || DEFAULTS[provider] || DEFAULTS['nominatim']!,
    token: env.GEOCODE_TOKEN ?? '',
    contact: env.GEOCODE_CONTACT ?? '',
    fallbackUrl:
      env.GEOCODE_FALLBACK_URL || (provider === 'nominatim' && !custom ? DEFAULTS['photon']! : ''),
    cepUrl: env.VIACEP_URL || (custom ? '' : VIACEP),
  };
}

export const knownProvider = (provider: string): boolean => provider in DEFAULTS;

/** The application identifies itself, as the public OSM services ask. */
export function userAgentFor(config: GeocodeConfig): string {
  return config.contact
    ? `RotaNow dispatch board (${config.contact})`
    : 'RotaNow dispatch board (unidentified deployment)';
}

let lane: Promise<void> = Promise.resolve();
let lastPublicCall = 0;

/** The public Nominatim accepts one request per second from an application. */
function politely(url: string): Promise<void> {
  if (!url.startsWith(DEFAULTS['nominatim']!)) return Promise.resolve();
  lane = lane.then(async () => {
    const wait = lastPublicCall + PUBLIC_SPACING_MS - Date.now();
    if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
    lastPublicCall = Date.now();
  });
  return lane;
}

export async function fetchJson(config: GeocodeConfig, url: URL): Promise<unknown | null> {
  try {
    await politely(url.toString());
    const res = await fetch(url.toString(), {
      headers: { 'user-agent': userAgentFor(config) },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return null;
    return (await res.json()) as unknown;
  } catch {
    return null;
  }
}

const num = (value: unknown): number | null => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

type Parts = Record<string, string | undefined>;

const unique = (parts: (string | undefined)[]): string[] =>
  parts.filter((part, i): part is string => !!part && parts.indexOf(part) === i);

function compose(address: Parts, name: string | undefined, fallback: string): string {
  const road = address['road'] ?? address['pedestrian'] ?? address['street'];
  if (!road) return fallback;
  return unique([
    name && name !== road ? name : undefined,
    road,
    address['house_number'] ?? address['housenumber'],
    address['suburb'] ?? address['neighbourhood'] ?? address['district'],
    address['city'] ?? address['town'] ?? address['municipality'] ?? address['village'],
  ]).join(', ');
}

interface NominatimRow {
  lat?: unknown;
  lon?: unknown;
  name?: string;
  display_name?: string;
  address?: Parts;
}

function fromNominatim(row: NominatimRow): GeoResult | null {
  const [lat, lng] = [num(row.lat), num(row.lon)];
  if (lat === null || lng === null) return null;
  const address = row.address ?? {};
  const number = address['house_number'];
  const label = compose(address, row.name, row.display_name ?? '');
  return { label, lat, lng, ...(number ? { number } : {}), ...addressPieces(address, row.name) };
}

interface PhotonFeature {
  geometry?: { coordinates?: unknown[] };
  properties?: Parts;
}

function fromPhoton(feature: PhotonFeature): GeoResult | null {
  const [lng, lat] = (feature.geometry?.coordinates ?? []).map(num);
  if (lat === null || lat === undefined || lng === null || lng === undefined) return null;
  const p = feature.properties ?? {};
  const plain = unique([p['name'], p['city'], p['state'], p['country']]).join(', ');
  const street = p['street'] ?? (p['housenumber'] ? p['name'] : undefined);
  const label = street ? compose({ ...p, road: street }, p['name'], plain) : plain;
  return {
    label,
    lat,
    lng,
    ...(p['housenumber'] ? { number: p['housenumber'] } : {}),
    ...addressPieces({ ...p, road: street }, p['name']),
  };
}

const present = (row: GeoResult | null): row is GeoResult => row !== null;

export async function nominatim(
  config: GeocodeConfig,
  params: Record<string, string>,
): Promise<GeoResult[] | null> {
  const url = new URL('/search', config.url);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('addressdetails', '1');
  url.searchParams.set('limit', '5');
  const data = await fetchJson(config, url);
  return Array.isArray(data) ? data.map(fromNominatim).filter(present) : null;
}

export async function photon(
  config: GeocodeConfig,
  base: string,
  query: string,
): Promise<GeoResult[] | null> {
  const url = new URL('/api', base);
  url.searchParams.set('q', query);
  url.searchParams.set('limit', '5');
  const data = (await fetchJson(config, url)) as { features?: PhotonFeature[] } | null;
  return data?.features ? data.features.map(fromPhoton).filter(present) : null;
}

interface MapboxFeature {
  place_name?: string;
  center?: number[];
  address?: string;
}

export async function mapbox(config: GeocodeConfig, query: string): Promise<GeoResult[] | null> {
  if (!config.token) return null;
  const url = new URL(`/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json`, config.url);
  url.searchParams.set('limit', '5');
  url.searchParams.set('access_token', config.token);
  const data = (await fetchJson(config, url)) as { features?: MapboxFeature[] } | null;
  if (!data?.features) return null;
  return data.features
    .map((f) => {
      const [lng, lat] = f.center ?? [];
      return lat !== undefined && lng !== undefined
        ? { label: f.place_name ?? '', lat, lng, ...(f.address ? { number: f.address } : {}) }
        : null;
    })
    .filter(present);
}

export function primary(config: GeocodeConfig, query: string): Promise<GeoResult[] | null> {
  if (config.provider === 'photon') return photon(config, config.url, query);
  if (config.provider === 'mapbox') return mapbox(config, query);
  return nominatim(config, { q: query });
}

export async function reversePhoton(
  config: GeocodeConfig,
  base: string,
  lat: number,
  lng: number,
): Promise<GeoResult[] | null> {
  const url = new URL('/reverse', base);
  url.searchParams.set('lat', String(lat));
  url.searchParams.set('lon', String(lng));
  const data = (await fetchJson(config, url)) as { features?: PhotonFeature[] } | null;
  return data?.features ? data.features.map(fromPhoton).filter(present) : null;
}

export async function reversePrimary(
  config: GeocodeConfig,
  lat: number,
  lng: number,
): Promise<GeoResult[] | null> {
  if (config.provider === 'photon') return reversePhoton(config, config.url, lat, lng);
  if (config.provider === 'mapbox') return mapbox(config, `${lng},${lat}`);
  const url = new URL('/reverse', config.url);
  url.searchParams.set('lat', String(lat));
  url.searchParams.set('lon', String(lng));
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('addressdetails', '1');
  url.searchParams.set('zoom', '18');
  const data = (await fetchJson(config, url)) as (NominatimRow & { error?: string }) | null;
  if (!data) return null;
  const row = data.error ? null : fromNominatim(data);
  return row ? [row] : [];
}
