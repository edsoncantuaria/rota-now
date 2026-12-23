/* The fastest route and the safe route of a set of stops, side by side, with an audit record. */
import type { AppDb } from '../db/client';
import type { Env } from '../env';
import { newAuditKey, writeAudit } from './audit';
import { baselineForRequest } from './baseline';
import { keepDemoEventsLive } from './demo-events';
import { recentDetourPoints } from './detours';
import { engineChain } from './engines';
import type {
  EngineRoute,
  RiskVehicle,
  RouteEngine,
  SafeAnswer,
  SafeRequest,
} from './engines/engine';
import { evaluateZones } from './evaluate';
import { exposureOf, type Exposure } from './exposure';
import { bboxOfPoints, exitPoints, expandBBox, pathDistanceM, pointInGeometry } from './geo';
import { activeEvents, zonesIn } from './store';
import { trafficProvider, type TrafficEstimate } from './traffic';
import { transparencyOf } from './transparency';
import type { EventRecord, LngLat, ScoredZone } from './types';

export interface RiskStop {
  lat: number;
  lng: number;
  label?: string | undefined;
}

export interface RiskRouteInput {
  stops: RiskStop[];
  vehicle: RiskVehicle;
  departAt?: number | undefined;
}

const MARGIN_DEG = 0.03;
const MAX_ZONES_RETURNED = 250;
const EXIT_CLEARANCE_M = 60;
/** How much farther than the fastest route a safe one may end from a stop. */
const ACCESS_TOLERANCE_M = 80;
/** Blocked areas this close to an unreached stop are the ones closing its access. */
const ACCESS_REACH_M = 400;

interface Gathered {
  zones: ScoredZone[];
  events: EventRecord[];
}

async function gather(
  db: AppDb,
  env: Env,
  businessId: string,
  path: readonly LngLat[],
  at: number,
  now: number,
): Promise<Gathered> {
  const box = expandBBox(bboxOfPoints(path), MARGIN_DEG);
  const [stored, events, detours] = await Promise.all([
    zonesIn(db, env.DB ?? env.DEMO_DB, businessId, box, now),
    activeEvents(db, businessId, now),
    recentDetourPoints(db, businessId, now),
  ]);
  const near = events.filter(
    (e) => e.lng >= box.minLng && e.lng <= box.maxLng && e.lat >= box.minLat && e.lat <= box.maxLat,
  );
  return { zones: evaluateZones(stored, near, detours, at, now), events: near };
}

/** A pickup point just outside the critical zone that holds the stop. */
export function suggestOutside(
  stop: LngLat,
  zones: readonly ScoredZone[],
): { lat: number; lng: number } | null {
  const critical = zones.filter((z) => z.blocked);
  const holding = critical.filter((z) => pointInGeometry(stop, z.geometry));
  for (const zone of holding)
    for (const point of exitPoints(stop, zone.geometry, EXIT_CLEARANCE_M))
      if (!critical.some((z) => pointInGeometry(point, z.geometry)))
        return { lng: point[0], lat: point[1] };
  return null;
}

function describe(
  route: EngineRoute,
  exposure: Exposure,
  traffic: TrafficEstimate,
  departAt: number,
) {
  const inTraffic = Math.round(route.durationS * traffic.factor);
  return {
    geometry: { type: 'LineString' as const, coordinates: route.path },
    distance_m: route.distanceM,
    duration_s: route.durationS,
    duration_traffic_s: inTraffic,
    eta: departAt + inTraffic * 1000,
    risk_score_max: exposure.scoreMax,
    risk_exposure_m: Math.round(exposure.meters),
  };
}

function crossingWarnings(
  safe: Exposure,
  fast: Exposure,
  zones: readonly ScoredZone[],
  relaxed: ReadonlySet<string>,
): string[] {
  const crossed = zones.filter((z) => safe.crossed.has(z.id) && !relaxed.has(z.id));
  const out: string[] = [];
  if (crossed.some((z) => z.band === 'critical')) out.push('safe_route_crosses_critical');
  else if (crossed.some((z) => z.band === 'high')) out.push('safe_route_crosses_high');
  if (safe.meters > 0 && safe.meters >= fast.meters) out.push('no_safer_alternative');
  return out;
}

