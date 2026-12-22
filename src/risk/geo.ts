/* Planar geometry at city scale: good to a few meters, no dependency. */
import { haversineM } from '../domain/geo';
import type { LngLat, MultiPolygon, PolygonRings, Ring } from './types';

export interface BBox {
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
}

const M_PER_DEG_LAT = 111_320;
const metersPerDegLng = (lat: number): number => M_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180);

export const distanceM = (a: LngLat, b: LngLat): number =>
  haversineM({ lat: a[1], lng: a[0] }, { lat: b[1], lng: b[0] });

export function bboxOfPoints(points: readonly LngLat[]): BBox {
  const box = { minLng: Infinity, minLat: Infinity, maxLng: -Infinity, maxLat: -Infinity };
  for (const [lng, lat] of points) {
    box.minLng = Math.min(box.minLng, lng);
    box.minLat = Math.min(box.minLat, lat);
    box.maxLng = Math.max(box.maxLng, lng);
    box.maxLat = Math.max(box.maxLat, lat);
  }
  return box;
}

export const bboxOfGeometry = (geometry: MultiPolygon): BBox =>
  bboxOfPoints(geometry.flatMap((polygon) => polygon[0] ?? []));

export const expandBBox = (box: BBox, deg: number): BBox => ({
  minLng: box.minLng - deg,
  minLat: box.minLat - deg,
  maxLng: box.maxLng + deg,
  maxLat: box.maxLat + deg,
});

export const bboxIntersects = (a: BBox, b: BBox): boolean =>
  a.minLng <= b.maxLng && a.maxLng >= b.minLng && a.minLat <= b.maxLat && a.maxLat >= b.minLat;

function inRing([x, y]: LngLat, ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i] as LngLat;
    const [xj, yj] = ring[j] as LngLat;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export function pointInPolygon(point: LngLat, polygon: PolygonRings): boolean {
  const [outer, ...holes] = polygon;
  return !!outer && inRing(point, outer) && !holes.some((hole) => inRing(point, hole));
}

export const pointInGeometry = (point: LngLat, geometry: MultiPolygon): boolean =>
  geometry.some((polygon) => pointInPolygon(point, polygon));

/** Mean of the outline vertices: good enough to say which district a polygon belongs to. */
export function representativePoint(geometry: MultiPolygon): LngLat {
  const ring = geometry[0]?.[0] ?? [];
  const points = ring.slice(0, -1);
  const n = points.length || 1;
  return [
    points.reduce((sum, p) => sum + p[0], 0) / n,
    points.reduce((sum, p) => sum + p[1], 0) / n,
  ];
}

/** Points every `stepM` along a path, each carrying the length of the path it stands for. */
export function samplePath(path: readonly LngLat[], stepM = 20): { at: LngLat; meters: number }[] {
  const samples: { at: LngLat; meters: number }[] = [];
  for (let i = 1; i < path.length; i += 1) {
    const a = path[i - 1] as LngLat;
    const b = path[i] as LngLat;
    const length = distanceM(a, b);
    const parts = Math.max(1, Math.ceil(length / stepM));
    for (let k = 0; k < parts; k += 1) {
      const t = (k + 0.5) / parts;
      samples.push({
        at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t],
        meters: length / parts,
      });
    }
  }
  return samples;
}

/** Closed polygon approximating a circle of `radiusM` around a point. */
export function circleRing(lng: number, lat: number, radiusM: number, steps = 24): Ring {
  const ring: Ring = [];
  for (let i = 0; i < steps; i += 1) {
    const angle = (i / steps) * 2 * Math.PI;
    ring.push([
      round6(lng + (Math.cos(angle) * radiusM) / metersPerDegLng(lat)),
      round6(lat + (Math.sin(angle) * radiusM) / M_PER_DEG_LAT),
    ]);
  }
  ring.push(ring[0] as LngLat);
  return ring;
}

export const round6 = (value: number): number => Math.round(value * 1e6) / 1e6;

export function perimeterM(ring: Ring): number {
  let total = 0;
  for (let i = 1; i < ring.length; i += 1)
    total += distanceM(ring[i - 1] as LngLat, ring[i] as LngLat);
  return total;
}

