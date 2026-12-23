import { ArrowDown, ArrowUp, Check, MapPin, Package, TriangleAlert } from 'lucide-react';
import maplibregl, { type GeoJSONSource, type Map as MapLibre } from 'maplibre-gl';
import { useEffect, useRef, useState } from 'react';
import { RJ_BOUNDS } from '../../../src/domain/region';
import { useI18n } from '../i18n';
import { circle, type LngLat } from '../lib/geo';
import { useTheme } from '../lib/prefs';
import { FLEET } from '../lib/vehicles';
import { VehicleIcon } from '../ui/VehicleIcon';
import type { AppConfig, LatLng, Vehicle } from '../lib/types';
import { GLIDE_MS, reducedMotion, syncMarkers, type Held, type MarkIcon } from './markers';
import { drawStateOutline, registerPmtiles, tintStyle } from './style';
import { drawZones, zoneTooltip } from './zones';

export interface MapStop extends LatLng {
  id: string;
  label: string;
  text: string;
  icon?: MarkIcon;
  kind: 'pickup' | 'dropoff' | 'open';
  color?: string | undefined;
  alert?: 'late' | 'risk' | undefined;
  selected?: boolean;
}
export interface MapCourier extends LatLng {
  id: string;
  name: string;
  initials: string;
  color: string;
  paused?: boolean;
  selected?: boolean;
  vehicle?: Vehicle;
  /** Status and last update, read by the marker's label. */
  status?: string;
  updated?: string;
  /** Its GPS is under suspicion. */
  flagged?: boolean;
  /** Speed or signal age shown under the marker; `stale` dims a marker that stopped reporting. */
  readout?: string;
  stale?: boolean;
  /** Course over ground while moving. */
  heading?: number | null;
}
export interface MapLine {
  id: string;
  color: string;
  coordinates: LngLat[];
  dashed?: boolean;
  width?: number;
}
export interface MapPin extends LatLng {
  id: string;
  text: string;
  icon?: MarkIcon;
  label: string;
  bad?: boolean;
  /** Deliveries are round, pickups and terminals square, as in the timeline. */
  round?: boolean;
}
export interface MapRing extends LatLng {
  id: string;
  radiusM: number;
  color: string;
}

export interface MapZone {
  id: string;
  color: string;
  geometry: { type: 'MultiPolygon'; coordinates: LngLat[][][] };
  title: string;
  detail: string;
}

export interface Bounds {
  minLng: number;
  minLat: number;
  maxLng: number;
  maxLat: number;
}

export interface MapViewProps {
  config: AppConfig | null;
  stops?: MapStop[];
  couriers?: MapCourier[];
  lines?: MapLine[];
  pins?: MapPin[];
  /** The viewer's own position. */
  me?: LatLng | null | undefined;
  rings?: MapRing[];
  zones?: MapZone[];
  /** Visible area, reported after the map settles. */
  onView?: ((bounds: Bounds) => void) | undefined;
  /** Points to frame; the camera moves only when `fitKey` changes. */
  fit?: LatLng[];
  fitKey?: string;
  padding?: { top: number; right: number; bottom: number; left: number };
  onStop?: (id: string) => void;
  onCourier?: (id: string) => void;
  onClick?: ((point: LatLng) => void) | undefined;
  interactive?: boolean;
  className?: string;
  /** Keeps the map centred on this point as it changes. */
  follow?: LatLng | null;
  /** The viewer dragged or zoomed the map by hand. */
  onUserMove?: (() => void) | undefined;
}

/** What a map with nothing to frame shows: the whole state. */
const STATE_VIEW: [LngLat, LngLat] = [
  [RJ_BOUNDS.minLng, RJ_BOUNDS.minLat],
  [RJ_BOUNDS.maxLng, RJ_BOUNDS.maxLat],
];

/** Icons the HTML markers draw, keyed by the name a stop or pin asks for. */
const MARK_ICONS = {
  check: Check,
  up: ArrowUp,
  down: ArrowDown,
  place: MapPin,
  alert: TriangleAlert,
  box: Package,
} satisfies Record<MarkIcon, typeof Check>;

