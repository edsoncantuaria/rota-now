/*
 * Zones drawn or imported by the dispatcher. Importing GeoJSON or KML is also how sources without
 * a stable public API (GENI-UFF, for instance) come in, under their own license.
 */
import { round6 } from '../geo';
import type { LngLat, MultiPolygon } from '../types';
import { toMultiPolygon } from './geojson';
import { parseKml } from './kml';
import type { RiskDataProvider } from './provider';

export const MANUAL_LEVELS = ['attention', 'high', 'block'] as const;
export type ManualLevel = (typeof MANUAL_LEVELS)[number];

/** How a level maps onto the score: 0.45, 0.78 and a hard block. */
export const levelScores = (level: ManualLevel) => ({
  structural: 1,
  historical: level === 'attention' ? 0 : 0.6,
  manualBlock: level === 'block',
});

export const MAX_VERTICES = 2000;
export const MAX_IMPORT = 50;

const rounded = (geometry: MultiPolygon): MultiPolygon =>
  geometry.map((p) => p.map((r) => r.map(([lng, lat]) => [round6(lng), round6(lat)] as LngLat)));

export interface ImportedShape {
  name: string;
  geometry: MultiPolygon;
}

/** Shapes of a KML document or a GeoJSON geometry / Feature / FeatureCollection. */
export function parseShapes(format: 'geojson' | 'kml', data: unknown): ImportedShape[] {
  let shapes: { name: string; geometry: MultiPolygon | null }[] = [];
  if (format === 'kml') {
    shapes = typeof data === 'string' ? parseKml(data) : [];
  } else {
    let value = data;
    if (typeof value === 'string') {
      try {
        value = JSON.parse(value);
      } catch {
        return [];
      }
    }
    const root = value as { type?: string; features?: unknown[] };
    const features = root?.type === 'FeatureCollection' ? (root.features ?? []) : [root];
    shapes = features.map((feature) => {
      const f = feature as { geometry?: unknown; properties?: { name?: unknown } };
      return {
        name: typeof f?.properties?.name === 'string' ? f.properties.name : '',
        geometry: toMultiPolygon(f?.geometry ?? f),
      };
    });
  }
  return shapes
    .filter((s): s is ImportedShape => {
      const vertices = s.geometry?.flat(2).length ?? 0;
      return vertices > 0 && vertices <= MAX_VERTICES;
    })
    .slice(0, MAX_IMPORT)
    .map((s) => ({ name: s.name.slice(0, 80), geometry: rounded(s.geometry) }));
}

export const manualDraw: RiskDataProvider = {
  id: 'manual',
  uf: 'BR',
  intervalMs: 0,
  status: () => ({ enabled: true }),
};
