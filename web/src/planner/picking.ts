import type { LatLng } from '../lib/types';
import { emptyPlace, newId, placeAt, type Draft, type Place } from './model';
import type { Picking, PlannerState } from './Planner';

/** Applies a map click to the field that is waiting for a point. */
function place(draft: Draft, { target, id }: Picking, point: LatLng): Draft {
  const picked = placeAt(point);
  const move = (current: Place): Place => ({
    ...current,
    lat: point.lat,
    lng: point.lng,
    text: picked.text,
  });
  switch (target) {
    case 'start':
      return { ...draft, start: { ...draft.start, ...picked } };
    case 'end':
      return { ...draft, end: picked };
    case 'new-single':
      return {
        ...draft,
        singles: [...draft.singles, { id: newId(), type: 'dropoff', place: picked }],
      };
    case 'new-pair':
      return {
        ...draft,
        pairs: draft.pairs.map((p) => (p.id === id ? { ...p, dropoff: picked } : p)),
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

export function mapPicker(
  picking: Picking,
  setPlanner: (update: (state: PlannerState) => PlannerState) => void,
  setPicking: (picking: Picking | null) => void,
): (point: LatLng) => void {
  const change = (update: (draft: Draft) => Draft) =>
    setPlanner((s) => ({ ...s, draft: update(s.draft), result: null, planId: null, sent: null }));
  return (point) => {
    // A new pair takes two clicks: the first creates it at the pickup, the second sets the delivery.
    if (picking.target === 'new-pair' && !picking.id) {
      const id = newId();
      change((d) => ({
        ...d,
        pairs: [...d.pairs, { id, pickup: placeAt(point), dropoff: emptyPlace() }],
      }));
      setPicking({ target: 'new-pair', id });
      return;
    }
    change((d) => place(d, picking, point));
    setPicking(null);
  };
}
