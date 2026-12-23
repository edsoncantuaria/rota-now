/*
 * How much of a route lies where there is risk data at all. A score of zero outside that area
 * means "nothing is known", never "nothing happens".
 */
import { bboxIntersects, bboxOfGeometry, pointInGeometry, samplePath } from './geo';
import { inArea, type LiveArea } from './sources';
import type { LngLat, ScoredZone } from './types';

export type Coverage = 'full' | 'partial' | 'none';

const SAMPLE_M = 150;
/** Slivers between simplified district outlines do not make a route partial. */
const TOLERANCE = 0.02;

export interface CoverageInput {
  stops: readonly LngLat[];
  paths: readonly (readonly LngLat[])[];
  zones: readonly ScoredZone[];
  /** Metro areas read by a live source. */
  live: readonly LiveArea[];
}

/**
 * `full` needs the public statistics under the whole route. Live reports alone cover one kind of
 * event, so an area only they watch is `partial`.
 */
/** Whether a point lies in any police district, that is, has public statistics. */
export function statisticsAt(zones: readonly ScoredZone[]): (point: LngLat) => boolean {
  const districts = zones
    .filter((z) => z.kind === 'cisp')
    .map((zone) => ({ geometry: zone.geometry, box: bboxOfGeometry(zone.geometry) }));
  return ([lng, lat]) =>
    districts.some(
      (z) =>
        bboxIntersects({ minLng: lng, minLat: lat, maxLng: lng, maxLat: lat }, z.box) &&
        pointInGeometry([lng, lat], z.geometry),
    );
}

export function coverageOf({ stops, paths, zones, live }: CoverageInput): Coverage {
  const points = [...stops, ...paths.flatMap((p) => samplePath(p, SAMPLE_M).map((s) => s.at))];
  const withStatistics = statisticsAt(zones);
  let statistics = 0;
  let any = 0;
  for (const point of points) {
    const known = withStatistics(point);
    if (known) statistics += 1;
    if (known || live.some((box) => inArea(point, box))) any += 1;
  }
  const stopsKnown = stops.every(withStatistics);
  if (stopsKnown && statistics >= points.length * (1 - TOLERANCE)) return 'full';
  return any <= points.length * TOLERANCE ? 'none' : 'partial';
}
