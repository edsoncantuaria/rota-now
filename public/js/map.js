/* Static drawing of the city as SVG: landing and sign-in backgrounds, and devices without WebGL. */
import { AVENUE, cityShapes } from './city-shapes.js';
import { PINS } from './pins.js';
export { pinIcon } from './pins.js';

const NS = 'http://www.w3.org/2000/svg';
const OVERSCROLL = 450;
const ZOOM_MAX = 3;

function el(tag, attrs, parent) {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  parent?.appendChild(node);
  return node;
}

const lineD = (pts) => `M${pts.map((p) => `${p[0]} ${p[1]}`).join(' L')}`;

const strokes = (list, color, extra = 0) =>
  `<g stroke="${color}" fill="none">${list
    .map((s) => `<path d="${lineD([s.from, s.to])}" stroke-width="${s.width + extra}"/>`)
    .join('')}</g>`;

function baseSvg(city) {
  const shapes = cityShapes(city);
  const blocks = shapes.blocks
    .map(
      (b) =>
        `<rect x="${b.x0}" y="${b.y0}" width="${b.x1 - b.x0}" height="${b.y1 - b.y0}" rx="6" fill="${b.color}"/>`,
    )
    .join('');
  const labels = shapes.labels
    .map(
      (l) =>
        `<text transform="translate(${l.x} ${l.y}) rotate(${l.rot})" class="mp-txt ${l.cls}" text-anchor="middle" dominant-baseline="central">${l.text}</text>`,
    )
    .join('');
  return [
    `<rect x="-900" y="-900" width="3400" height="2800" fill="${shapes.background}"/>`,
    blocks,
    strokes(shapes.streets, '#c6d0d8', 4),
    strokes(shapes.streets, '#f8fafc'),
    `<path d="${lineD(AVENUE)}" stroke="#d9a441" stroke-width="1.5" stroke-dasharray="14 14"/>`,
    `<path d="${lineD(shapes.river)}Z" fill="#c9ddec" stroke="#a9c2d4" stroke-width="3"/>`,
    strokes(shapes.bridges, '#c6d0d8', 4),
    strokes(shapes.bridges, '#f8fafc'),
    labels,
  ].join('');
}

const MAP_CSS =
  '.mp-txt{font-family:Geologica,sans-serif;paint-order:stroke;stroke-linejoin:round}.mp-rua{font-size:14px;font-weight:600;letter-spacing:.04em;fill:#6b7a87;stroke:#e3e9ee;stroke-width:4px}.mp-av{font-size:15px;font-weight:600;letter-spacing:.04em;fill:#4c5d6b;stroke:#e3e9ee;stroke-width:5px}.mp-park{font-size:15px;font-weight:600;fill:#5d7a52;stroke:#e3e9ee;stroke-width:4px}.mp-rio{font-size:14px;font-weight:600;letter-spacing:.4em;fill:#5e8aa6;stroke:none}';