export function MapView(props: MapViewProps) {
  const { t } = useI18n();
  const { theme } = useTheme();
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibre | null>(null);
  const [styleTick, setStyleTick] = useState(0);
  const [viewTick, setViewTick] = useState(0);
  const [failed, setFailed] = useState(false);
  const markers = useRef(new Map<string, Held>());
  const icons = useRef<HTMLSpanElement>(null);
  const following = useRef(false);
  const latest = useRef(props);
  latest.current = props;
  const styleUrl = props.config
    ? theme === 'dark'
      ? props.config.mapStyleDarkUrl
      : props.config.mapStyleUrl
    : null;
  const themeRef = useRef(theme);
  themeRef.current = theme;
  const shownStyle = useRef<string | null>(null);
  // Sources and layers can only be touched between `style.load` and the next style swap.
  const styleReady = useRef(false);

  useEffect(() => {
    if (!styleUrl || !host.current) return;
    if (map.current) {
      if (shownStyle.current !== styleUrl) {
        shownStyle.current = styleUrl;
        styleReady.current = false;
        map.current.setStyle(styleUrl, { diff: false });
      }
      return;
    }
    registerPmtiles();
    let instance: MapLibre;
    try {
      instance = new maplibregl.Map({
        container: host.current,
        style: styleUrl,
        bounds: STATE_VIEW,
        fitBoundsOptions: { padding: 16 },
        attributionControl: { compact: false },
        interactive: latest.current.interactive ?? true,
        dragRotate: false,
        pitchWithRotate: false,
      });
    } catch {
      setFailed(true);
      return;
    }
    shownStyle.current = styleUrl;
    map.current = instance;
    instance.on('style.load', () => {
      styleReady.current = true;
      tintStyle(instance, themeRef.current);
      drawStateOutline(instance, themeRef.current);
      setStyleTick((v) => v + 1);
    });
    instance.on('error', (event) => {
      if (!instance.isStyleLoaded() && /style/i.test(event.error?.message ?? '')) setFailed(true);
    });
    const report = () => {
      const view = instance.getBounds();
      // The visible area, readable from outside the canvas.
      host.current?.parentElement?.setAttribute(
        'data-view',
        [view.getWest(), view.getSouth(), view.getEast(), view.getNorth(), instance.getZoom()]
          .map((v) => v.toFixed(2))
          .join(','),
      );
      latest.current.onView?.({
        minLng: view.getWest(),
        minLat: view.getSouth(),
        maxLng: view.getEast(),
        maxLat: view.getNorth(),
      });
    };
    instance.on('load', report);
    instance.on('moveend', () => {
      setViewTick((v) => v + 1);
      report();
    });
    instance.on('click', (event) =>
      latest.current.onClick?.({ lat: event.lngLat.lat, lng: event.lngLat.lng }),
    );
    zoneTooltip(instance, () => !!latest.current.onClick);
    const moved = (event: { originalEvent?: unknown }) => {
      if (event.originalEvent) latest.current.onUserMove?.();
    };
    instance.on('dragstart', moved);
    instance.on('zoomstart', moved);
  }, [styleUrl]);

  useEffect(() => {
    const observer = new ResizeObserver(() => map.current?.resize());
    if (host.current) observer.observe(host.current);
    const held = markers.current;
    return () => {
      observer.disconnect();
      held.forEach((h) => h.frame && cancelAnimationFrame(h.frame));
      held.clear();
      map.current?.remove();
      map.current = null;
      styleReady.current = false;
    };
  }, []);

  useEffect(() => {
    if (map.current) map.current.getCanvas().style.cursor = props.onClick ? 'crosshair' : '';
  }, [props.onClick]);

  // Risk polygons sit under the routes and geofences.
  useEffect(() => {
    const instance = map.current;
    if (instance && styleReady.current) drawZones(instance, props.zones ?? []);
  }, [props.zones, styleTick]);

  // Polylines and geofence rings live in GeoJSON layers, rebuilt after each style swap.
  useEffect(() => {
    const instance = map.current;
    if (!instance || !styleReady.current) return;
    const lines = {
      type: 'FeatureCollection' as const,
      features: (props.lines ?? []).map((line) => ({
        type: 'Feature' as const,
        properties: { color: line.color, width: line.width ?? 4, dashed: line.dashed ? 1 : 0 },
        geometry: { type: 'LineString' as const, coordinates: line.coordinates },
      })),
    };
    const rings = {
      type: 'FeatureCollection' as const,
      features: (props.rings ?? []).map((ring) => ({
        type: 'Feature' as const,
        properties: { color: ring.color },
        geometry: { type: 'Polygon' as const, coordinates: [circle(ring, ring.radiusM)] },
      })),
    };
    const existing = instance.getSource('lines') as GeoJSONSource | undefined;
    if (existing) {
      existing.setData(lines);
      (instance.getSource('rings') as GeoJSONSource).setData(rings);
      return;
    }
    instance.addSource('rings', { type: 'geojson', data: rings });
    instance.addSource('lines', { type: 'geojson', data: lines });
    instance.addLayer({
      id: 'ring-fill',
      type: 'fill',
      source: 'rings',
      paint: { 'fill-color': ['get', 'color'], 'fill-opacity': 0.1 },
    });
    instance.addLayer({
      id: 'ring-line',
      type: 'line',
      source: 'rings',
      paint: { 'line-color': ['get', 'color'], 'line-width': 1.2, 'line-dasharray': [3, 2] },
    });
    instance.addLayer({
      id: 'line-casing',
      type: 'line',
      source: 'lines',
      filter: ['==', ['get', 'dashed'], 0],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': themeRef.current === 'dark' ? '#0b0f14' : '#ffffff',
        'line-width': ['+', ['get', 'width'], 3],
      },
    });
    instance.addLayer({
      id: 'line-solid',
      type: 'line',
      source: 'lines',
      filter: ['==', ['get', 'dashed'], 0],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'width'] },
    });
    instance.addLayer({
      id: 'line-dashed',
      type: 'line',
      source: 'lines',
      filter: ['==', ['get', 'dashed'], 1],
      layout: { 'line-join': 'round' },
      paint: { 'line-color': ['get', 'color'], 'line-width': 3, 'line-dasharray': [2, 1.5] },
    });
  }, [props.lines, props.rings, styleTick]);

  useEffect(() => {
    const instance = map.current;
    if (instance && icons.current)
      syncMarkers(instance, markers.current, props, latest, t, icons.current);
  }, [props.stops, props.couriers, props.pins, props.me, viewTick, styleTick, t]);

  useEffect(() => {
    const instance = map.current;
    const points = latest.current.fit ?? [];
    if (!instance || points.length === 0) return;
    const bounds = new maplibregl.LngLatBounds();
    points.forEach((p) => bounds.extend([p.lng, p.lat]));
    const small = instance.getContainer().clientWidth < 768;
    instance.fitBounds(bounds, {
      padding: small
        ? { top: 90, right: 36, bottom: 120, left: 36 }
        : (latest.current.padding ?? { top: 110, right: 80, bottom: 70, left: 80 }),
      maxZoom: 15,
      duration: reducedMotion() ? 0 : 500,
    });
  }, [props.fitKey, styleUrl]);

  useEffect(() => {
    const instance = map.current;
    const target = props.follow;
    if (!instance || !target) {
      following.current = false;
      return;
    }
    // While already following, the camera moves at the marker's own pace so the two stay together.
    const tracking = following.current;
    following.current = true;
    const pad = latest.current.padding;
    const small = instance.getContainer().clientWidth < 768;
    instance.easeTo({
      center: [target.lng, target.lat],
      zoom: Math.max(instance.getZoom(), 15),
      // Centres in the part of the map the panels leave free.
      offset: pad && !small ? [(pad.left - pad.right) / 2, 0] : [0, 0],
      duration: reducedMotion() ? 0 : tracking ? GLIDE_MS : 450,
      ...(tracking ? { easing: (t: number) => t } : {}),
    });
  }, [props.follow?.lat, props.follow?.lng, styleTick]);

  return (
    <div
      className={props.className ?? 'map-root'}
      role="region"
      aria-label={t('map.label')}
      data-testid="map"
      data-lines={(props.lines ?? []).length}
      data-line-points={(props.lines ?? []).reduce((sum, line) => sum + line.coordinates.length, 0)}
      data-zones={(props.zones ?? []).length}
      data-style={theme}
      data-following={!!props.follow}
      data-ready={styleTick > 0}
    >
      <div ref={host} style={{ position: 'absolute', inset: 0 }} />
      {/* Icons the HTML markers copy. */}
      <span ref={icons} hidden>
        {([...FLEET, 'bike'] as const).map((vehicle) => (
          <VehicleIcon key={vehicle} vehicle={vehicle} />
        ))}
        {Object.entries(MARK_ICONS).map(([name, Icon]) => (
          <Icon key={name} data-mark={name} />
        ))}
      </span>
      {failed && (
        <p className="sheet absolute top-1/2 left-1/2 w-64 -translate-x-1/2 -translate-y-1/2 p-4 text-center text-soft">
          {t('map.unavailable')}
        </p>
      )}
    </div>
  );
}
