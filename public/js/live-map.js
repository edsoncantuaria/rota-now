/* Operational map (board, history, team, courier): MapLibre GL over GeoJSON generated from the city,
 * with no tiles and no network. Same interface as the static map, which is the fallback without WebGL. */
import { cityShapes } from './city-shapes.js';
import { createMap as createStaticMap } from './map.js';
import { PINS, PIN_BOX } from './pins.js';
import { cameraFor } from './live-camera.js';
import { baseStyle, lineFeature, partial } from './live-style.js';

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

function element(className, html = '') {
  const node = document.createElement('div');
  node.className = className;
  node.innerHTML = html;
  return node;
}

function pinElement(kind, letter, scale) {
  const [x, y, w, h] = PIN_BOX[kind].split(' ').map(Number);
  const node = element(
    `pino pino-${kind}`,
    `<svg width="${w * scale}" height="${h * scale}" viewBox="${PIN_BOX[kind]}" aria-hidden="true">${PINS[kind](letter)}</svg>`,
  );
  return { node, offset: [x * scale, y * scale] };
}

/** The map is one labelled image: MapLibre marks every marker as a button, which they are not. */
function decorative(node) {
  node.removeAttribute('role');
  node.removeAttribute('tabindex');
  node.setAttribute('aria-hidden', 'true');
}

export function createMap(container, city, label) {
  const maplibre = window.maplibregl;
  const view = cameraFor(city);
  const root = element('mapa mapa-gl');
  root.setAttribute('role', 'img');
  root.setAttribute('aria-label', label);
  container.appendChild(root);
  let gl;
  try {
    gl = new maplibre.Map({
      container: root,
      style: baseStyle(city, view),
      center: view.lngLat([city.size.width / 2, city.size.height / 2]),
      zoom: view.zoomFor(1, root),
      attributionControl: false,
      interactive: true,
      dragRotate: false,
      pitchWithRotate: false,
      touchPitch: false,
      keyboard: false,
      fadeDuration: 0,
    });
  } catch {
    root.remove();
    return createStaticMap(container, city, label);
  }
  gl.touchZoomRotate.disableRotation();

  // Real tiles carry their own labels; the drawn city adds its own street names.
  if (!city.tiles?.url) {
    for (const l of cityShapes(city).labels) {
      const node = element(`mp-rotulo ${l.cls}`);
      node.textContent = l.text;
      const marker = new maplibre.Marker({
        element: node,
        rotation: l.rot,
        rotationAlignment: 'map',
      });
      marker.setLngLat(view.lngLat([l.x, l.y])).addTo(gl);
      decorative(node);
    }
  } else {
    gl.addControl(new maplibre.AttributionControl({ customAttribution: city.tiles.attribution }));
  }

  const routes = new Map();
  const pins = new Map();
  const sync = () => {
    const list = [...routes.values()].sort((a, b) => Number(a.active) - Number(b.active));
    const data = (progressive) => ({
      type: 'FeatureCollection',
      features: list.map((r) =>
        lineFeature(view, progressive ? partial(r.points, r.progress) : r.points, r.active),
      ),
    });
    gl.getSource('plan')?.setData(data(false));
    gl.getSource('trail')?.setData(data(true));
  };
  gl.on('load', sync);
  gl.on('movestart', () => root.classList.add('movendo'));
  gl.on('moveend', () => root.classList.remove('movendo'));

  return {
    el: root,
    clear() {
      routes.clear();
      pins.forEach((p) => p.remove());
      pins.clear();
      sync();
    },
    route(id, points, { active = false, progress = 0 } = {}) {
      routes.set(id, { points, active, progress });
      sync();
    },
    trail(id, progress) {
      const route = routes.get(id);
      if (!route) return;
      route.progress = progress;
      sync();
    },
    pin(id, kind, { x = 0, y = 0, scale = 1, letter = '' } = {}) {
      const { node, offset } = pinElement(kind, letter, scale);
      node.dataset.id = id;
      const marker = new maplibre.Marker({ element: node, anchor: 'top-left', offset })
        .setLngLat(view.lngLat([x, y]))
        .addTo(gl);
      decorative(node);
      pins.set(id, marker);
    },
    move(id, x, y) {
      pins.get(id)?.setLngLat(view.lngLat([x, y]));
    },
    /** Moves a pin above the others (the selected order). */
    raise(suffix) {
      for (const [id, marker] of pins)
        if (id.endsWith(suffix)) marker.getElement().parentNode.appendChild(marker.getElement());
    },
    /** Replay scrubbing follows the hand, so pins stop easing between positions. */
    follow(immediate) {
      root.classList.toggle('sem-trans', immediate);
    },
    camera(box, margins = {}, zoomMax = 2.2, zoomMin = 1) {
      const target = view.frame(box, margins, root, zoomMax, zoomMin);
      gl.resize();
      gl.easeTo({ ...target, duration: reduced() ? 0 : 360 });
    },
    zoom(factor) {
      const next = gl.getZoom() + Math.log2(factor);
      const [min, max] = [view.zoomFor(0.7, root), view.zoomFor(3, root)];
      gl.easeTo({ zoom: Math.min(max, Math.max(min, next)), duration: reduced() ? 0 : 160 });
    },
    reapply: () => gl.resize(),
  };
}
