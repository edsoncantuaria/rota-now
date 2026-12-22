export interface LatLng {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_M = 6_371_000;
const rad = (deg: number): number => (deg * Math.PI) / 180;

export function haversineM(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

/** Compass direction of travel from a to b, 0 = north, clockwise. */
export function bearingDeg(a: LatLng, b: LatLng): number {
  const rad = Math.PI / 180;
  const dLng = (b.lng - a.lng) * rad;
  const y = Math.sin(dLng) * Math.cos(b.lat * rad);
  const x =
    Math.cos(a.lat * rad) * Math.sin(b.lat * rad) -
    Math.sin(a.lat * rad) * Math.cos(b.lat * rad) * Math.cos(dLng);
  return (Math.round(Math.atan2(y, x) / rad) + 360) % 360;
}

export function routeLengthM(route: readonly LatLng[]): number {
  let total = 0;
  for (let i = 1; i < route.length; i += 1)
    total += haversineM(route[i - 1] as LatLng, route[i] as LatLng);
  return total;
}

/** L-shaped route on the street grid: leaves the origin along its street, turns once, arrives at the destination. */
export function planRoute(from: LatLng, to: LatLng): LatLng[] {
  const corner = { lat: to.lat, lng: from.lng };
  return [from, corner, to].filter(
    (p, i, all) => i === 0 || haversineM(all[i - 1] as LatLng, p) > 1,
  );
}

/** Share (0..1) of the route already covered by the point closest to `at`. */
export function progressOnRoute(route: readonly LatLng[], at: LatLng): number {
  const total = routeLengthM(route);
  if (total === 0) return 0;
  const cosLat = Math.cos(rad(at.lat));
  const flat = (p: LatLng): [number, number] => [p.lng * cosLat, p.lat];
  const [px, py] = flat(at);
  let best = { distance: Infinity, along: 0 };
  let walked = 0;
  for (let i = 1; i < route.length; i += 1) {
    const a = route[i - 1] as LatLng;
    const b = route[i] as LatLng;
    const [ax, ay] = flat(a);
    const [bx, by] = flat(b);
    const len2 = (bx - ax) ** 2 + (by - ay) ** 2;
    const t =
      len2 === 0
        ? 0
        : Math.max(0, Math.min(1, ((px - ax) * (bx - ax) + (py - ay) * (by - ay)) / len2));
    const nearest = { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t };
    const distance = haversineM(at, nearest);
    if (distance < best.distance) best = { distance, along: walked + haversineM(a, nearest) };
    walked += haversineM(a, b);
  }
  return Math.min(1, best.along / total);
}
