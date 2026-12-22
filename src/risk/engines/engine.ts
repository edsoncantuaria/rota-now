import type { Vehicle } from '../../domain/orders';
import type { Env } from '../../env';
import type { LngLat, ScoredZone } from '../types';

export type EngineId = 'graphhopper' | 'valhalla' | 'osrm';
export type RiskVehicle = Vehicle;

export interface EngineRoute {
  path: LngLat[];
  distanceM: number;
  durationS: number;
}

export interface SafeRequest {
  points: LngLat[];
  vehicle: RiskVehicle;
  zones: ScoredZone[];
  /** Blocked zones that hold a stop: passable at the highest cost instead of blocked. */
  relaxed: ReadonlySet<string>;
  fast: EngineRoute;
}

export interface SafeAnswer {
  route: EngineRoute;
  /** What was sent to the engine, for the audit record. */
  payload: unknown;
  warnings: string[];
  /** Blocked zones the engine could not be told about. */
  skipped: string[];
}

export interface RouteEngine {
  id: EngineId;
  /** True when the engine cannot weigh every zone by its score. */
  degraded: boolean;
  configured(env: Env): boolean;
  fast(env: Env, points: LngLat[], vehicle: RiskVehicle): Promise<EngineRoute>;
  safe(env: Env, request: SafeRequest): Promise<SafeAnswer>;
}

export async function engineFetch(url: string, init: RequestInit = {}): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, {
      ...init,
      headers: { 'user-agent': 'RotaNow routing', ...init.headers },
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`routing engine answered ${response.status}`);
    return (await response.json()) as unknown;
  } finally {
    clearTimeout(timer);
  }
}

export function checkRoute(path: unknown, distanceM: unknown, durationS: unknown): EngineRoute {
  if (
    !Array.isArray(path) ||
    path.length < 2 ||
    typeof distanceM !== 'number' ||
    typeof durationS !== 'number'
  )
    throw new Error('routing engine answered without a route');
  return {
    path: path as LngLat[],
    distanceM: Math.round(distanceM),
    durationS: Math.round(durationS),
  };
}
