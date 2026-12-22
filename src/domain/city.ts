import type { LatLng } from './geo';

/**
 * Demo city anchored in Rio de Janeiro (Centro / Zona Sul). Everything geographic in the
 * product is lat/lng; this module is the only place that knows the demo street grid.
 * One grid unit is METERS_PER_UNIT meters; (0,0) of the grid is ORIGIN (Centro).
 */
export const ORIGIN: LatLng = { lat: -22.9068, lng: -43.1729 };
export const METERS_PER_UNIT = 8;
export const MAP_SIZE = { width: 1600, height: 1000 } as const;

export const GRID = {
  x: [90, 240, 400, 560, 720, 880, 1040, 1200, 1360, 1510],
  y: [80, 210, 340, 470, 600, 730],
} as const;

export const STREETS_H = [
  'Av. Rio Branco',
  'Av. Presidente Vargas',
  'R. da Carioca',
  'R. do Ouvidor',
  'Av. Beira-Mar',
  'R. Primeiro de Março',
];
export const STREETS_V = [
  'Av. Rio Branco',
  'R. Uruguaiana',
  'Av. Passos',
  'R. da Assembleia',
  'Av. Marechal Floriano',
  'R. Visconde de Inhaúma',
  'Av. Almirante Barroso',
  'R. Senador Dantas',
  'Av. Churchill',
  'R. Santa Luzia',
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

const REGION_POINTS = {
  centro: { name: 'Centro', lat: -22.9056, lng: -43.1770 },
  vila: { name: 'Botafogo', lat: -22.9519, lng: -43.1825 },
  beira: { name: 'Copacabana', lat: -22.9700, lng: -43.1867 },
  largo: { name: 'Lapa', lat: -22.9134, lng: -43.1805 },
  estacao: { name: 'Central do Brasil', lat: -22.9035, lng: -43.1915 },
} as const satisfies Record<string, { name: string; lat: number; lng: number }>;

export const REGIONS = REGION_POINTS;
export type RegionId = keyof typeof REGION_POINTS;
export const REGION_IDS = Object.keys(REGION_POINTS) as [RegionId, ...RegionId[]];

/** Partner stores every new business starts with (Rio de Janeiro street addresses). */
export const STORE_CATALOG: readonly {
  name: string;
  address: string;
  lat: number;
  lng: number;
}[] = [
  {
    name: 'Padaria Vila Nova',
    address: 'R. da Carioca, 45, Centro, Rio de Janeiro',
    lat: -22.9062,
    lng: -43.1784,
  },
  {
    name: 'Farmácia Beira-Rio',
    address: 'Av. Nossa Senhora de Copacabana, 680, Copacabana, Rio de Janeiro',
    lat: -22.9689,
    lng: -43.1865,
  },
  {
    name: 'Mercado do Largo',
    address: 'R. do Lavradio, 120, Lapa, Rio de Janeiro',
    lat: -22.9132,
    lng: -43.1802,
  },
  {
    name: 'Floricultura Jasmim',
    address: 'R. Voluntários da Pátria, 180, Botafogo, Rio de Janeiro',
    lat: -22.9522,
    lng: -43.1831,
  },
  {
    name: 'Ferragens Souza',
    address: 'R. Visconde de Pirajá, 320, Ipanema, Rio de Janeiro',
    lat: -22.9838,
    lng: -43.2096,
  },
];

export function regionPoint(region: RegionId): LatLng {
  const point = REGION_POINTS[region];
  return { lat: point.lat, lng: point.lng };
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
    name: 'Rio de Janeiro',
    origin: ORIGIN,
    metersPerUnit: METERS_PER_UNIT,
    size: MAP_SIZE,
    grid: GRID,
    streetsH: STREETS_H,
    streetsV: STREETS_V,
    regions: REGION_IDS.map((id) => ({ id, ...REGION_POINTS[id] })),
    tiles,
  };
}
