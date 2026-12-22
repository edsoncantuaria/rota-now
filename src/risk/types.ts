/* Shared shapes of the risk engine. Coordinates are [lng, lat] as in GeoJSON. */

export type LngLat = [number, number];
/** Closed ring; a polygon is its outer ring followed by holes. */
export type Ring = LngLat[];
export type PolygonRings = Ring[];
export type MultiPolygon = PolygonRings[];

export type ZoneKind = 'favela' | 'bairro' | 'cisp' | 'setor' | 'via' | 'manual';
export type Band = 'free' | 'attention' | 'high' | 'critical';

export interface RiskZoneInput {
  externalRef: string;
  kind: ZoneKind;
  name: string;
  uf: string;
  ibgeMunicipio?: string;
  geometry: MultiPolygon;
  structural: number;
  historical: number;
  manualBlock?: boolean;
  properties?: Record<string, unknown>;
}

export interface RiskEventInput {
  externalRef: string;
  category: string;
  severity: number;
  lat: number;
  lng: number;
  radiusM: number;
  occurredAt: number;
  expiresAt: number;
  confirmed: boolean;
  payload?: Record<string, unknown>;
}

export interface ZoneRecord extends RiskZoneInput {
  id: string;
  provider: string;
  businessId: string | null;
}

export interface EventRecord extends RiskEventInput {
  id: string;
  provider: string;
  businessId: string | null;
}

export interface ScoreComponents {
  structural: number;
  historical: number;
  dynamic: number;
}

/** A polygon with its score for one request: a stored zone or the circle around live events. */
export interface ScoredZone {
  id: string;
  name: string;
  source: string;
  kind: ZoneKind | 'event';
  score: number;
  band: Band;
  multiplier: number;
  blocked: boolean;
  demo: boolean;
  components: ScoreComponents;
  geometry: MultiPolygon;
}
