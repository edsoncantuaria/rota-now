/* Board state and the pure selectors over it. */
import { norm, t } from '../i18n.js';

export const S = {
  city: null,
  orders: [],
  couriers: [],
  stores: [],
  payments: null,
  sel: null,
  detail: null,
  filter: 'ativos',
  q: '',
  mode: 'live',
  p: 0,
  playing: false,
  speed: 1,
  offset: 0,
  conn: 'connecting',
};

export const nowMs = () => Date.now() + S.offset;
export const isActive = (o) => o.storedStatus === 'assigned' || o.storedStatus === 'picked_up';
export const canReplay = (o) =>
  !!o && (o.storedStatus === 'picked_up' || o.storedStatus === 'delivered');
export const canLive = (o) => !!o && isActive(o);
export const current = () => S.orders.find((o) => o.id === S.sel);
export const courierById = (id) => S.couriers.find((c) => c.id === id);
export const lateSort = (list) => [
  ...list.filter((o) => o.status === 'late'),
  ...list.filter((o) => o.status !== 'late'),
];

/** Adds the map-space geometry (x/y units) to what the API returns in lat/lng. */
export function prepare(order) {
  const { xy } = S.city;
  return {
    ...order,
    routeXY: order.route.map(xy),
    destXY: xy(order.dest),
    storeXY: xy(order.store),
    posXY: order.position ? xy(order.position) : null,
  };
}

export function matches(o, q) {
  if (!q) return true;
  const hay = [o.label, o.customer, o.courier?.name ?? '', o.store.name, o.address].join(' ');
  return norm(hay).includes(norm(q));
}

export function visible() {
  const list = S.orders.filter((o) => {
    if (S.filter === 'ativos' && (o.status === 'delivered' || o.status === 'canceled'))
      return false;
    if (S.filter === 'sem' && o.status !== 'pending') return false;
    if (S.filter === 'rota' && !isActive(o) && o.status !== 'late') return false;
    if (S.filter === 'atraso' && o.status !== 'late') return false;
    return matches(o, S.q);
  });
  return lateSort(list);
}

export function counts() {
  const on = (fn) => S.orders.filter(fn).length;
  return {
    ativos: on((o) => o.status !== 'delivered' && o.status !== 'canceled'),
    sem: on((o) => o.status === 'pending'),
    rota: on((o) => isActive(o)),
    atraso: on((o) => o.status === 'late'),
  };
}

export const statusLabel = (status) => t(`status.${status}`);
const STATUS_CLASS = {
  pending: 'sem',
  assigned: 'coleta',
  picked_up: 'caminho',
  late: 'atraso',
  delivered: 'ok',
  canceled: 'cancelado',
};
export const statusClass = (status) => STATUS_CLASS[status];

/** "4 s ago" in the UI language, from a timestamp. */
export function ago(at) {
  const secs = Math.max(0, Math.round((nowMs() - at) / 1000));
  const fmt = new Intl.RelativeTimeFormat(document.documentElement.lang, {
    numeric: 'always',
    style: 'narrow',
  });
  if (secs < 60) return fmt.format(-secs, 'second');
  if (secs < 3600) return fmt.format(-Math.round(secs / 60), 'minute');
  return fmt.format(-Math.round(secs / 3600), 'hour');
}
