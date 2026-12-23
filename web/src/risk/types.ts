import type { LatLng, LineString } from '../lib/types';

export type Band = 'free' | 'attention' | 'high' | 'critical';
export type ManualLevel = 'attention' | 'high' | 'block';
export type Polygons = { type: 'MultiPolygon'; coordinates: [number, number][][][] };

export interface RiskZone {
  id: string;
  name: string;
  source: string;
  kind: string;
  score: number;
  band: Band;
  multiplier: number;
  blocked: boolean;
  demo: boolean;
  geometry: Polygons;
  crossed_by?: ('safe' | 'fast')[];
}

export interface RouteOption {
  geometry: LineString;
  distance_m: number;
  duration_s: number;
  duration_traffic_s: number;
  eta: number;
  risk_score_max: number;
  risk_exposure_m: number;
}

export type Coverage = 'full' | 'partial' | 'none';
/** Only `safe` may be called a safe route on screen. */
export type RouteLabel = 'safe' | 'lowest_estimated' | 'no_data';

export interface LiveSource {
  id: string;
  status: 'ok' | 'off' | 'pending' | 'failing' | 'stale' | 'rate_limited';
  reason?: string;
  lastSyncAt: number | null;
  truncated: boolean;
}

export interface RouteSources {
  lastSyncAt: number | null;
  live: LiveSource[];
  liveAreas: string[];
  /** Some stop has public statistics only: no live source reads the place where it is. */
  historyOnlyStops: boolean;
  watchesRoute: boolean;
  baseline: { periodFrom: string; periodTo: string; limitsYear: string | null } | null;
}

export interface SpeedCameras {
  items: {
    id: string;
    lat: number;
    lng: number;
    maxspeed: number | null;
    on: ('safe' | 'fast')[];
  }[];
  collectedAt: string | null;
}

export interface RiskRoute {
  coverage: Coverage;
  label: RouteLabel;
  sources: RouteSources;
  speed_cameras: SpeedCameras;
  audit_key: string;
  engine: string;
  degraded: boolean;
  traffic: { source: 'hourly_model' | 'provider'; factor: number };
  safe: RouteOption;
  fast: RouteOption;
  delta: { distance_m: number; duration_s: number };
  zones: RiskZone[];
  destino_em_zona_critica: boolean;
  requires_approval: boolean;
  safe_pickup_suggestion: LatLng | null;
  warnings: string[];
}

export interface ManualZone {
  id: string;
  name: string;
  level: ManualLevel;
  geometry: Polygons;
  createdAt: number;
}

export interface RiskEvent {
  id: string;
  source: string;
  demo: boolean;
  category: string;
  lat: number;
  lng: number;
  radiusM: number;
  expiresAt: number;
  confirmed: boolean;
  own: boolean;
}

export interface Provider {
  /** Why a source is off, when the server knows. */
  reason?: string;
  id: string;
  uf: string[] | 'BR';
  enabled: boolean;
  lastSyncAt: number | null;
  error: string;
  truncated?: boolean;
}

/** A polygon ready for the map layer. */
export interface MapZone {
  id: string;
  color: string;
  /** Drawn faintly: there is data here and nothing raises an alert. */
  quiet?: boolean;
  geometry: { type: 'MultiPolygon'; coordinates: [number, number][][][] };
  title: string;
  detail: string;
}
