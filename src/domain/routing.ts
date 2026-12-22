import { haversineM, type LatLng } from './geo';
import { SPEED_M_PER_MIN, type Vehicle } from './orders';

export type RouteSource = 'osrm' | 'geodesic';

export interface RouteStep {
  name: string;
  maneuver: string;
  modifier?: string;
  distanceM: number;
  durationS: number;
}

export interface GeoLineString {
  type: 'LineString';
  coordinates: [number, number][];
}

export interface RouteResult {
  source: RouteSource;
  geometry: GeoLineString;
  distanceM: number;
  durationS: number;
  steps: RouteStep[];
}

export interface MatrixResult {
  source: RouteSource;
  durationsS: number[][];
  distancesM: number[][];
}

export const DEFAULT_OSRM = 'https://router.project-osrm.org';
const OSRM_TIMEOUT_MS = 3500;

export const osrmBase = (env: { OSRM_BASE_URL?: string } | string): string => {
  const raw = typeof env === 'string' ? env : (env.OSRM_BASE_URL ?? DEFAULT_OSRM);
  return (raw || DEFAULT_OSRM).replace(/\/+$/, '');
};

const geodesicSpeedMps = (vehicle: Vehicle): number =>
  (SPEED_M_PER_MIN[vehicle] ?? SPEED_M_PER_MIN.moto) / 60;

const coordString = (points: readonly LatLng[]): string =>
  points.map((p) => `${p.lng.toFixed(6)},${p.lat.toFixed(6)}`).join(';');

async function fetchOsrm(url: string): Promise<unknown | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), OSRM_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      headers: { 'user-agent': 'RotaNow routing' },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    return (await response.json()) as unknown;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

function geodesicRoute(points: readonly LatLng[], vehicle: Vehicle): RouteResult {
  let distanceM = 0;
  const steps: RouteStep[] = [];
  for (let i = 1; i < points.length; i += 1) {
    const segment = haversineM(points[i - 1] as LatLng, points[i] as LatLng);
    distanceM += segment;
    steps.push({
      name: '',
      maneuver: i === 1 ? 'depart' : 'continue',
      modifier: 'straight',
      distanceM: Math.round(segment),
      durationS: Math.round(segment / geodesicSpeedMps(vehicle)),
    });
  }
  const durationS = Math.round(distanceM / geodesicSpeedMps(vehicle));
  return {
    source: 'geodesic',
    geometry: {
      type: 'LineString',
      coordinates: points.map((p) => [p.lng, p.lat] as [number, number]),
    },
    distanceM: Math.round(distanceM),
    durationS,
    steps,
  };
}

interface OsrmRouteAnswer {
  code?: string;
  routes?: {
    distance?: number;
    duration?: number;
    geometry?: { coordinates?: unknown[] };
    legs?: { steps?: OsrmStep[] }[];
  }[];
}

interface OsrmStep {
  name?: string;
  distance?: number;
  duration?: number;
  maneuver?: { type?: string; modifier?: string };
}

/** Street route through OSRM; falls back to geodesic distance/speed only when upstream fails. */
export async function routePoints(
  env: { OSRM_BASE_URL?: string } | string,
  points: readonly LatLng[],
  options: { vehicle?: Vehicle } = {},
): Promise<RouteResult> {
  const vehicle = options.vehicle ?? 'moto';
  if (points.length === 0) {
    return geodesicRoute([], vehicle);
  }
  if (points.length === 1) {
    const single = geodesicRoute([points[0] as LatLng, points[0] as LatLng], vehicle);
    single.distanceM = 0;
    single.durationS = 0;
    single.steps = [];
    return single;
  }
  const url =
    `${osrmBase(env)}/route/v1/driving/${coordString(points)}` +
    '?overview=full&geometries=geojson&steps=true';
  const data = (await fetchOsrm(url)) as OsrmRouteAnswer | null;
  const route = data?.code === 'Ok' ? data.routes?.[0] : undefined;
  const coordinates = route?.geometry?.coordinates;
  if (
    route &&
    typeof route.distance === 'number' &&
    typeof route.duration === 'number' &&
    Array.isArray(coordinates) &&
    coordinates.length >= 2
  ) {
    const geometry: GeoLineString = {
      type: 'LineString',
      coordinates: coordinates
        .filter(
          (pair): pair is [number, number] =>
            Array.isArray(pair) &&
            typeof pair[0] === 'number' &&
            typeof pair[1] === 'number' &&
            Number.isFinite(pair[0]) &&
            Number.isFinite(pair[1]),
        )
        .map((pair) => [pair[0], pair[1]]),
    };
    if (geometry.coordinates.length < 2) return geodesicRoute(points, vehicle);
    const steps: RouteStep[] = [];
    for (const leg of route.legs ?? []) {
      for (const step of leg.steps ?? []) {
        steps.push({
          name: step.name ?? '',
          maneuver: step.maneuver?.type ?? 'continue',
          ...(step.maneuver?.modifier ? { modifier: step.maneuver.modifier } : {}),
          distanceM: Math.round(step.distance ?? 0),
          durationS: Math.round(step.duration ?? 0),
        });
      }
    }
    return {
      source: 'osrm',
      geometry,
      distanceM: Math.round(route.distance),
      durationS: Math.round(route.duration),
      steps,
    };
  }
  return geodesicRoute(points, vehicle);
}

interface OsrmTableAnswer {
  code?: string;
  durations?: (number | null)[][];
  distances?: (number | null)[][];
}