/** Perpendicular distance in meters from `p` to segment `a`–`b`. */
function segmentDistanceM(p: LngLat, a: LngLat, b: LngLat): number {
  const kx = metersPerDegLng(p[1]);
  const ax = (a[0] - p[0]) * kx;
  const ay = (a[1] - p[1]) * M_PER_DEG_LAT;
  const bx = (b[0] - p[0]) * kx;
  const by = (b[1] - p[1]) * M_PER_DEG_LAT;
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx * dx + dy * dy;
  const t = length === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / length));
  return Math.hypot(ax + t * dx, ay + t * dy);
}

/** Meters from `p` to the closest point of a line or ring. */
export function pathDistanceM(p: LngLat, path: readonly LngLat[]): number {
  let best = Infinity;
  for (let i = 1; i < path.length; i += 1)
    best = Math.min(best, segmentDistanceM(p, path[i - 1] as LngLat, path[i] as LngLat));
  return best;
}

/** Douglas–Peucker over a closed ring; keeps at least a triangle. */
export function simplifyRing(ring: Ring, toleranceM: number): Ring {
  if (ring.length <= 5) return ring;
  const keep = new Array<boolean>(ring.length).fill(false);
  // A closed ring has identical ends, so it is split at the vertex farthest from the first one.
  let far = 0;
  for (let i = 1; i < ring.length - 1; i += 1)
    if (distanceM(ring[0] as LngLat, ring[i] as LngLat) > distanceM(ring[0]!, ring[far]!)) far = i;
  keep[0] = keep[far] = keep[ring.length - 1] = true;
  const stack: [number, number][] = [
    [0, far],
    [far, ring.length - 1],
  ];
  while (stack.length > 0) {
    const [from, to] = stack.pop() as [number, number];
    let best = 0;
    let index = -1;
    for (let i = from + 1; i < to; i += 1) {
      const d = segmentDistanceM(ring[i] as LngLat, ring[from] as LngLat, ring[to] as LngLat);
      if (d > best) {
        best = d;
        index = i;
      }
    }
    if (index >= 0 && best > toleranceM) {
      keep[index] = true;
      stack.push([from, index], [index, to]);
    }
  }
  const out = ring.filter((_, i) => keep[i]);
  return out.length >= 4 ? out : ring;
}

export function convexHull(points: readonly LngLat[]): Ring {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (sorted.length < 3) return [...sorted];
  const cross = (o: LngLat, a: LngLat, b: LngLat) =>
    (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: LngLat[]) => {
    const hull: LngLat[] = [];
    for (const p of list) {
      while (hull.length >= 2 && cross(hull[hull.length - 2]!, hull[hull.length - 1]!, p) <= 0)
        hull.pop();
      hull.push(p);
    }
    return hull.slice(0, -1);
  };
  const ring = [...half(sorted), ...half([...sorted].reverse())];
  ring.push(ring[0] as LngLat);
  return ring;
}

/** The closest point on the outline of a geometry, pushed `clearanceM` further out. */
export function exitPoints(point: LngLat, geometry: MultiPolygon, clearanceM: number): LngLat[] {
  const candidates: { at: LngLat; d: number }[] = [];
  const kx = metersPerDegLng(point[1]);
  for (const polygon of geometry) {
    const ring = polygon[0] ?? [];
    for (let i = 1; i < ring.length; i += 1) {
      const a = ring[i - 1] as LngLat;
      const b = ring[i] as LngLat;
      const dx = (b[0] - a[0]) * kx;
      const dy = (b[1] - a[1]) * M_PER_DEG_LAT;
      const length = dx * dx + dy * dy;
      const px = (point[0] - a[0]) * kx;
      const py = (point[1] - a[1]) * M_PER_DEG_LAT;
      const t = length === 0 ? 0 : Math.max(0, Math.min(1, (px * dx + py * dy) / length));
      const on: LngLat = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
      const d = distanceM(point, on);
      if (d < 0.5) continue;
      const k = (d + clearanceM) / d;
      candidates.push({
        at: [round6(point[0] + (on[0] - point[0]) * k), round6(point[1] + (on[1] - point[1]) * k)],
        d,
      });
    }
  }
  return candidates.sort((a, b) => a.d - b.d).map((c) => c.at);
}
