import type { LatLng } from './geo';

/**
 * "Rota Horizonte": the fictional demo city. Everything geographic in the product is lat/lng;
 * this module is the only place that knows the street grid the demo map is drawn on.
 * One grid unit is METERS_PER_UNIT meters; (0,0) of the grid is ORIGIN (top-left of the map).
 */
export const ORIGIN: LatLng = { lat: -22.9, lng: -43.22 };
export const METERS_PER_UNIT = 2.7;
export const MAP_SIZE = { width: 1600, height: 1000 } as const;

export const GRID = {
  x: [90, 240, 400, 560, 720, 880, 1040, 1200, 1360, 1510],
  y: [80, 210, 340, 470, 600, 730],
} as const;

export const STREETS_H = [
  'R. das Acácias',
  'R. do Mercado',
  'R. dos Ipês',
  'R. Vila Nova',
  'R. da Estação',
  'R. Beira-Rio',
];
export const STREETS_V = [
  'R. Jasmim',
  'R. Souza',
  'R. do Largo',
  'R. Aurora',
  'R. do Pomar',
  'R. Clara',
  'R. Tamoio',
  'R. Horizonte',
  'R. do Cais',
  'R. Prof. Sousa Lima',
];

type GridAt = readonly [number, number];

const M_PER_DEG_LAT = 111_320;
const mPerDegLng = (lat: number): number => M_PER_DEG_LAT * Math.cos((lat * Math.PI) / 180);

export function unitsToLatLng(x: number, y: number): LatLng {
  return {
    lat: ORIGIN.lat - (y * METERS_PER_UNIT) / M_PER_DEG_LAT,
    lng: ORIGIN.lng + (x * METERS_PER_UNIT) / mPerDegLng(ORIGIN.lat),
  };
}

export function gridPoint([ix, iy]: GridAt): LatLng {
  return unitsToLatLng(GRID.x[ix] ?? 0, GRID.y[iy] ?? 0);
}

export const REGIONS = {
  centro: { name: 'Centro', at: [4, 2] },
  vila: { name: 'Vila Nova', at: [1, 3] },
  beira: { name: 'Beira-Rio', at: [5, 5] },
  largo: { name: 'Largo', at: [8, 1] },
  estacao: { name: 'Estação', at: [9, 3] },
} as const satisfies Record<string, { name: string; at: GridAt }>;

export type RegionId = keyof typeof REGIONS;
export const REGION_IDS = Object.keys(REGIONS) as [RegionId, ...RegionId[]];

/** Partner stores every new business starts with (demo city). */
export const STORE_CATALOG: readonly { name: string; at: GridAt }[] = [
  { name: 'Padaria Vila Nova', at: [1, 1] },
  { name: 'Farmácia Beira-Rio', at: [4, 4] },
  { name: 'Mercado do Largo', at: [7, 1] },
  { name: 'Floricultura Jasmim', at: [2, 4] },
  { name: 'Ferragens Souza', at: [6, 2] },
];

export function regionPoint(region: RegionId): LatLng {
  return gridPoint(REGIONS[region].at);
}

/** Raster tiles drawn under the pins when the deployment configures them (usage policy applies). */
export interface MapTiles {
  url: string;
  attribution: string;
}

export function mapTiles(env: {
  MAP_TILE_URL?: string;
  MAP_TILE_ATTRIBUTION?: string;
}): MapTiles | null {
  const url = env.MAP_TILE_URL;
  if (!url) return null;
  return { url, attribution: env.MAP_TILE_ATTRIBUTION || '© OpenStreetMap contributors' };
}

/** Public description of the city: the map and the apps draw from this, never from constants of their own. */
export function cityDescription(tiles: MapTiles | null = null) {
  return {
    name: 'Rota Horizonte',
    origin: ORIGIN,
    metersPerUnit: METERS_PER_UNIT,
    size: MAP_SIZE,
    grid: GRID,
    streetsH: STREETS_H,
    streetsV: STREETS_V,
    regions: REGION_IDS.map((id) => ({ id, name: REGIONS[id].name, ...regionPoint(id) })),
    tiles,
  };
}
