import type { Courier, LatLng, Order, OrdersResponse, Replay } from '../lib/types';
import type { PlannerState } from '../planner/Planner';
import { draftPlaces } from '../planner/model';
import { isOpen } from './sequence';
import type { CourierRoute } from './useOperation';

interface FrameInput {
  data: OrdersResponse | null;
  replay: Replay | null;
  /** Present while the Route Planner is open. */
  planner: PlannerState | null;
  focus: { point: LatLng; key: number } | null;
  selectedOrder: Order | undefined;
  selectedCourier: Courier | undefined;
  /** The focused driver, when the map shows only one. */
  soloCourier?: Courier;
  routes: CourierRoute[];
}

/** What the camera should show; it only moves when the key changes. */
export function frameFor({
  data,
  replay,
  planner,
  focus,
  selectedOrder,
  selectedCourier,
  soloCourier,
  routes,
}: FrameInput): {
  key: string;
  points: LatLng[];
} {
  if (!data) return { key: 'none', points: [] };
  if (replay)
    return {
      key: `replay:${replay.courierId}:${replay.planId}`,
      points: [
        ...replay.trail,
        ...(replay.planned.geometry?.coordinates ?? []).map(([lng, lat]) => ({ lat, lng })),
      ],
    };
  if (planner?.result)
    return {
      key: `plan:${planner.result.departureAt}:${planner.result.distanceM}`,
      points: planner.result.stops,
    };
  if (focus) return { key: `focus:${focus.key}`, points: [focus.point] };
  // Addresses chosen for the plan are framed; points clicked on the map are already in view.
  const chosen = planner ? draftPlaces(planner.draft).filter((p) => !p.fromMap) : [];
  if (planner && chosen.length > 0)
    return {
      key: `draft:${chosen.map((p) => `${p.lat},${p.lng}`).join('|')}`,
      points: draftPlaces(planner.draft),
    };
  if (selectedOrder)
    return {
      key: `order:${selectedOrder.id}`,
      points: [selectedOrder.store, selectedOrder.dest],
    };
  if (selectedCourier?.position) {
    const route = routes.find((r) => r.courierId === selectedCourier.id);
    return {
      key: `courier:${selectedCourier.id}`,
      points: [selectedCourier.position, ...(route?.stops ?? [])],
    };
  }
  if (soloCourier && !planner) {
    const route = routes.find((r) => r.courierId === soloCourier.id);
    return {
      key: `solo:${soloCourier.id}`,
      points: [...(soloCourier.position ? [soloCourier.position] : []), ...(route?.stops ?? [])],
    };
  }
  const open = data.orders.filter(isOpen);
  return {
    key: planner ? 'planning' : 'overview',
    points: [
      ...open.map((o) => o.dest),
      ...open.map((o) => o.store),
      ...data.couriers.flatMap((c) => (c.position ? [c.position] : [])),
    ],
  };
}