/** Creates the map inside `container`. `label` is the accessible name. */
export function createMap(container, city, label) {
  const { width: W, height: H } = city.size;
  const svg = el(
    'svg',
    {
      class: 'mapa',
      viewBox: `0 0 ${W} ${H}`,
      preserveAspectRatio: 'xMidYMid slice',
      role: 'img',
      'aria-label': label,
    },
    null,
  );
  el('style', {}, svg).textContent = MAP_CSS;
  const world = el('g', { class: 'mundo' }, svg);
  el('g', {}, world).innerHTML = baseSvg(city);
  const routes = el(
    'g',
    { class: 'camada-rotas', fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
    world,
  );
  const pinsLayer = el('g', { class: 'camada-pinos' }, world);
  container.appendChild(svg);

  const view = { s: 1, tx: 0, ty: 0, pins: {}, routes: {} };
  const fit = () => {
    const r = svg.getBoundingClientRect();
    return Math.max(r.width / W, r.height / H) || 1;
  };
  const place = (p) => {
    p.g.style.transform = `translate(${p.x}px,${p.y}px) scale(${p.scale / (fit() * view.s)})`;
  };
  const apply = () => {
    world.style.transform = `translate(${view.tx}px,${view.ty}px) scale(${view.s})`;
    svg.style.setProperty('--ks', String(fit() * view.s));
    Object.values(view.pins).forEach(place);
  };
  const clampPan = (s, r, kk, ox, oy) => {
    const minTx = (r.width - ox) / kk - s * (W + OVERSCROLL);
    const maxTx = -ox / kk + s * OVERSCROLL;
    const minTy = (r.height - oy) / kk - s * (H + OVERSCROLL);
    const maxTy = -oy / kk + s * OVERSCROLL;
    view.tx = Math.min(maxTx, Math.max(minTx, view.tx));
    view.ty = Math.min(maxTy, Math.max(minTy, view.ty));
  };

  const api = {
    el: svg,
    clear() {
      routes.innerHTML = '';
      pinsLayer.innerHTML = '';
      view.pins = {};
      view.routes = {};
    },
    route(id, pts, { active = false, progress = 0 } = {}) {
      const g = el('g', { class: `rota${active ? ' ativa' : ''}`, 'data-id': id }, routes);
      el('path', { d: lineD(pts), stroke: '#ffffff' }, g).style.strokeWidth =
        'calc(11px / var(--ks, 1))';
      const plan = el(
        'path',
        { d: lineD(pts), stroke: active ? '#1d6fb8' : '#9aa4ae', 'stroke-dasharray': '1 11' },
        g,
      );
      plan.style.strokeWidth = 'calc(4px / var(--ks, 1))';
      plan.style.opacity = active ? '1' : '0.7';
      const trail = el(
        'path',
        {
          d: lineD(pts),
          pathLength: '1',
          stroke: '#1d6fb8',
          'stroke-dasharray': '1',
          'stroke-dashoffset': String(1 - progress),
        },
        g,
      );
      trail.style.strokeWidth = `calc(${active ? 6 : 4}px / var(--ks, 1))`;
      trail.style.opacity = active ? '1' : '0.55';
      view.routes[id] = trail;
    },
    trail(id, p) {
      const path = view.routes[id];
      if (path) path.style.strokeDashoffset = String(1 - p);
    },
    pin(id, kind, { x = 0, y = 0, scale = 1, letter = '' } = {}) {
      const g = el('g', { class: `pino pino-${kind}`, 'data-id': id }, pinsLayer);
      g.innerHTML = PINS[kind](letter);
      g.style.transformBox = 'view-box';
      const p = { g, x, y, scale };
      view.pins[id] = p;
      g.style.transition = 'none';
      place(p);
      g.getBoundingClientRect();
      g.style.transition = '';
    },
    move(id, x, y) {
      const p = view.pins[id];
      if (!p) return;
      Object.assign(p, { x, y });
      place(p);
    },
    /** Frames a rectangle (map units) inside the free screen area; margins are in px. */
    camera(box, margins = {}, zoomMax = 2.2, zoomMin = 1) {
      const r = svg.getBoundingClientRect();
      const kk = Math.max(r.width / W, r.height / H);
      const m = { e: 0, d: 0, t: 0, b: 0, ...margins };
      const [freeW, freeH] = [r.width - m.e - m.d, r.height - m.t - m.b];
      const [bw, bh] = [Math.max(box[2] - box[0], 160), Math.max(box[3] - box[1], 160)];
      const s = Math.max(Math.min(freeW / (bw * kk), freeH / (bh * kk), zoomMax), zoomMin);
      const [cx, cy] = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
      const [ox, oy] = [(r.width - W * kk) / 2, (r.height - H * kk) / 2];
      view.s = s;
      view.tx = (m.e + freeW / 2 - ox) / kk - s * cx;
      view.ty = (m.t + freeH / 2 - oy) / kk - s * cy;
      if (s >= 1) clampPan(s, r, kk, ox, oy);
      apply();
    },
    zoom(factor) {
      const r = svg.getBoundingClientRect();
      const kk = Math.max(r.width / W, r.height / H);
      const ns = Math.min(ZOOM_MAX, Math.max(1, view.s * factor));
      const [ox, oy] = [(r.width - W * kk) / 2, (r.height - H * kk) / 2];
      const [cx, cy] = [(r.width / 2 - ox) / kk, (r.height / 2 - oy) / kk];
      const [wx, wy] = [(cx - view.tx) / view.s, (cy - view.ty) / view.s];
      view.s = ns;
      view.tx = cx - ns * wx;
      view.ty = cy - ns * wy;
      clampPan(ns, r, kk, ox, oy);
      apply();
    },
    raise(suffix) {
      pinsLayer.querySelectorAll(`[data-id$="${suffix}"]`).forEach((n) => pinsLayer.appendChild(n));
    },
    follow(immediate) {
      svg.classList.toggle('sem-trans', immediate);
    },
    reapply: apply,
  };
  window.addEventListener('resize', apply);
  return api;
}
