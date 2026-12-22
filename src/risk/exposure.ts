/* What a path goes through: meters inside risky polygons, the worst score and the zones touched. */
import { bboxIntersects, bboxOfGeometry, bboxOfPoints, pointInGeometry, samplePath } from './geo';
import type { LngLat, ScoredZone } from './types';

export interface Exposure {
  meters: number;
  scoreMax: number;
  crossed: Set<string>;
  /** Extra seconds the zones are worth at the given speed, to rank alternative paths. */
  penaltyS: number;
}

const BLOCKED_COST = 200;

export function exposureOf(
  path: readonly LngLat[],
  zones: readonly ScoredZone[],
  speedMps = 8,
  relaxed: ReadonlySet<string> = new Set(),
): Exposure {
  const box = bboxOfPoints(path);
  const near = zones
    .filter((z) => z.band !== 'free')
    .map((zone) => ({ zone, box: bboxOfGeometry(zone.geometry) }))
    .filter((z) => bboxIntersects(z.box, box));
  const result: Exposure = { meters: 0, scoreMax: 0, crossed: new Set(), penaltyS: 0 };
  for (const sample of samplePath(path)) {
    const [lng, lat] = sample.at;
    let worst = 1;
    let inside = false;
    for (const { zone, box: z } of near) {
      if (lng < z.minLng || lng > z.maxLng || lat < z.minLat || lat > z.maxLat) continue;
      if (!pointInGeometry(sample.at, zone.geometry)) continue;
      inside = true;
      result.crossed.add(zone.id);
      result.scoreMax = Math.max(result.scoreMax, zone.score);
      const cost = zone.blocked && !relaxed.has(zone.id) ? BLOCKED_COST : zone.multiplier;
      worst = Math.max(worst, cost);
    }
    if (inside) {
      result.meters += sample.meters;
      result.penaltyS += (sample.meters / speedMps) * (worst - 1);
    }
  }
  return result;
}
