/*
 * GraphHopper custom_model per request. Priority can only be lowered, so a cost multiplier of N is
 * written as multiply_by 1/N and a block as 0. The statements form one if / else_if chain from
 * the strongest down: where polygons overlap the worst one wins instead of compounding.
 */
import type { Env } from '../../env';
import type { LngLat, ScoredZone } from '../types';
import {
  checkRoute,
  engineFetch,
  type EngineRoute,
  type RiskVehicle,
  type RouteEngine,
  type SafeRequest,
} from './engine';

export const MAX_AREAS = 150;
export const RELAXED_PRIORITY = 0.05;

export const priorityOf = (zone: ScoredZone, relaxed: boolean): number => {
  if (zone.blocked) return relaxed ? RELAXED_PRIORITY : 0;
  return Math.round((1 / zone.multiplier) * 1000) / 1000;
};

export function customModel(zones: readonly ScoredZone[], relaxed: ReadonlySet<string>) {
  const chosen = zones
    .filter((z) => z.multiplier > 1)
    .sort((a, b) => b.score - a.score)
    .slice(0, MAX_AREAS)
    .map((zone, index) => ({ zone, index, priority: priorityOf(zone, relaxed.has(zone.id)) }))
    .sort((a, b) => a.priority - b.priority || a.index - b.index);
  const features: unknown[] = [];
  const priority = chosen.map(({ zone, index, priority: value }, position) => {
    const prefix = `${zone.kind === 'event' ? 'e' : 'z'}_${zone.band}_${index + 1}`;
    const ids = zone.geometry.map((rings, part) => {
      const id = zone.geometry.length > 1 ? `${prefix}_${part + 1}` : prefix;
      features.push({
        type: 'Feature',
        id,
        properties: {},
        geometry: { type: 'Polygon', coordinates: rings },
      });
      return `in_${id}`;
    });
    const condition = ids.join(' || ');
    return position === 0
      ? { if: condition, multiply_by: String(value) }
      : { else_if: condition, multiply_by: String(value) };
  });
  return { priority, areas: { type: 'FeatureCollection', features } };
}

export const profileOf = (env: Env, vehicle: RiskVehicle): string =>
  env.GRAPHHOPPER_PROFILE || (vehicle === 'truck' ? 'truck' : vehicle === 'bike' ? 'bike' : 'car');

export function routeBody(
  env: Env,
  points: readonly LngLat[],
  vehicle: RiskVehicle,
  model?: ReturnType<typeof customModel>,
) {
  return {
    profile: profileOf(env, vehicle),
    points,
    'ch.disable': true,
    points_encoded: false,
    instructions: false,
    ...(model && model.priority.length > 0 ? { custom_model: model } : {}),
  };
}

async function route(env: Env, body: unknown): Promise<EngineRoute> {
  const base = (env.GRAPHHOPPER_URL as string).replace(/\/+$/, '');
  const key = env.GRAPHHOPPER_API_KEY ? `?key=${encodeURIComponent(env.GRAPHHOPPER_API_KEY)}` : '';
  const data = (await engineFetch(`${base}/route${key}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })) as { paths?: { distance?: number; time?: number; points?: { coordinates?: unknown } }[] };
  const path = data.paths?.[0];
  return checkRoute(path?.points?.coordinates, path?.distance, (path?.time ?? NaN) / 1000);
}

export const graphhopper: RouteEngine = {
  id: 'graphhopper',
  degraded: false,
  configured: (env) => !!env.GRAPHHOPPER_URL,
  fast: (env, points, vehicle) => route(env, routeBody(env, points, vehicle)),
  async safe(env: Env, request: SafeRequest) {
    const model = customModel(request.zones, request.relaxed);
    const body = routeBody(env, request.points, request.vehicle, model);
    return { route: await route(env, body), payload: body, warnings: [], skipped: [] };
  },
};
