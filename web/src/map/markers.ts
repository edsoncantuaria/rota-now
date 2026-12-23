import maplibregl, { type Map as MapLibre, type Marker } from 'maplibre-gl';
import type { RefObject } from 'react';
import type { useI18n } from '../i18n';
import { bearing, cluster, interpolate } from '../lib/geo';
import type { LatLng, Vehicle } from '../lib/types';
import type { MapCourier, MapViewProps } from './MapView';

export type MarkIcon = 'check' | 'up' | 'down' | 'place' | 'alert' | 'box';

/** How long a marker takes to glide to its new position. */
export const GLIDE_MS = 900;

export interface Held {
  marker: Marker;
  signature: string;
  at: LatLng;
  frame?: number;
  /** Accumulated needle rotation, so it always turns the short way round. */
  angle?: number;
}

const element = (className: string, label: string, onClick?: () => void): HTMLElement => {
  const node = document.createElement(onClick ? 'button' : 'div');
  node.className = `mk ${className}`;
  node.setAttribute('aria-label', label);
  node.title = label;
  if (onClick) {
    (node as HTMLButtonElement).type = 'button';
    node.addEventListener('click', (event) => {
      event.stopPropagation();
      onClick();
    });
  } else node.setAttribute('role', 'img');
  return node;
};

const vehicleSvg = (icons: HTMLElement, vehicle: Vehicle): Node =>
  icons.querySelector(`[data-vehicle="${vehicle}"]`)!.cloneNode(true);

const markSvg = (icons: HTMLElement, name: MarkIcon): Node =>
  icons.querySelector(`[data-mark="${name}"]`)!.cloneNode(true);

export const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Moves a marker to its new place gradually, so pins glide instead of jumping. */
function glide(held: Held, to: LatLng): void {
  if (held.frame) cancelAnimationFrame(held.frame);
  const from = held.marker.getLngLat();
  held.at = to;
  if (reducedMotion()) {
    held.marker.setLngLat([to.lng, to.lat]);
    return;
  }
  const start = performance.now();
  const step = (now: number) => {
    const t = (now - start) / GLIDE_MS;
    const point = interpolate(from, to, t);
    held.marker.setLngLat([point.lng, point.lat]);
    if (t < 1) held.frame = requestAnimationFrame(step);
  };
  held.frame = requestAnimationFrame(step);
}

/** Colour, state and readout of a driver, updated in place so nothing blinks. */
function paintCourier(
  node: HTMLElement,
  courier: MapCourier,
  label: string,
  icons: HTMLElement,
): void {
  node.setAttribute('aria-label', label);
  node.title = label;
  const disc = node.querySelector<HTMLElement>('.mk-courier')!;
  disc.classList.toggle('is-paused', !!courier.paused);
  disc.classList.toggle('is-stale', !!courier.stale);
  disc.classList.toggle('is-selected', !!courier.selected);
  disc.classList.toggle('is-flagged', !!courier.flagged);
  disc.style.setProperty('--mk', courier.color);
  const badge = disc.querySelector('b');
  if (courier.flagged && !badge) {
    const warning = document.createElement('b');
    warning.append(markSvg(icons, 'alert'));
    disc.append(warning);
  } else if (!courier.flagged) badge?.remove();
  let tag = node.querySelector<HTMLElement>('.mk-tag');
  if (!courier.readout) {
    tag?.remove();
    return;
  }
  if (!tag) {
    tag = document.createElement('span');
    tag.className = 'mk-tag';
    node.append(tag);
  }
  const speed = document.createElement('em');
  speed.textContent = courier.readout;
  tag.replaceChildren(`${courier.initials} · `, speed);
}