/**
 * Engines snap a point to the nearest road they may use: with the access street inside a blocked
 * area the "safe" route silently ends short of the stop. These are the stops it did not reach.
 */
export const unreachedStops = (
  points: readonly LngLat[],
  fast: readonly LngLat[],
  safe: readonly LngLat[],
): LngLat[] =>
  points.filter((p) => pathDistanceM(p, safe) > pathDistanceM(p, fast) + ACCESS_TOLERANCE_M);

/** The safe route, reopening the areas that cut a stop off and saying so. */
async function reachingAll(
  engine: RouteEngine,
  env: Env,
  request: SafeRequest,
  relaxed: Set<string>,
): Promise<SafeAnswer> {
  // "No connection" is the same problem as stopping short, seen by a stricter engine.
  const first = await engine.safe(env, request).catch(() => null);
  const missed = first
    ? unreachedStops(request.points, request.fast.path, first.route.path)
    : [...request.points];
  if (first && missed.length === 0) return first;
  for (const zone of request.zones)
    if (
      zone.blocked &&
      zone.geometry.some((rings) =>
        // Holes count: a stop inside one is surrounded even when the outline is far.
        rings.some((ring) => missed.some((p) => pathDistanceM(p, ring) <= ACCESS_REACH_M)),
      )
    )
      relaxed.add(zone.id);
  const second = await engine.safe(env, request);
  const stillMissed = unreachedStops(request.points, request.fast.path, second.route.path);
  return {
    ...second,
    route: stillMissed.length > 0 ? request.fast : second.route,
    warnings: [...second.warnings, 'stop_access_through_risk'],
  };
}

interface Planned {
  engine: RouteEngine;
  fast: EngineRoute;
  safe: SafeAnswer;
  gathered: Gathered;
  relaxed: Set<string>;
  stopsInCritical: number[];
  failed: string[];
}

/** Tries each engine in turn; a straight line is never passed off as a route. */
async function plan(
  db: AppDb,
  env: Env,
  businessId: string,
  points: LngLat[],
  vehicle: RiskVehicle,
  at: number,
  now: number,
): Promise<Planned | null> {
  const failed: string[] = [];
  for (const engine of engineChain(env)) {
    try {
      const fast = await engine.fast(env, points, vehicle);
      const gathered = await gather(db, env, businessId, [...points, ...fast.path], at, now);
      const blocked = gathered.zones.filter((z) => z.blocked);
      const relaxed = new Set<string>();
      const stopsInCritical: number[] = [];
      points.forEach((point, index) => {
        const holding = blocked.filter((z) => pointInGeometry(point, z.geometry));
        if (holding.length > 0) stopsInCritical.push(index);
        holding.forEach((z) => relaxed.add(z.id));
      });
      const request = { points, vehicle, zones: gathered.zones, relaxed, fast };
      const safe = await reachingAll(engine, env, request, relaxed);
      return { engine, fast, safe, gathered, relaxed, stopsInCritical, failed };
    } catch (error) {
      console.error(`risk route: ${engine.id} failed`, error);
      failed.push(`engine_failed_${engine.id}`);
    }
  }
  return null;
}

