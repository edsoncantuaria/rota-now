import { atPoint, coordinates, withPointAddress } from '../address/model';
import { reverseGeocode, type GeoResult } from '../lib/geocode';
import type { LatLng } from '../lib/types';
import { emptyPlace, newId, placeAt, type Draft, type Place } from './model';
import type { Picking, PlannerState } from './Planner';

/** Applies a map click to the field that is waiting for a point. */
function place(draft: Draft, { target, id }: Picking, point: LatLng): Draft {
  const picked = { ...placeAt(point), fromMap: true };
  const move = (current: Place): Place => atPoint(current, point);
  switch (target) {
    case 'start':
      return { ...draft, start: move(draft.start) };
    case 'end':
      return { ...draft, end: move(draft.end) };
    case 'new-single':
      return {
        ...draft,
        singles: [...draft.singles, { id: newId(), type: 'dropoff', place: picked }],
      };
    case 'new-pair':
      return {
        ...draft,
        pairs: draft.pairs.map((p) => (p.id === id ? { ...p, dropoff: move(p.dropoff) } : p)),
      };
    case 'single':
      return {
        ...draft,
        singles: draft.singles.map((s) => (s.id === id ? { ...s, place: move(s.place) } : s)),
      };
    default:
      return {
        ...draft,
        pairs: draft.pairs.map((p) => (p.id === id ? { ...p, [target]: move(p[target]) } : p)),
      };
  }
}

/** Writes the address of a clicked point into the empty fields of every place marked there. */
function named(draft: Draft, point: LatLng, found: GeoResult): Draft {
  const name = (p: Place): Place => {
    if (p.lat !== point.lat || p.lng !== point.lng) return p;
    if (!p.street && p.text !== coordinates(point)) return p;
    return withPointAddress(p, found);
  };
  return {
    ...draft,
    start: name(draft.start),
    end: name(draft.end),
    pairs: draft.pairs.map((p) => ({ ...p, pickup: name(p.pickup), dropoff: name(p.dropoff) })),
    singles: draft.singles.map((s) => ({ ...s, place: name(s.place) })),
  };
}

export function mapPicker(
  picking: Picking,
  setPlanner: (update: (state: PlannerState) => PlannerState) => void,
  setPicking: (picking: Picking | null) => void,
  onError: (error: unknown) => void,
): (point: LatLng) => void {
  const change = (update: (draft: Draft) => Draft) =>
    setPlanner((s) => ({ ...s, draft: update(s.draft), result: null, planId: null, sent: null }));
  const describe = (point: LatLng) =>
    reverseGeocode(point).then((found) => {
      if (found) setPlanner((s) => ({ ...s, draft: named(s.draft, point, found) }));
    }, onError);
  return (point) => {
    void describe(point);
    // A new pair takes two clicks: the first creates it at the pickup, the second sets the delivery.
    if (picking.target === 'new-pair' && !picking.id) {
      const id = newId();
      change((d) => ({
        ...d,
        pairs: [
          ...d.pairs,
          { id, pickup: { ...placeAt(point), fromMap: true }, dropoff: emptyPlace() },
        ],
      }));
      setPicking({ target: 'new-pair', id });
      return;
    }
    change((d) => place(d, picking, point));
    setPicking(null);
  };
}
