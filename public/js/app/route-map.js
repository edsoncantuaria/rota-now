/* Courier map: route, pins, camera framing and ETA. */
import { bbox, pointAt, progressOf, routeLength } from '../geo.js';
import { clock } from '../i18n.js';
import { $, A, order, xy } from './state.js';

const SPEED = { bike: 250, moto: 467 };

export function eta(o) {
  const route = o.route.map(xy);
  const at = A.pos ? xy(A.pos) : route[0];
  const metersPerUnit = A.city.metersPerUnit;
  const remaining = routeLength(route) * (1 - progressOf(route, at)) * metersPerUnit;
  const minutes = Math.max(1, Math.ceil(remaining / SPEED[A.me.courier.vehicle]));
  return { meters: Math.round(remaining), minutes, at: clock(Date.now() + minutes * 60000) };
}

export function drawMap() {
  const map = A.map;
  const o = order();
  map.clear();
  if (!o || !['pickup', 'route', 'arrival'].includes(A.view))
    return frame([
      [A.city.grid.x[3], A.city.grid.y[2]],
      [A.city.grid.x[6], A.city.grid.y[4]],
    ]);
  const route = o.route.map(xy);
  const dest = xy(o.dest);
  const here = A.pos ? xy(A.pos) : o.status === 'picked_up' ? pointAt(route, 0) : route[0];
  map.route(o.id, route, {
    active: true,
    progress: o.status === 'picked_up' ? progressOf(route, here) : 0,
  });
  map.pin('l', 'store', { x: route[0][0], y: route[0][1] });
  map.pin('d', 'dest', { x: dest[0], y: dest[1], scale: 1.15 });
  map.pin('eu', 'courier', {
    x: here[0],
    y: here[1],
    letter: A.me.courier.firstName[0],
    scale: 1.2,
  });
  frame(A.view === 'pickup' ? [route[0], route[1] ?? route[0]] : [here, dest]);
}

/** Frames the points between the chips and the sheet, leaving room for the pin that rises above its anchor. */
function frame(points) {
  const sheet = $('#folha').getBoundingClientRect();
  const app = $('#app').getBoundingClientRect();
  const topBar = $('.app__topo').getBoundingClientRect().bottom - app.top;
  const notice = $('#aviso');
  const top = notice.hidden
    ? topBar
    : Math.max(topBar, notice.getBoundingClientRect().bottom - app.top);
  A.map.camera(
    bbox(points, 110),
    { e: 8, d: 8, t: top + 64, b: app.bottom - sheet.top + 12 },
    1.6,
    0.45,
  );
}
