/* Where the request came from, per Cloudflare's IP geolocation. A test override exists only
 * for local runs: it needs GEO_TEST_HEADERS=1, a local APP_URL and a non-demo deployment. */
import { isDemo } from '../demo';
import type { IpGeo } from '../domain/gps';
import type { Env } from '../env';

interface GeoRequest {
  header: (name: string) => string | undefined;
  raw: Request;
}

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|[^.]+\.test)$/;

export function testGeoAllowed(env: Env): boolean {
  if (env.GEO_TEST_HEADERS !== '1' || isDemo(env)) return false;
  try {
    return LOCAL_HOST.test(new URL(env.APP_URL).hostname);
  } catch {
    return false;
  }
}

function build(
  lat: unknown,
  lng: unknown,
  country: unknown,
  city: unknown,
  org: unknown,
): IpGeo | null {
  if (lat === undefined || lat === null || lat === '' || lng === undefined || lng === '')
    return null;
  const point = { lat: Number(lat), lng: Number(lng) };
  if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) return null;
  const text = (value: unknown): string => (typeof value === 'string' ? value : '');
  return { ...point, country: text(country), city: text(city), org: text(org) };
}

export function ipGeo(req: GeoRequest, env: Env): IpGeo | null {
  if (testGeoAllowed(env))
    return build(
      req.header('x-test-ip-lat'),
      req.header('x-test-ip-lng'),
      req.header('x-test-ip-country'),
      req.header('x-test-ip-city'),
      req.header('x-test-ip-org'),
    );
  const cf = (req.raw as Request & { cf?: Record<string, unknown> }).cf;
  return cf
    ? build(cf['latitude'], cf['longitude'], cf['country'], cf['city'], cf['asOrganization'])
    : null;
}
