import type { LngLat, MultiPolygon, PolygonRings, Ring } from '../types';

const isPosition = (value: unknown): value is number[] =>
  Array.isArray(value) &&
  typeof value[0] === 'number' &&
  typeof value[1] === 'number' &&
  Math.abs(value[0]) <= 180 &&
  Math.abs(value[1]) <= 90;

function ring(value: unknown): Ring | null {
  if (!Array.isArray(value) || value.length < 4 || !value.every(isPosition)) return null;
  const out = value.map((p) => [p[0], p[1]] as LngLat);
  const first = out[0]!;
  const last = out[out.length - 1]!;
  if (first[0] !== last[0] || first[1] !== last[1]) out.push([first[0], first[1]]);
  return out;
}

function polygon(value: unknown): PolygonRings | null {
  if (!Array.isArray(value) || value.length === 0) return null;
  const out = value.map(ring);
  return out.every((r): r is Ring => r !== null) ? (out as Ring[]) : null;
}

/** A GeoJSON Polygon or MultiPolygon as a MultiPolygon, or null when it is neither. */
export function toMultiPolygon(geometry: unknown): MultiPolygon | null {
  const { type, coordinates } = (geometry ?? {}) as { type?: string; coordinates?: unknown };
  if (type === 'Polygon') {
    const one = polygon(coordinates);
    return one ? [one] : null;
  }
  if (type !== 'MultiPolygon' || !Array.isArray(coordinates) || coordinates.length === 0)
    return null;
  const out = coordinates.map(polygon);
  return out.every((p): p is PolygonRings => p !== null) ? (out as PolygonRings[]) : null;
}
