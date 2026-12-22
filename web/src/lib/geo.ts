import type { LatLng } from './types';

export type LngLat = [number, number];

const R = 6_371_000;
const rad = (deg: number): number => (deg * Math.PI) / 180;

export function distanceM(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Compass heading in degrees (0 = north) from one point to the next. */
export function bearing(a: LatLng, b: LatLng): number {
  const y = Math.sin(rad(b.lng - a.lng)) * Math.cos(rad(b.lat));
  const x =
    Math.cos(rad(a.lat)) * Math.sin(rad(b.lat)) -
    Math.sin(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.cos(rad(b.lng - a.lng));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export const easeOut = (t: number): number => 1 - (1 - Math.min(1, Math.max(0, t))) ** 3;

export function interpolate(a: LatLng, b: LatLng, t: number): LatLng {
  const k = easeOut(t);
  return { lat: a.lat + (b.lat - a.lat) * k, lng: a.lng + (b.lng - a.lng) * k };
}

/** Point at a share (0..1) of a polyline's length. */
export function pointAlong(line: readonly LngLat[], share: number): LatLng {
  const points = line.map(([lng, lat]) => ({ lat, lng }));
  const first = points[0] ?? { lat: 0, lng: 0 };
  const lengths = points.slice(1).map((p, i) => distanceM(points[i] as LatLng, p));
  let target = Math.min(1, Math.max(0, share)) * lengths.reduce((sum, l) => sum + l, 0);
  for (let i = 0; i < lengths.length; i += 1) {
    const length = lengths[i] as number;
    if (target <= length && length > 0) {
      const a = points[i] as LatLng;
      const b = points[i + 1] as LatLng;
      const f = target / length;
      return { lat: a.lat + (b.lat - a.lat) * f, lng: a.lng + (b.lng - a.lng) * f };
    }
    target -= length;
  }
  return points[points.length - 1] ?? first;
}

/** Ring polygon (closed) used to draw a geofence radius around a place. */
export function circle(center: LatLng, radiusM: number, steps = 48): LngLat[] {
  const dLat = radiusM / 111_320;
  const dLng = radiusM / (111_320 * Math.cos(rad(center.lat)));
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = (i / steps) * Math.PI * 2;
    return [center.lng + dLng * Math.cos(a), center.lat + dLat * Math.sin(a)];
  });
}

export interface Cluster<T> {
  items: T[];
  lat: number;
  lng: number;
}

/** Greedy screen-space clustering: items closer than `radius` pixels share one marker. */
export function cluster<T extends LatLng>(
  items: readonly T[],
  project: (p: LatLng) => { x: number; y: number },
  radius: number,
): Cluster<T>[] {
  const groups: (Cluster<T> & { x: number; y: number })[] = [];
  for (const item of items) {
    const at = project(item);
    const near = groups.find((g) => Math.hypot(g.x - at.x, g.y - at.y) <= radius);
    if (near) {
      near.items.push(item);
      near.lat += (item.lat - near.lat) / near.items.length;
      near.lng += (item.lng - near.lng) / near.items.length;
    } else groups.push({ items: [item], lat: item.lat, lng: item.lng, x: at.x, y: at.y });
  }
  return groups.map(({ items: members, lat, lng }) => ({ items: members, lat, lng }));
}

export function nearest<T extends LatLng>(point: LatLng, options: readonly T[]): T | undefined {
  return [...options].sort((a, b) => distanceM(point, a) - distanceM(point, b))[0];
}
