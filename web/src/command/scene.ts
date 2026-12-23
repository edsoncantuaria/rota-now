import type { useI18n } from '../i18n';
import { formatClock, initials } from '../lib/format';
import type { LngLat } from '../lib/geo';
import { motionOf, motionText } from '../lib/motion';
import type { Alert, LatLng, Order, OrdersResponse, Replay } from '../lib/types';
import type { MapCourier, MapLine, MapPin, MapRing, MapStop } from '../map/MapView';
import type { PlannerState } from '../planner/Planner';
import { CLOSED } from './filters';
import { trailAt } from './trail';
import type { CourierRoute } from './useOperation';

export interface SceneInput {
  data: OrdersResponse | null;
  replay: Replay | null;
  replayAt: number;
  /** Present while the Route Planner is open: the map then shows the plan instead of the queue. */
  planner: PlannerState | null;
  /** Focused driver: only their marker, route and stops are drawn. */
  solo?: string | null;
  visible: Order[];
  routes: CourierRoute[];
  alerts: Alert[];
  selection: { id: string } | null;
  radius: number;
  focus: { point: LatLng; name: string } | null;
  now: number;
  t: ReturnType<typeof useI18n>['t'];
}

/** Everything drawn on the Command Center map for the current state. */
export function buildScene({
  data,
  replay,
  replayAt,
  planner,
  solo = null,
  visible,
  routes: allRoutes,
  alerts: allAlerts,
  selection,
  radius,
  focus,
  now,
  t,
}: SceneInput) {
  const selectedOrder = data?.orders.find((o) => o.id === selection?.id);
  const routes = solo ? allRoutes.filter((r) => r.courierId === solo) : allRoutes;
  const alerts = solo
    ? allAlerts.filter(
        (a) =>
          a.courierId === solo ||
          data?.orders.some((o) => o.id === a.orderId && o.courier?.id === solo),
      )
    : allAlerts;
  const stops: MapStop[] = [];
  const lines: MapLine[] = [];
  const pins: MapPin[] = [];
  const rings: MapRing[] = [];
  let pinsCouriers: MapCourier[] = [];
  if (!data) return { stops, lines, pins, rings, couriers: pinsCouriers };

  if (replay) {
    const planned = replay.planned.geometry?.coordinates;
    if (planned)
      lines.push({ id: 'planned', color: '#1d4ed8', coordinates: planned, dashed: true });
    const position = trailAt(replay.trail, replayAt);
    const walked: LngLat[] = replay.trail
      .filter((p) => p.at <= replayAt)
      .map((p) => [p.lng, p.lat]);
    if (position) walked.push([position.lng, position.lat]);
    if (walked.length > 1)
      lines.push({ id: 'traveled', color: '#0a7b5a', coordinates: walked, width: 5 });
    const courier = data.couriers.find((c) => c.id === replay.courierId);
    if (position && courier)
      pinsCouriers = [
        {
          id: courier.id,
          name: courier.name,
          initials: initials(courier.name),
          color: '#0a7b5a',
          ...position,
        },
      ];
    return { stops, lines, pins, rings, couriers: pinsCouriers };
  }

  pinsCouriers = data.couriers
    .filter((c) => c.state === 'active' && c.position && (!solo || c.id === solo))
    .map((c) => {
      const motion = motionOf(c, now);
      return {
        id: c.id,
        name: c.name,
        initials: initials(c.name),
        color: routes.find((r) => r.courierId === c.id)?.color ?? '#0a7b5a',
        paused: !c.sharing,
        selected: selection?.id === c.id,
        vehicle: c.vehicle,
        status: t(c.sharing ? 'map.sharing' : 'queue.paused'),
        updated: formatClock(c.position!.at),
        readout: motionText(motion, t),
        stale: motion.kind === 'stale',
        heading: motion.kind === 'moving' ? motion.heading : null,
        flagged: c.gpsFlags.length > 0,
        lat: c.position!.lat,
        lng: c.position!.lng,
      };
    });

  if (planner) {
    const { result, draft } = planner;
    if (result) {
      lines.push({
        id: 'plan',
        color: '#0a7b5a',
        coordinates: result.geometry.coordinates,
        width: 5,
      });
      result.stops.forEach((stop, index) => {
        if (stop.type === 'end' && draft.endMode === 'return') return;
        pins.push({
          id: `plan-${index}`,
          text: stop.type === 'start' ? 'A' : stop.type === 'end' ? 'B' : String(index),
          label: t('map.stop', { n: index, label: stop.label }),
          bad: !stop.feasible,
          round: stop.type === 'dropoff',
          lat: stop.lat,
          lng: stop.lng,
        });
      });
    } else {
      const add = (
        id: string,
        text: string,
        place: { lat: number | null; lng: number | null; text: string },
        icon?: 'up' | 'down',
      ) => {
        if (place.lat !== null && place.lng !== null)
          pins.push({
            id,
            text,
            label: place.text || text,
            lat: place.lat,
            lng: place.lng,
            ...(icon ? { icon } : {}),
          });
      };
      add('a', 'A', draft.start);
      if (draft.endMode === 'end') add('b', 'B', draft.end);
      draft.pairs.forEach((p, i) => {
        add(`p${p.id}`, String(i + 1), p.pickup, 'up');
        add(`d${p.id}`, String(i + 1), p.dropoff, 'down');
      });
      draft.singles.forEach((s, i) => add(`s${s.id}`, `S${i + 1}`, s.place));
    }
    return { stops, lines, pins, rings, couriers: pinsCouriers };
  }

  const shown = new Set(visible.map((o) => o.id));
  const alertOf = (id: string) => {
    const kinds = alerts.filter((a) => a.orderId === id).map((a) => a.type);
    return kinds.includes('late')
      ? ('late' as const)
      : kinds.length
        ? ('risk' as const)
        : undefined;
  };
  for (const route of routes) {
    if (route.coordinates.length > 1)
      lines.push({
        id: route.courierId,
        color: route.color,
        coordinates: route.coordinates,
        width: selection?.id === route.courierId ? 6 : 4,
      });
    route.stops.forEach((stop, index) => {
      if (!shown.has(stop.orderId)) return;
      stops.push({
        id: stop.key,
        label:
          stop.kind === 'pickup'
            ? t('map.pickup', { label: stop.label })
            : t('map.stop', { n: index + 1, label: stop.label }),
        text: String(index + 1),
        kind: stop.kind,
        color: route.color,
        alert: stop.kind === 'dropoff' ? alertOf(stop.orderId) : undefined,
        selected: selection?.id === stop.orderId,
        lat: stop.lat,
        lng: stop.lng,
      });
    });
  }
  // A closed order is not in any route or filter; opening it still has to show where it went.
  const shownOrders =
    selectedOrder && !visible.includes(selectedOrder) ? [...visible, selectedOrder] : visible;
  const routed = new Set(routes.flatMap((r) => r.stops.map((s) => s.orderId)));
  for (const order of shownOrders) {
    if (routed.has(order.id)) continue;
    const done = CLOSED.includes(order.storedStatus);
    const waiting = !done && !order.courier;
    stops.push({
      id: `${order.id}:dropoff`,
      label: waiting
        ? t('map.unassigned', { label: `${order.label} · ${order.customer}` })
        : t('map.stop', { n: order.label, label: order.customer }),
      text: '',
      icon: done ? 'check' : 'box',
      kind: 'open',
      alert: alertOf(order.id),
      selected: selection?.id === order.id,
      ...order.dest,
    });
  }
  if (selectedOrder) {
    rings.push({
      id: 'pickup',
      color: '#1d4ed8',
      radiusM: radius,
      lat: selectedOrder.store.lat,
      lng: selectedOrder.store.lng,
    });
    rings.push({ id: 'dropoff', color: '#0a7b5a', radiusM: radius, ...selectedOrder.dest });
    if (!routed.has(selectedOrder.id))
      stops.push({
        id: `${selectedOrder.id}:store`,
        label: t('map.pickup', { label: selectedOrder.store.name }),
        text: 'A',
        kind: 'pickup',
        lat: selectedOrder.store.lat,
        lng: selectedOrder.store.lng,
      });
  }
  for (const alert of alerts) {
    const order = data.orders.find((o) => o.id === alert.orderId);
    if (order && order.id !== selectedOrder?.id)
      rings.push({
        id: alert.id,
        color: alert.type === 'late' ? '#c81e1e' : '#c27803',
        radiusM: radius * 1.6,
        ...order.dest,
      });
  }
  if (focus?.name)
    pins.push({ id: 'focus', text: '', icon: 'place', label: focus.name, ...focus.point });
  return { stops, lines, pins, rings, couriers: pinsCouriers };
}