/** Reconciles the HTML markers with what the scene asks for, keeping the ones that only moved. */
export function syncMarkers(
  instance: MapLibre,
  held_: Map<string, Held>,
  props: MapViewProps,
  latest: RefObject<MapViewProps>,
  t: ReturnType<typeof useI18n>['t'],
  icons: HTMLElement,
): void {
  const seen = new Set<string>();
  const place = (
    key: string,
    at: LatLng,
    signature: string,
    build: () => HTMLElement,
    move = false,
  ): Held => {
    seen.add(key);
    let held = held_.get(key);
    if (held && held.signature !== signature) {
      // Selection and alert state change the classes, not the position.
      const from = held.marker.getLngLat();
      held.marker.remove();
      held = {
        marker: new maplibregl.Marker({ element: build() }).setLngLat(from).addTo(instance),
        signature,
        at: { lat: from.lat, lng: from.lng },
      };
      held_.set(key, held);
    }
    if (!held) {
      const created = build();
      // Only a marker that is new to the map appears; a rebuilt one just changes.
      if (!created.matches('[data-testid="map-pin"], [data-testid="map-me"]'))
        created.firstElementChild?.classList.add('mk-new');
      held = {
        marker: new maplibregl.Marker({ element: created })
          .setLngLat([at.lng, at.lat])
          .addTo(instance),
        signature,
        at,
      };
      held_.set(key, held);
    } else if (held.at.lat !== at.lat || held.at.lng !== at.lng) {
      if (move) glide(held, at);
      else {
        held.at = at;
        held.marker.setLngLat([at.lng, at.lat]);
      }
    }
    return held;
  };

  const groups = cluster(
    (props.stops ?? []).filter((s) => !s.selected && !s.alert),
    (p) => instance.project([p.lng, p.lat]),
    instance.getZoom() >= 15 ? 0 : 26,
  );
  const singles = (props.stops ?? []).filter((s) => s.selected || s.alert);
  for (const group of groups) {
    if (group.items.length === 1) singles.push(group.items[0]!);
    else {
      const key = `cluster:${group.items.map((s) => s.id).join(',')}`;
      place(key, group, key, () => {
        const node = element('', t('map.cluster', { n: group.items.length }), () =>
          instance.easeTo({ center: [group.lng, group.lat], zoom: instance.getZoom() + 1.8 }),
        );
        const count = document.createElement('span');
        count.className = 'mk-cluster';
        count.textContent = String(group.items.length);
        node.append(count);
        return node;
      });
    }
  }
  for (const stop of singles) {
    const signature = [
      stop.kind,
      stop.text,
      stop.color,
      stop.alert,
      stop.selected,
      stop.label,
      stop.icon,
    ].join('|');
    place(`stop:${stop.id}`, stop, signature, () => {
      const node = element(
        '',
        stop.label,
        latest.current.onStop && (() => latest.current.onStop?.(stop.id)),
      );
      const halo = document.createElement('span');
      halo.className = `mk-halo ${stop.alert ? `is-${stop.alert}` : ''}`;
      const disc = document.createElement('span');
      disc.className = [
        'mk-stop',
        stop.kind === 'pickup' ? 'is-pickup' : '',
        stop.kind === 'open' ? 'is-open' : '',
        stop.selected ? 'is-selected' : '',
        stop.alert ? `is-${stop.alert}` : '',
      ].join(' ');
      if (stop.color) disc.style.setProperty('--mk', stop.color);
      if (stop.icon) disc.append(markSvg(icons, stop.icon));
      else disc.textContent = stop.text;
      halo.append(disc);
      node.append(halo);
      node.dataset.testid = 'map-stop';
      return node;
    });
  }
  for (const courier of props.couriers ?? []) {
    const signature = [courier.initials, courier.vehicle].join('|');
    const label = [
      t('map.courier', { name: courier.name }),
      courier.vehicle && t(`vehicle.${courier.vehicle}`),
      courier.status,
      courier.readout,
      courier.updated,
    ]
      .filter(Boolean)
      .join(' · ');
    const previous = held_.get(`courier:${courier.id}`);
    // The receiver's course when known; otherwise the direction of the last hop.
    const heading =
      courier.heading ??
      (previous && (previous.at.lat !== courier.lat || previous.at.lng !== courier.lng)
        ? bearing(previous.at, courier)
        : null);
    const held = place(
      `courier:${courier.id}`,
      courier,
      signature,
      () => {
        const node = element(
          '',
          label,
          latest.current.onCourier && (() => latest.current.onCourier?.(courier.id)),
        );
        const disc = document.createElement('span');
        disc.className = 'mk-courier';
        disc.append(
          courier.vehicle ? vehicleSvg(icons, courier.vehicle) : courier.initials,
          document.createElement('i'),
        );
        node.append(disc);
        node.dataset.testid = 'map-courier';
        node.style.zIndex = '3';
        return node;
      },
      true,
    );
    const node = held.marker.getElement();
    paintCourier(node, courier, label, icons);
    node.dataset.lat = courier.lat.toFixed(5);
    node.dataset.lng = courier.lng.toFixed(5);
    const needle = node.querySelector<HTMLElement>('i');
    if (needle) {
      needle.hidden = heading === null || !!courier.stale || !!courier.paused;
      if (heading !== null) {
        const from = held.angle ?? heading;
        held.angle = from + ((((heading - from) % 360) + 540) % 360) - 180;
        needle.style.transform = `rotate(${held.angle}deg)`;
      }
    }
  }
  for (const pin of props.pins ?? []) {
    const signature = [pin.text, pin.icon, pin.bad, pin.round, pin.label].join('|');
    place(`pin:${pin.id}`, pin, signature, () => {
      const node = element('', pin.label);
      const flag = document.createElement('span');
      flag.className = ['mk-pin', pin.round ? 'is-round' : '', pin.bad ? 'is-bad' : ''].join(' ');
      if (pin.icon) flag.append(markSvg(icons, pin.icon));
      if (pin.text) flag.append(pin.text);
      node.append(flag);
      node.dataset.testid = 'map-pin';
      node.style.zIndex = '4';
      return node;
    });
  }
  if (props.me)
    place('me', props.me, 'me', () => {
      const node = element('', t('map.you'));
      const dot = document.createElement('span');
      dot.className = 'mk-me';
      node.append(dot);
      node.dataset.testid = 'map-me';
      node.style.zIndex = '5';
      return node;
    });
  for (const [key, held] of held_) {
    if (seen.has(key)) continue;
    if (held.frame) cancelAnimationFrame(held.frame);
    held.marker.remove();
    held_.delete(key);
  }
}