export async function riskRoute(
  db: AppDb,
  env: Env,
  who: { businessId: string; requestedBy: string },
  input: RiskRouteInput,
  now: number,
  defer: (work: Promise<unknown>) => void,
) {
  await baselineForRequest(db, env, now, defer);
  await keepDemoEventsLive(db, env, now);
  const departAt = Math.max(input.departAt ?? now, now);
  const points = input.stops.map((s) => [s.lng, s.lat] as LngLat);
  const planned = await plan(db, env, who.businessId, points, input.vehicle, departAt, now);
  if (!planned) return null;
  const { engine, fast, safe, gathered, relaxed, stopsInCritical } = planned;
  const zones = gathered.zones;
  const speed = (r: EngineRoute) => r.distanceM / Math.max(1, r.durationS);
  const fastExposure = exposureOf(fast.path, zones, speed(fast), relaxed);
  let safeRoute = safe.route;
  let safeExposure = exposureOf(safeRoute.path, zones, speed(safeRoute), relaxed);
  // Never hand out a "safe" route that is worse than simply taking the fastest one.
  const cost = (r: EngineRoute, e: Exposure) => r.durationS + e.penaltyS;
  if (cost(fast, fastExposure) < cost(safeRoute, safeExposure)) {
    safeRoute = fast;
    safeExposure = fastExposure;
  }
  const { provider, warning } = trafficProvider(env);
  const traffic = await provider.estimate(departAt);
  // The destination decides the suggestion; an origin inside a critical zone comes second.
  const last = points.length - 1;
  const critical = stopsInCritical.includes(last) ? last : stopsInCritical[0];
  const warnings = [
    ...planned.failed,
    ...safe.warnings,
    ...crossingWarnings(safeExposure, fastExposure, zones, relaxed),
    ...(warning ? [warning] : []),
    ...(zones.some((z) => z.demo && (fastExposure.crossed.has(z.id) || z.blocked))
      ? ['demo_data']
      : []),
  ];
  const crossedBy = (id: string) => [
    ...(safeExposure.crossed.has(id) ? ['safe' as const] : []),
    ...(fastExposure.crossed.has(id) ? ['fast' as const] : []),
  ];
  const listed = zones
    .filter((z) => z.band !== 'free')
    .map((z) => ({
      id: z.id,
      name: z.name,
      source: z.source,
      kind: z.kind,
      score: z.score,
      band: z.band,
      multiplier: z.multiplier,
      blocked: z.blocked,
      demo: z.demo,
      components: z.components,
      geometry: { type: 'MultiPolygon' as const, coordinates: z.geometry },
      crossed_by: crossedBy(z.id),
    }))
    .sort((a, b) => b.crossed_by.length - a.crossed_by.length || b.score - a.score)
    .slice(0, MAX_ZONES_RETURNED);
  const safeOut = describe(safeRoute, safeExposure, traffic, departAt);
  const fastOut = describe(fast, fastExposure, traffic, departAt);
  const facts = {
    stops: points,
    safe: { path: safeRoute.path, scoreMax: safeExposure.scoreMax },
    fast: { path: fast.path, scoreMax: fastExposure.scoreMax },
    zones,
    degraded: engine.degraded,
  };
  const transparency = await transparencyOf(db, env, facts, now);
  const response = {
    audit_key: newAuditKey(),
    engine: engine.id,
    degraded: engine.degraded,
    generated_at: now,
    safe: safeOut,
    fast: fastOut,
    delta: {
      distance_m: safeOut.distance_m - fastOut.distance_m,
      duration_s: safeOut.duration_traffic_s - fastOut.duration_traffic_s,
    },
    traffic,
    zones: listed,
    destino_em_zona_critica: stopsInCritical.length > 0,
    requires_approval: stopsInCritical.length > 0,
    safe_pickup_suggestion:
      critical === undefined ? null : suggestOutside(points[critical]!, zones),
    stops_in_critical: stopsInCritical,
    ...transparency,
    warnings: [...warnings, ...transparency.warnings],
  };
  // Geometries and zones are stored in their own columns, not repeated in the result.
  const summary = Object.fromEntries(
    Object.entries(response).filter(([key]) => !['zones', 'safe', 'fast'].includes(key)),
  );
  await writeAudit(
    db,
    response.audit_key,
    {
      businessId: who.businessId,
      requestedBy: who.requestedBy,
      request: { ...input, departAt },
      zones: listed.map(({ geometry, ...zone }) =>
        zone.crossed_by.length > 0 ? { ...zone, geometry } : zone,
      ),
      events: gathered.events.map(({ businessId: _business, ...event }) => event),
      engine: engine.id,
      enginePayload: safe.payload,
      safeRoute: safeOut.geometry,
      fastRoute: fastOut.geometry,
      result: {
        ...summary,
        safe: { ...safeOut, geometry: undefined },
        fast: { ...fastOut, geometry: undefined },
        skipped_zones: safe.skipped,
      },
      destinationInCritical: stopsInCritical.length > 0,
    },
    now,
  );
  return response;
}

export type RiskRouteResponse = NonNullable<Awaited<ReturnType<typeof riskRoute>>>;
