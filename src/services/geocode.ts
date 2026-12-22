/* Address search through a configurable geocoding provider: Nominatim (default, the public
 * OSM service — the usage policy asks deployments to identify themselves, GEOCODE_CONTACT),
 * Photon or Mapbox. Every provider is normalized to {label, lat, lng}. */

const DEFAULTS: Record<string, string> = {
  nominatim: 'https://nominatim.openstreetmap.org',
  photon: 'https://photon.komoot.io',
  mapbox: 'https://api.mapbox.com',
};

export interface GeocodeConfig {
  provider: string;
  url: string;
  token: string;
  contact: string;
}

export interface GeoResult {
  label: string;
  lat: number;
  lng: number;
}

export function geocodeConfig(env: {
  GEOCODE_PROVIDER?: string;
  GEOCODE_URL?: string;
  GEOCODE_TOKEN?: string;
  GEOCODE_CONTACT?: string;
}): GeocodeConfig {
  const provider = env.GEOCODE_PROVIDER || 'nominatim';
  return {
    provider,
    url: env.GEOCODE_URL || DEFAULTS[provider] || DEFAULTS['nominatim']!,
    token: env.GEOCODE_TOKEN ?? '',
    contact: env.GEOCODE_CONTACT ?? '',
  };
}

export const knownProvider = (provider: string): boolean => provider in DEFAULTS;

/** The application identifies itself, as the public OSM services ask. */
export function userAgentFor(config: GeocodeConfig): string {
  return config.contact
    ? `RotaNow dispatch board (${config.contact})`
    : 'RotaNow dispatch board (unidentified deployment)';
}

async function fetchJson(url: string, headers: Record<string, string>): Promise<unknown | null> {
  try {
    const res = await fetch(url, { headers });
    if (!res.ok) return null;
    return (await res.json()) as unknown;
  } catch {
    return null;
  }
}

const num = (value: unknown): number | null => {
  const parsed = typeof value === 'string' ? Number(value) : (value as number);
  return Number.isFinite(parsed) ? parsed : null;
};

async function nominatim(config: GeocodeConfig, query: string): Promise<GeoResult[] | null> {
  const url = new URL('/search', config.url);
  url.searchParams.set('q', query);
  url.searchParams.set('format', 'jsonv2');
  url.searchParams.set('limit', '5');
  const data = await fetchJson(url.toString(), { 'user-agent': userAgentFor(config) });
  if (!Array.isArray(data)) return null;
  return data
    .map((row) => {
      const r = row as { lat: unknown; lon: unknown; display_name?: string };
      const [lat, lng] = [num(r.lat), num(r.lon)];
      return lat !== null && lng !== null ? { label: r.display_name ?? '', lat, lng } : null;
    })
    .filter((row): row is GeoResult => row !== null);
}

async function photon(config: GeocodeConfig, query: string): Promise<GeoResult[] | null> {
  const url = new URL('/api', config.url);
  url.searchParams.set('q', query);
  url.searchParams.set('limit', '5');
  const data = (await fetchJson(url.toString(), {})) as {
    features?: { geometry?: { coordinates?: unknown[] }; properties?: Record<string, string> }[];
  } | null;
  if (!data?.features) return null;
  return data.features
    .map((f) => {
      const [lng, lat] = (f.geometry?.coordinates ?? []) as [number, number];
      const p = f.properties ?? {};
      const label = [p.name, p.city, p.state, p.country].filter(Boolean).join(', ');
      return Number.isFinite(lat) && Number.isFinite(lng) ? { label, lat, lng } : null;
    })
    .filter((row): row is GeoResult => row !== null);
}

async function mapbox(config: GeocodeConfig, query: string): Promise<GeoResult[] | null> {
  if (!config.token) return null;
  const url = new URL(`/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json`, config.url);
  url.searchParams.set('limit', '5');
  url.searchParams.set('access_token', config.token);
  const data = (await fetchJson(url.toString(), {})) as {
    features?: { place_name?: string; center?: number[] }[];
  } | null;
  if (!data?.features) return null;
  return data.features
    .map((f) => {
      const [lng, lat] = f.center ?? [];
      return Number.isFinite(lat) && Number.isFinite(lng)
        ? { label: f.place_name ?? '', lat, lng }
        : null;
    })
    .filter((row): row is GeoResult => row !== null);
}

/** Searches one query. Null means the provider failed (the route answers 502). */
export async function searchAddress(
  config: GeocodeConfig,
  query: string,
): Promise<GeoResult[] | null> {
  if (config.provider === 'photon') return photon(config, query);
  if (config.provider === 'mapbox') return mapbox(config, query);
  return nominatim(config, query);
}
