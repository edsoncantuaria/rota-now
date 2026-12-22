/*
 * Light mode: no engine that takes polygons, so OSRM alternatives of each leg are ranked by what
 * they cross. It can only choose between paths OSRM offers, and says when none avoids a zone.
 */
import { osrmBase } from '../../domain/routing';
import type { Env } from '../../env';
import { exposureOf } from '../exposure';
import type { LngLat } from '../types';
import {
  checkRoute,
  engineFetch,
  type EngineRoute,
  type RouteEngine,
  type SafeRequest,
} from './engine';

const coordinates = (points: readonly LngLat[]): string =>
  points.map(([lng, lat]) => `${lng.toFixed(6)},${lat.toFixed(6)}`).join(';');

async function query(env: Env, points: readonly LngLat[], extra = ''): Promise<EngineRoute[]> {
  const url =
    `${osrmBase(env)}/route/v1/driving/${coordinates(points)}` +
    `?overview=full&geometries=geojson${extra}`;
  const data = (await engineFetch(url)) as {
    code?: string;
    routes?: { distance?: number; duration?: number; geometry?: { coordinates?: unknown } }[];
  };
  if (data.code !== 'Ok' || !data.routes?.length)
    throw new Error('routing engine answered without a route');
  return data.routes.map((r) => checkRoute(r.geometry?.coordinates, r.distance, r.duration));
}

export const osrm: RouteEngine = {
  id: 'osrm',
  degraded: true,
  configured: () => true,
  fast: async (env, points) => (await query(env, points))[0] as EngineRoute,
  async safe(env: Env, request: SafeRequest) {
    const legs: EngineRoute[] = [];
    const urls: string[] = [];
    for (let i = 1; i < request.points.length; i += 1) {
      const pair = [request.points[i - 1] as LngLat, request.points[i] as LngLat];
      const options = await query(env, pair, '&alternatives=3');
      urls.push(coordinates(pair));
      const cost = (route: EngineRoute) =>
        route.durationS +
        exposureOf(
          route.path,
          request.zones,
          route.distanceM / Math.max(1, route.durationS),
          request.relaxed,
        ).penaltyS;
      legs.push(options.reduce((best, next) => (cost(next) < cost(best) ? next : best)));
    }
    return {
      route: {
        path: legs.flatMap((leg, i) => (i === 0 ? leg.path : leg.path.slice(1))),
        distanceM: legs.reduce((sum, leg) => sum + leg.distanceM, 0),
        durationS: legs.reduce((sum, leg) => sum + leg.durationS, 0),
      },
      payload: { alternatives: 3, legs: urls },
      warnings: ['engine_alternatives_only'],
      skipped: [],
    };
  },
};
