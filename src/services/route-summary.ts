/* The readable before/after of a proposed change: what enters, leaves or moves. */
import type { LatLng } from '../domain/geo';
import type { Vehicle } from '../domain/orders';
import { routePoints } from '../domain/routing';
import type { Env } from '../env';
import type { RouteStop } from './route-state';

export interface SummaryStop {
  kind: RouteStop['kind'];
  label: string;
  change: 'added' | 'moved' | null;
}

export interface ChangeSummary {
  /** The load the change is about, when it is about one. */
  orderLabel: string | null;
  outcome: 'canceled' | 'pending' | 'failed' | 'reassign' | null;
  /** The route after the change, in order. */
  stops: SummaryStop[];
  removed: { kind: RouteStop['kind']; label: string }[];
  distanceDeltaM: number | null;
  durationDeltaS: number | null;
  /** How the deltas were measured; null when they could not be. */
  estimate: 'streets' | 'straight' | null;
}

async function measure(env: Env, from: LatLng | null, stops: RouteStop[], vehicle: Vehicle) {
  const points = [...(from ? [from] : []), ...stops];
  if (points.length < 2) return { distanceM: 0, durationS: 0, source: 'osrm' as const };
  return routePoints(env, points, { vehicle });
}

/** Stops common to both routes whose relative order changed. */
function movedKeys(before: RouteStop[], after: RouteStop[]): Set<string> {
  const stays = new Set(after.map((s) => s.key));
  const had = new Set(before.map((s) => s.key));
  const was = before.filter((s) => stays.has(s.key)).map((s) => s.key);
  const is = after.filter((s) => had.has(s.key)).map((s) => s.key);
  return new Set(is.filter((key, index) => was[index] !== key));
}

export async function summarize(
  env: Env,
  input: {
    before: RouteStop[];
    after: RouteStop[];
    from: LatLng | null;
    vehicle: Vehicle;
    orderLabel?: string | null;
    outcome?: ChangeSummary['outcome'];
  },
): Promise<ChangeSummary> {
  const { before, after, from, vehicle } = input;
  const had = new Set(before.map((s) => s.key));
  const stays = new Set(after.map((s) => s.key));
  const moved = movedKeys(before, after);
  const [was, is] = await Promise.all([
    measure(env, from, before, vehicle),
    measure(env, from, after, vehicle),
  ]);
  return {
    orderLabel: input.orderLabel ?? null,
    outcome: input.outcome ?? null,
    stops: after.map((s) => ({
      kind: s.kind,
      label: s.label,
      change: !had.has(s.key) ? 'added' : moved.has(s.key) ? 'moved' : null,
    })),
    removed: before.filter((s) => !stays.has(s.key)).map((s) => ({ kind: s.kind, label: s.label })),
    distanceDeltaM: Math.round(is.distanceM - was.distanceM),
    durationDeltaS: Math.round(is.durationS - was.durationS),
    estimate: is.source === 'osrm' && was.source === 'osrm' ? 'streets' : 'straight',
  };
}