function geodesicMatrix(points: readonly LatLng[], vehicle: Vehicle): MatrixResult {
  const speed = geodesicSpeedMps(vehicle);
  const distancesM = points.map((a) => points.map((b) => Math.round(haversineM(a, b))));
  const durationsS = points.map((a) =>
    points.map((b) => Math.round(haversineM(a, b) / speed)),
  );
  return { source: 'geodesic', durationsS, distancesM };
}

/** Time/distance matrix through OSRM /table, or geodesic estimates when upstream fails. */
export async function matrixPoints(
  env: { OSRM_BASE_URL?: string } | string,
  points: readonly LatLng[],
  options: { vehicle?: Vehicle } = {},
): Promise<MatrixResult> {
  const vehicle = options.vehicle ?? 'moto';
  if (points.length === 0) return { source: 'geodesic', durationsS: [], distancesM: [] };
  if (points.length === 1)
    return { source: 'geodesic', durationsS: [[0]], distancesM: [[0]] };
  const url =
    `${osrmBase(env)}/table/v1/driving/${coordString(points)}?annotations=duration,distance`;
  const data = (await fetchOsrm(url)) as OsrmTableAnswer | null;
  if (
    data?.code === 'Ok' &&
    Array.isArray(data.durations) &&
    data.durations.length === points.length &&
    data.durations.every((row) => Array.isArray(row) && row.length === points.length)
  ) {
    const fallback = geodesicMatrix(points, vehicle);
    const durationsS = data.durations.map((row, i) =>
      row.map((value, j) =>
        typeof value === 'number' && Number.isFinite(value)
          ? value
          : (fallback.durationsS[i]?.[j] ?? 0),
      ),
    );
    const distancesM = Array.isArray(data.distances)
      ? data.distances.map((row, i) =>
          row.map((value, j) =>
            typeof value === 'number' && Number.isFinite(value)
              ? value
              : (fallback.distancesM[i]?.[j] ?? 0),
          ),
        )
      : fallback.distancesM;
    return { source: 'osrm', durationsS, distancesM };
  }
  return geodesicMatrix(points, vehicle);
}

/** Path length over a cost matrix for an ordered index list. */
export function sequenceCost(cost: readonly (readonly number[])[], order: readonly number[]): number {
  let total = 0;
  for (let i = 1; i < order.length; i += 1) {
    total += cost[order[i - 1] as number]?.[order[i] as number] ?? 0;
  }
  return total;
}

/** Nearest-neighbour seed plus 2-opt and relocate moves over an open or closed path. */
export function solveOpenTsp(
  cost: readonly (readonly number[])[],
  options: { startIndex?: number; endIndex?: number; closed?: boolean } = {},
): number[] {
  const n = cost.length;
  if (n <= 1) return [...Array.from({ length: n }, (_, i) => i)];
  const fixedStart = options.startIndex;
  const fixedEnd = options.endIndex;
  const middle: number[] = [];
  for (let i = 0; i < n; i += 1) {
    if (i !== fixedStart && i !== fixedEnd) middle.push(i);
  }
  const path: number[] = [];
  if (fixedStart !== undefined) path.push(fixedStart);
  let current = fixedStart;
  while (middle.length > 0) {
    let bestPos = 0;
    let bestCost = Infinity;
    for (let i = 0; i < middle.length; i += 1) {
      const idx = middle[i] as number;
      const step =
        current === undefined
          ? 0
          : typeof cost[current]?.[idx] === 'number'
            ? (cost[current]?.[idx] as number)
            : Infinity;
      if (step < bestCost) {
        bestCost = step;
        bestPos = i;
      }
    }
    const next = middle.splice(bestPos, 1)[0] as number;
    path.push(next);
    current = next;
  }
  if (fixedEnd !== undefined) path.push(fixedEnd);
  else if (options.closed && fixedStart !== undefined) path.push(fixedStart);
  const costOf = (order: readonly number[]): number => {
    let total = 0;
    for (let i = 1; i < order.length; i += 1)
      total += cost[order[i - 1] as number]?.[order[i] as number] ?? 0;
    return total;
  };
  const movableFrom = fixedStart !== undefined ? 1 : 0;
  const movableTo = fixedEnd !== undefined || options.closed ? path.length - 1 : path.length;
  let improved = true;
  let guard = 0;
  while (improved && guard < 200) {
    improved = false;
    guard += 1;
    let best = costOf(path);
    let candidate: number[] | null = null;
    for (let i = movableFrom; i < movableTo - 1; i += 1) {
      for (let j = i + 1; j < movableTo; j += 1) {
        const next = [...path];
        const segment = next.slice(i, j + 1).reverse();
        next.splice(i, segment.length, ...segment);
        const value = costOf(next);
        if (value + 1e-6 < best) {
          best = value;
          candidate = next;
        }
      }
    }
    for (let i = movableFrom; i < movableTo; i += 1) {
      for (let j = movableFrom; j < movableTo; j += 1) {
        if (i === j) continue;
        const next = [...path];
        const [node] = next.splice(i, 1);
        if (node === undefined) continue;
        next.splice(j, 0, node);
        const value = costOf(next);
        if (value + 1e-6 < best) {
          best = value;
          candidate = next;
        }
      }
    }
    if (candidate) {
      path.splice(0, path.length, ...candidate);
      improved = true;
    }
  }
  return path;
}
