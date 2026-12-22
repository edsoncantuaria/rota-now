/* The map stage and the replay ruler: what is drawn, where the camera looks, how time maps to position. */
import { bbox, pointAt, progressOf, trailAt } from '../geo.js';
import { clock, t } from '../i18n.js';
import { icon } from '../ui.js';
import { S, canLive, canReplay, current, isActive, nowMs } from './state.js';

const $ = (s) => document.querySelector(s);
const small = () => window.matchMedia('(max-width: 1100px)').matches;
const MAX_ZOOM = 1.5;
const MIN_ZOOM = 0.7;
let map = null;
let raf = 0;
let last = 0;

export const bindMap = (instance) => {
  map = instance;
};

const hasRoute = (o) => isActive(o) || o.storedStatus === 'delivered';

/** Courier position on screen units: replay position for the selected order, live position otherwise. */
export function courierXY(o) {
  const selected = o.id === S.sel;
  if (selected && S.mode === 'replay' && canReplay(o)) return replayXY(o);
  if (o.posXY) return o.posXY;
  return o.storeXY;
}

function windowOf(o) {
  const start = o.pickedUpAt ?? o.createdAt;
  return [start, o.deliveredAt ?? nowMs()];
}

function replayXY(o) {
  const [from, to] = windowOf(o);
  const trail = S.detail?.id === o.id ? S.detail.trailXY : [];
  if (trail.length >= 2) return trailAt(trail, from + S.p * (to - from));
  return pointAt(o.routeXY, S.p);
}

export function progressFor(o) {
  if (o.id === S.sel) {
    if (S.mode === 'replay' && canReplay(o)) return S.p;
    return o.storedStatus === 'delivered' ? 1 : o.progress;
  }
  return o.storedStatus === 'delivered' ? 1 : o.progress;
}

export function drawMap() {
  map.clear();
  const sel = current();
  for (const o of S.orders) {
    if (o.storedStatus === 'canceled') continue;
    const isSel = sel && o.id === sel.id;
    if (!isSel && o.storedStatus === 'delivered') continue;
    if (hasRoute(o) || isSel) {
      const xy = courierXY(o);
      const p =
        isSel && S.mode === 'replay' && canReplay(o) ? progressOf(o.routeXY, xy) : progressFor(o);
      map.route(o.id, o.routeXY, { active: isSel, progress: p });
    }
  }
  for (const o of S.orders) {
    if (o.storedStatus === 'canceled') continue;
    const isSel = sel && o.id === sel.id;
    if (o.storedStatus === 'pending' || isSel)
      map.pin(`d-${o.id}`, 'dest', { x: o.destXY[0], y: o.destXY[1], scale: isSel ? 1.1 : 0.85 });
    if (isSel) map.pin(`l-${o.id}`, 'store', { x: o.storeXY[0], y: o.storeXY[1] });
    if (o.courier && (isActive(o) || isSel)) {
      const [x, y] = courierXY(o);
      map.pin(`c-${o.id}`, 'courier', {
        x,
        y,
        letter: o.courier.firstName[0],
        scale: isSel ? 1.15 : 0.9,
      });
      if (o.status === 'late') map.pin(`a-${o.id}`, 'cone', { x: x + 30, y: y + 2, scale: 0.8 });
    }
  }
  if (sel) map.raise(sel.id);
  frame();
}

/** Moves pins and the trail without redrawing (live position events, replay scrubbing). */
export function updatePositions() {
  const sel = current();
  if (!sel) return;
  map.follow(S.mode === 'replay');
  const xy = courierXY(sel);
  if (hasRoute(sel))
    map.trail(
      sel.id,
      S.mode === 'replay' && canReplay(sel) ? progressOf(sel.routeXY, xy) : progressFor(sel),
    );
  for (const o of S.orders) {
    if (!o.courier || !(isActive(o) || o.id === S.sel)) continue;
    const [x, y] = courierXY(o);
    map.move(`c-${o.id}`, x, y);
    map.move(`a-${o.id}`, x + 30, y + 2);
  }
  renderReplay();
}

function margins() {
  const rect = (s) => $(s).getBoundingClientRect();
  const inspectorVisible = $('#inspetor').childElementCount > 0;
  if (!small())
    return {
      e: rect('.fila').right + 16,
      d: inspectorVisible ? innerWidth - rect('#inspetor').left + 16 : 16,
      t: rect('.topo').bottom + 16,
      b: innerHeight - rect('.replay').top + 12,
    };
  const sheet = document.body.dataset.vista === 'fila' ? rect('.fila') : rect('#inspetor');
  return { e: 12, d: 12, t: rect('.replay').bottom + 12, b: innerHeight - sheet.top + 12 };
}

export function frame() {
  const o = current();
  if (o && map)
    map.camera(
      bbox([...o.routeXY, ...(o.posXY ? [o.posXY] : [])], 70),
      margins(),
      MAX_ZOOM,
      MIN_ZOOM,
    );
}

export function renderReplay() {
  const o = current();
  const range = $('#regua');
  const replayable = canReplay(o);
  const live = canLive(o);
  const view =
    !o || (!replayable && !live) ? 'vazio' : S.mode === 'live' && live ? 'vivo' : 'replay';
  const panel = $('.replay');
  const changed = panel.dataset.modo !== view;
  panel.dataset.modo = view;
  range.disabled = !replayable;
  $('#play').disabled = !replayable;
  $('#m-vivo').disabled = !live;
  $('#m-vivo').setAttribute('aria-pressed', String(view === 'vivo'));
  $('#m-replay').disabled = !replayable;
  $('#m-replay').setAttribute('aria-pressed', String(view === 'replay'));
  range.value = Math.round(S.p * 1000);
  $('#feito').style.width = `calc((100% - 22px) * ${S.p})`;
  $('#play').innerHTML = icon(S.playing ? 'pausa' : 'play');
  $('#play').setAttribute('aria-label', S.playing ? t('replay.pause') : t('replay.play'));
  const [from, to] = o ? windowOf(o) : [0, 0];
  const at = Math.round(from + S.p * (to - from));
  $('#tempo').textContent = replayable ? clock(at) : '--:--';
  range.setAttribute(
    'aria-valuetext',
    replayable ? t('replay.at', { time: clock(at) }) : t('replay.unavailable'),
  );
  $('#marcas').innerHTML = replayable
    ? [0, 0.12, 0.45, 1].map((f) => `<span style="left:calc(${f * 100}%)"></span>`).join('')
    : '';
  if (changed && map) frame();
}

export function stop() {
  S.playing = false;
  cancelAnimationFrame(raf);
}

const REPLAY_MS = 20000;
export function play() {
  const o = current();
  if (!canReplay(o)) return;
  if (S.mode === 'live' || S.p >= 0.999) S.p = 0;
  S.mode = 'replay';
  S.playing = true;
  last = 0;
  const tick = (now) => {
    if (!S.playing) return;
    last ||= now;
    S.p = Math.min(1, S.p + (now - last) / (REPLAY_MS / S.speed));
    last = now;
    updatePositions();
    if (S.p >= 1) return (stop(), renderReplay());
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
}

export function toLive() {
  const o = current();
  stop();
  S.mode = 'live';
  S.p = o ? o.progress : 0;
  updatePositions();
}
