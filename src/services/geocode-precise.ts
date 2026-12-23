/*
 * Providers that know house numbers: Google (when the server has a key) and the Esri World
 * Geocoder. Each answer says how precise it is; a failure is null and the caller falls back.
 */
import { cepDigits, ufOf } from '../domain/address-fields';
import { fetchJson, type GeocodeConfig, type GeoResult } from './geocode-providers';

export const ARCGIS_URL = 'https://geocode.arcgis.com';
export const GOOGLE_URL = 'https://maps.googleapis.com';
/** Short: these run before the free providers and must not hold the screen. */
const PRECISE_TIMEOUT_MS = 3_500;
const MIN_SCORE = 90;
const HOUSE_TYPES = new Set(['PointAddress', 'StreetAddress', 'StreetAddressExt', 'Subaddress']);

const pieces = (found: Record<string, string | undefined>): Partial<GeoResult> =>
  Object.fromEntries(Object.entries(found).filter(([, value]) => value));

interface ArcgisCandidate {
  address?: string;
  score?: number;
  location?: { x?: number; y?: number };
  attributes?: Record<string, string | undefined>;
}

function fromArcgis(candidate: ArcgisCandidate): GeoResult | null {
  const { x, y } = candidate.location ?? {};
  const a = candidate.attributes ?? {};
  const type = a['Addr_type'] ?? '';
  const house = HOUSE_TYPES.has(type);
  if (typeof x !== 'number' || typeof y !== 'number' || (candidate.score ?? 0) < MIN_SCORE)
    return null;
  if (!house && type !== 'StreetName') return null;
  const street = [a['StPreType'], a['StName']].filter(Boolean).join(' ');
  if (!street) return null;
  const number = house ? a['AddNum'] : undefined;
  const cep = cepDigits(a['Postal'] ?? '');
  // The neighbourhood is often only in the written address; it tells twin streets apart.
  const second = candidate.address?.split(', ')[1];
  const district = a['Nbrhd'] || (second && second !== a['City'] ? second : undefined);
  return {
    label: [street, number, district, a['City']].filter(Boolean).join(', '),
    lat: y,
    lng: x,
    precision: number ? 'house' : 'street',
    source: 'arcgis',
    ...pieces({
      number,
      street,
      district,
      city: a['City'],
      uf: ufOf(a['RegionAbbr']),
      cep: cep.length === 8 ? cep : '',
    }),
  };
}

export async function arcgis(config: GeocodeConfig, query: string): Promise<GeoResult[] | null> {
  if (!config.arcgisUrl) return null;
  const url = new URL(
    '/arcgis/rest/services/World/GeocodeServer/findAddressCandidates',
    config.arcgisUrl,
  );
  const params = {
    SingleLine: `${query}, Brasil`,
    countryCode: 'BRA',
    maxLocations: '5',
    outFields: 'Addr_type,AddNum,StPreType,StName,Nbrhd,City,RegionAbbr,Postal',
    // Prefers, among equal matches, the one near the region the business works in.
    location: `${config.near.lng},${config.near.lat}`,
    f: 'json',
    // With an account the results may be stored; see docs/decisions.md.
    ...(config.arcgisToken ? { token: config.arcgisToken, forStorage: 'true' } : {}),
  };
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const data = (await fetchJson(config, url, PRECISE_TIMEOUT_MS)) as {
    candidates?: ArcgisCandidate[];
  } | null;
  return data?.candidates
    ? data.candidates.map(fromArcgis).filter((row): row is GeoResult => row !== null)
    : null;
}

interface GoogleRow {
  formatted_address?: string;
  types?: string[];
  geometry?: { location?: { lat?: number; lng?: number }; location_type?: string };
  address_components?: { long_name: string; short_name: string; types: string[] }[];
}

function fromGoogle(row: GoogleRow): GeoResult | null {
  const { lat, lng } = row.geometry?.location ?? {};
  if (typeof lat !== 'number' || typeof lng !== 'number') return null;
  const part = (type: string) => row.address_components?.find((c) => c.types.includes(type));
  const street = part('route')?.long_name;
  const number = part('street_number')?.long_name;
  const district = (part('sublocality_level_1') ?? part('sublocality'))?.long_name;
  const city = (part('administrative_area_level_2') ?? part('locality'))?.long_name;
  const cep = cepDigits(part('postal_code')?.long_name ?? '');
  const onHouse = ['ROOFTOP', 'RANGE_INTERPOLATED'].includes(row.geometry?.location_type ?? '');
  const precision = number && onHouse ? 'house' : street ? 'street' : 'area';
  return {
    label: street
      ? [street, number, district, city].filter(Boolean).join(', ')
      : (row.formatted_address ?? ''),
    lat,
    lng,
    precision,
    source: 'google',
    ...pieces({
      number: precision === 'house' ? number : undefined,
      street,
      district,
      city,
      uf: ufOf(part('administrative_area_level_1')?.short_name),
      cep: cep.length === 8 ? cep : '',
    }),
  };
}

/** Null on any refusal (bad key, quota), so the free providers take over. */
export async function google(config: GeocodeConfig, query: string): Promise<GeoResult[] | null> {
  if (!config.googleKey) return null;
  const url = new URL('/maps/api/geocode/json', config.googleUrl);
  const params = {
    address: query,
    components: 'country:BR',
    region: 'br',
    language: 'pt-BR',
    key: config.googleKey,
  };
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const data = (await fetchJson(config, url, PRECISE_TIMEOUT_MS)) as {
    status?: string;
    results?: GoogleRow[];
  } | null;
  if (data?.status === 'ZERO_RESULTS') return [];
  if (data?.status !== 'OK') return null;
  return (data.results ?? []).map(fromGoogle).filter((row): row is GeoResult => row !== null);
}
