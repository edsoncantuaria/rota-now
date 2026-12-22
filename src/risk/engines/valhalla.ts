/*
 * Valhalla fallback: exclude_polygons is a hard block with no weights, and the server limits the
 * summed perimeter and the vertex count, so only the worst zones go, as simple shapes.
 */
import type { Env } from '../../env';
import { bboxOfGeometry, convexHull, distanceM, perimeterM, samplePath } from '../geo';
import type { LngLat, Ring, ScoredZone } from '../types';
import {
  checkRoute,
  engineFetch,
  type EngineRoute,
  type RiskVehicle,
  type RouteEngine,
  type SafeRequest,
} from './engine';

export const MAX_PERIMETER_M = 10_000;
export const MAX_VERTICES = 100;
const HULL_VERTICES = 12;

export const costingOf = (vehicle: RiskVehicle): string =>
  vehicle === 'truck' ? 'truck' : vehicle === 'bike' ? 'bicycle' : 'auto';

/** Convex hull, or the bounding box when the hull is still too detailed. */
export function simpleShape(zone: ScoredZone): Ring {
  const hull = convexHull(zone.geometry.flatMap((polygon) => polygon[0] ?? []));
  if (hull.length >= 4 && hull.length <= HULL_VERTICES) return hull;
  const b = bboxOfGeometry(zone.geometry);
  return [
    [b.minLng, b.minLat],
    [b.maxLng, b.minLat],
    [b.maxLng, b.maxLat],
    [b.minLng, b.maxLat],
    [b.minLng, b.minLat],
  ];
}

export function excludePolygons(
  zones: readonly ScoredZone[],
  relaxed: ReadonlySet<string>,
  path: readonly LngLat[],
): { polygons: Ring[]; skipped: string[] } {
  const samples = samplePath(path, 100).map((s) => s.at);
  const gap = (zone: ScoredZone): number => {
    const b = bboxOfGeometry(zone.geometry);
    const center: LngLat = [(b.minLng + b.maxLng) / 2, (b.minLat + b.maxLat) / 2];
    return samples.reduce((best, at) => Math.min(best, distanceM(at, center)), Infinity);
  };
  const blocked = zones
    .filter((z) => z.blocked && !relaxed.has(z.id))
    .map((zone) => ({ zone, gap: gap(zone) }))
    .sort((a, b) => b.zone.score - a.zone.score || a.gap - b.gap);
  const polygons: Ring[] = [];
  const skipped: string[] = [];
  let perimeter = 0;
  let vertices = 0;
  for (const { zone } of blocked) {
    const shape = simpleShape(zone);
    const length = perimeterM(shape);
    if (perimeter + length > MAX_PERIMETER_M || vertices + shape.length > MAX_VERTICES) {
      skipped.push(zone.id);
      continue;
    }
    perimeter += length;
    vertices += shape.length;
    polygons.push(shape);
  }
  return { polygons, skipped };
}

/** Valhalla encodes shapes as polyline with six decimals. */
export function decodePolyline6(encoded: string): LngLat[] {
  const out: LngLat[] = [];
  let index = 0;
  let lat = 0;
  let lng = 0;
  const next = (): number => {
    let shift = 0;
    let result = 0;
    let byte: number;
    do {
      byte = encoded.charCodeAt(index) - 63;
      index += 1;
      result |= (byte & 0x1f) << shift;
      shift += 5;
    } while (byte >= 0x20 && index < encoded.length);
    return result & 1 ? ~(result >> 1) : result >> 1;
  };
  while (index < encoded.length) {
    lat += next();
    lng += next();
    out.push([lng / 1e6, lat / 1e6]);
  }
  return out;
}

export function routeBody(points: readonly LngLat[], vehicle: RiskVehicle, polygons: Ring[] = []) {
  return {
    locations: points.map(([lon, lat]) => ({ lat, lon })),
    costing: costingOf(vehicle),
    ...(polygons.length > 0 ? { exclude_polygons: polygons } : {}),
    date_time: { type: 0 },
  };
}

async function route(env: Env, body: unknown): Promise<EngineRoute> {
  const base = (env.VALHALLA_BASE_URL as string).replace(/\/+$/, '');
  const data = (await engineFetch(`${base}/route`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })) as { trip?: { legs?: { shape?: string }[]; summary?: { length?: number; time?: number } } };
  const path = (data.trip?.legs ?? []).flatMap((leg) => decodePolyline6(leg.shape ?? ''));
  const km = data.trip?.summary?.length;
  return checkRoute(path, km === undefined ? undefined : km * 1000, data.trip?.summary?.time);
}

export const valhalla: RouteEngine = {
  id: 'valhalla',
  degraded: true,
  configured: (env) => !!env.VALHALLA_BASE_URL,
  fast: (env, points, vehicle) => route(env, routeBody(points, vehicle)),
  async safe(env: Env, request: SafeRequest) {
    const { polygons, skipped } = excludePolygons(
      request.zones,
      request.relaxed,
      request.fast.path,
    );
    const body = routeBody(request.points, request.vehicle, polygons);
    return {
      route: await route(env, body),
      payload: body,
      warnings: ['engine_blocks_only', ...(skipped.length ? ['zones_over_engine_limit'] : [])],
      skipped,
    };
  },
};
