import type { LatLng, Order, PlanStop } from '../lib/types';

export const COURIER_COLORS = ['#0a7b5a', '#1d4ed8', '#6d28d9', '#b4235a', '#92500e', '#0e7490'];

export const OPEN_STATUSES = [
  'pending',
  'assigned',
  'en_route_pickup',
  'picked_up',
  'en_route_dropoff',
  'arrived',
];
const COLLECTED = ['picked_up', 'en_route_dropoff', 'arrived'];

export const isOpen = (order: Order): boolean => OPEN_STATUSES.includes(order.storedStatus);

export interface SequenceStop extends LatLng {
  key: string;
  orderId: string;
  label: string;
  kind: 'pickup' | 'dropoff';
}

/**
 * Stops still ahead of one courier. A route sent from the planner fixes the order;
 * otherwise orders run in assignment order, each pickup before its delivery.
 */
export function courierSequence(
  courierId: string,
  orders: readonly Order[],
  plan: readonly Pick<PlanStop, 'type' | 'orderId'>[] = [],
): SequenceStop[] {
  const mine = orders
    .filter((o) => o.courier?.id === courierId && isOpen(o))
    .sort((a, b) => (a.assignedAt ?? a.createdAt) - (b.assignedAt ?? b.createdAt));
  const stops = mine.flatMap((order): SequenceStop[] => {
    const dropoff: SequenceStop = {
      key: `${order.id}:dropoff`,
      orderId: order.id,
      label: `${order.label} · ${order.customer}`,
      kind: 'dropoff',
      ...order.dest,
    };
    if (COLLECTED.includes(order.storedStatus)) return [dropoff];
    const pickup: SequenceStop = {
      key: `${order.id}:pickup`,
      orderId: order.id,
      label: `${order.label} · ${order.store.name}`,
      kind: 'pickup',
      lat: order.store.lat,
      lng: order.store.lng,
    };
    return [pickup, dropoff];
  });
  const rank = (stop: SequenceStop): number => {
    const at = plan.findIndex((p) => p.orderId === stop.orderId && p.type === stop.kind);
    return at === -1 ? plan.length : at;
  };
  return plan.length ? stops.sort((a, b) => rank(a) - rank(b)) : stops;
}

export const pointsParam = (points: readonly LatLng[]): string =>
  points.map((p) => `${p.lat.toFixed(5)},${p.lng.toFixed(5)}`).join(';');
