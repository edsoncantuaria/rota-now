/*
 * What a route answer has to admit: coverage, state of the sources, speed cameras, and the
 * only title the safer option may carry.
 */
import type { AppDb } from '../db/client';
import type { Env } from '../env';
import { coverageOf, statisticsAt, type Coverage } from './coverage';
import { pointInGeometry } from './geo';
import { baselinePeriod, inArea, liveReading, METRO_AREAS, type LiveSource } from './sources';
import { camerasNear } from './speed-cameras';
import type { LngLat, ScoredZone } from './types';

/** `safe` is the only one that may be called a safe route on screen. */
export type RouteLabel = 'safe' | 'lowest_estimated' | 'no_data';

export interface Facts {
  stops: readonly LngLat[];
  safe: { path: readonly LngLat[]; scoreMax: number };
  fast: { path: readonly LngLat[]; scoreMax: number };
  zones: readonly ScoredZone[];
  degraded: boolean;
}

function labelOf(facts: Facts, coverage: Coverage, liveOk: boolean): RouteLabel {
  const quiet = facts.safe.scoreMax === 0 && facts.fast.scoreMax === 0;
  if (coverage === 'none' && quiet) return 'no_data';
  const crossesRisk = facts.zones.some(
    (z) =>
      (z.band === 'high' || z.band === 'critical') &&
      facts.safe.path.some((p) => pointInGeometry(p, z.geometry)),
  );
  const proven = coverage === 'full' && !facts.degraded && liveOk && !crossesRisk;
  return proven ? 'safe' : 'lowest_estimated';
}

/** A live source vouches for a route only when it is fine and reads the area of every stop. */
const watches = (sources: LiveSource[], covered: Facts['stops'], areas: number[]): boolean =>
  sources.every((s) => s.status === 'ok' && !s.truncated) &&
  areas.length === covered.length &&
  areas.every(Boolean);

export async function transparencyOf(db: AppDb, env: Env, facts: Facts, now: number) {
  const { sources, covered } = await liveReading(db, env, now);
  const paths = [facts.safe.path, facts.fast.path];
  const coverage = coverageOf({ stops: facts.stops, paths, zones: facts.zones, live: covered });
  const watched = facts.stops.map((stop) => Number(covered.some((box) => inArea(stop, box))));
  const liveOk = watches(sources, facts.stops, watched);
  const known = statisticsAt(facts.zones);
  const areas = Object.values(METRO_AREAS);
  const historyOnly = (stop: LngLat) => known(stop) && !areas.some((area) => inArea(stop, area));
  const cameras = camerasNear(facts.safe.path, facts.fast.path);
  const label = labelOf(facts, coverage, liveOk);
  const warnings = [
    ...(coverage === 'none' ? ['no_risk_coverage'] : []),
    ...(coverage === 'partial' ? ['partial_risk_coverage'] : []),
    ...(sources.some((s) => s.truncated) ? ['live_data_truncated'] : []),
    ...(cameras.items.length > 0 ? ['speed_camera_nearby'] : []),
  ];
  return {
    coverage,
    label,
    sources: {
      /** Last successful reading of a live source; null when none ever ran. */
      lastSyncAt: Math.max(0, ...sources.map((s) => s.lastSyncAt ?? 0)) || null,
      live: sources,
      liveAreas: Object.keys(METRO_AREAS).filter((uf) => covered.includes(METRO_AREAS[uf]!)),
      /** Some stop has public statistics only: no live source reads the place where it is. */
      historyOnlyStops: facts.stops.some(historyOnly),
      /** Every live source is complete, current and reading the area of every stop. */
      watchesRoute: liveOk,
      baseline: baselinePeriod(env),
    },
    speed_cameras: cameras,
    warnings,
  };
}
