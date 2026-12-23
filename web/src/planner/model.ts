import { filledParts, partsOf } from '../../../src/domain/address-fields';
import { coordinates, emptyAddress, type AddressValue } from '../address/model';
import { parseClock } from '../lib/format';
import type { LatLng, Order, Vehicle } from '../lib/types';

export interface Place extends AddressValue {
  readyFrom: string;
  dueBy: string;
  dwell: string;
}

export interface Pair {
  id: string;
  orderId?: string | undefined;
  pickup: Place;
  dropoff: Place;
}
export interface Single {
  id: string;
  type: 'pickup' | 'dropoff';
  place: Place;
}

export interface Draft {
  windows: boolean;
  departure: string;
  vehicle: Vehicle;
  start: Place;
  endMode: 'return' | 'end';
  end: Place;
  pairs: Pair[];
  singles: Single[];
}

export const emptyPlace = (): Place => ({
  ...emptyAddress(),
  readyFrom: '',
  dueBy: '',
  dwell: '3',
});

export const placeAt = (point: LatLng, text = coordinates(point)): Place => ({
  ...emptyPlace(),
  lat: point.lat,
  lng: point.lng,
  text,
});

export const emptyDraft = (): Draft => ({
  windows: false,
  departure: '',
  vehicle: 'moto',
  start: emptyPlace(),
  endMode: 'return',
  end: emptyPlace(),
  pairs: [],
  singles: [],
});

export const newId = (): string => Math.random().toString(36).slice(2, 10);

const located = (p: Place): boolean => p.lat !== null && p.lng !== null;

/** Every place of the draft that already has a point. */
export function draftPlaces(draft: Draft): (Place & LatLng)[] {
  return [
    draft.start,
    ...(draft.endMode === 'end' ? [draft.end] : []),
    ...draft.pairs.flatMap((p) => [p.pickup, p.dropoff]),
    ...draft.singles.map((s) => s.place),
  ].filter((p): p is Place & LatLng => located(p));
}

export type DraftError =
  'planner.needStart' | 'planner.needStops' | 'planner.needEnd' | 'new.invalidTime';

function toPlace(place: Place, windows: boolean, base: number) {
  const body: Record<string, unknown> = {
    ...filledParts(place),
    lat: place.lat,
    lng: place.lng,
  };
  const label = place.text.trim().slice(0, 120);
  if (label) body.label = label;
  if (!windows) return { body, ok: true };
  let ok = true;
  for (const field of ['readyFrom', 'dueBy'] as const) {
    if (!place[field].trim()) continue;
    const at = parseClock(place[field], base);
    if (at === null) ok = false;
    else body[field] = at;
  }
  const dwell = Number(place.dwell.trim() || '3');
  if (Number.isInteger(dwell) && dwell >= 0 && dwell <= 240) body.serviceMinutes = dwell;
  else ok = false;
  return { body, ok };
}

/** Body of POST /api/routes/plan, or the first thing still missing. */
export function toPlanRequest(
  draft: Draft,
  now: number,
): { body: Record<string, unknown> } | { error: DraftError } {
  if (!located(draft.start)) return { error: 'planner.needStart' };
  if (draft.endMode === 'end' && !located(draft.end)) return { error: 'planner.needEnd' };
  const pairs = draft.pairs.filter((p) => located(p.pickup) && located(p.dropoff));
  const singles = draft.singles.filter((s) => located(s.place));
  if (pairs.length + singles.length === 0) return { error: 'planner.needStops' };
  let ok = true;
  const convert = (place: Place) => {
    const result = toPlace(place, draft.windows, now);
    ok &&= result.ok;
    // Without time windows every stop still spends the default 3 minutes.
    return draft.windows ? result.body : { ...result.body, serviceMinutes: 3 };
  };
  const departureAt =
    draft.windows && draft.departure.trim() ? parseClock(draft.departure, now) : now;
  if (departureAt === null) return { error: 'new.invalidTime' };
  const start = convert(draft.start);
  delete start.serviceMinutes;
  const body = {
    start,
    ...(draft.endMode === 'return'
      ? { end: { mode: 'return' }, returnToStart: true }
      : {
          end: {
            ...filledParts(draft.end),
            lat: draft.end.lat,
            lng: draft.end.lng,
            label: draft.end.text.slice(0, 120),
          },
        }),
    items: pairs.map((p) => ({
      id: p.id,
      ...(p.orderId ? { orderId: p.orderId } : {}),
      pickup: convert(p.pickup),
      dropoff: convert(p.dropoff),
    })),
    singles: singles.map((s) => ({ ...convert(s.place), type: s.type })),
    departureAt,
    vehicle: draft.vehicle,
  };
  return ok ? { body } : { error: 'new.invalidTime' };
}

/** Open orders as planner pairs, starting from the first pickup. */
export function draftFromOrders(orders: readonly Order[], start: LatLng | null): Draft {
  const collected = ['picked_up', 'en_route_dropoff', 'arrived'];
  const draft = emptyDraft();
  const first = orders[0];
  const origin = start ?? (first ? { lat: first.store.lat, lng: first.store.lng } : null);
  if (origin)
    draft.start = start
      ? placeAt(origin, '')
      : { ...placeAt(origin, first?.store.name ?? ''), ...partsOf(first?.store ?? {}) };
  for (const order of orders) {
    const dropoff = {
      ...placeAt(order.dest, `${order.label} · ${order.customer}`),
      ...partsOf(order),
    };
    if (collected.includes(order.storedStatus))
      draft.singles.push({ id: newId(), type: 'dropoff', place: dropoff });
    else
      draft.pairs.push({
        id: newId(),
        orderId: order.id,
        pickup: {
          ...placeAt(order.store, `${order.label} · ${order.store.name}`),
          ...partsOf(order.store),
        },
        dropoff,
      });
  }
  return draft;
}
