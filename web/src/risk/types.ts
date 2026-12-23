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

export interface RiskRoute {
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
}
