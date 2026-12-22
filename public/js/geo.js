/* Map geometry on the client: lat/lng <-> map units (the city is a flat grid), routes, progress. */

const M_PER_DEG_LAT = 111320;
const mPerDegLng = (lat) => M_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180);

/** city = { origin: {lat, lng}, metersPerUnit } from GET /api/city. Returns [x, y] in map units. */
export function project(city, { lat, lng }) {
  const x = ((lng - city.origin.lng) * mPerDegLng(city.origin.lat)) / city.metersPerUnit;
  const y = ((city.origin.lat - lat) * M_PER_DEG_LAT) / city.metersPerUnit;
  return [x, y];
}

const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);

export function routeLength(points) {
  let total = 0;
  for (let i = 1; i < points.length; i += 1) total += dist(points[i - 1], points[i]);
  return total;
}

/** Point at share p (0..1) of the polyline. */
export function pointAt(points, p) {
  const target = Math.max(0, Math.min(1, p)) * routeLength(points);
  let walked = 0;
  for (let i = 1; i < points.length; i += 1) {
    const len = dist(points[i - 1], points[i]);
    if (walked + len >= target || i === points.length - 1) {
      const f = len === 0 ? 0 : (target - walked) / len;
      const [a, b] = [points[i - 1], points[i]];
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    }
    walked += len;
  }
  return points[points.length - 1];
}

/** Share of the polyline covered by the point on it closest to `at`. */
export function progressOf(points, at) {
  const total = routeLength(points);
  if (total === 0) return 0;
  let best = { distance: Infinity, along: 0 };
  let walked = 0;
  for (let i = 1; i < points.length; i += 1) {
    const [a, b] = [points[i - 1], points[i]];
    const len2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
    const f =
      len2 === 0
        ? 0
        : Math.max(
            0,
            Math.min(1, ((at[0] - a[0]) * (b[0] - a[0]) + (at[1] - a[1]) * (b[1] - a[1])) / len2),
          );
    const nearest = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    const distance = dist(at, nearest);
    if (distance < best.distance) best = { distance, along: walked + dist(a, nearest) };
    walked += dist(a, b);
  }
  return Math.min(1, best.along / total);
}

export function bbox(points, margin = 0) {
  const xs = points.map((p) => p[0]);
  const ys = points.map((p) => p[1]);
  return [
    Math.min(...xs) - margin,
    Math.min(...ys) - margin,
    Math.max(...xs) + margin,
    Math.max(...ys) + margin,
  ];
}

/** Position along a recorded trail [{x, y, at}] at time `at` (linear between points, clamped at the ends). */
export function trailAt(trail, at) {
  if (trail.length === 0) return null;
  if (at <= trail[0].at) return [trail[0].x, trail[0].y];
  for (let i = 1; i < trail.length; i += 1) {
    if (at <= trail[i].at) {
      const [a, b] = [trail[i - 1], trail[i]];
      const f = b.at === a.at ? 0 : (at - a.at) / (b.at - a.at);
      return [a.x + (b.x - a.x) * f, a.y + (b.y - a.y) * f];
    }
  }
  const last = trail[trail.length - 1];
  return [last.x, last.y];
}
