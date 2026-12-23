/* Favela limits published by the city of Rio (Data.Rio / IPP, ArcGIS REST, GeoJSON). */
import {
  bboxIntersects,
  bboxOfGeometry,
  representativePoint,
  round6,
  simplifyRing,
  type BBox,
} from '../geo';
import { timedFetch } from '../http';
import type { LngLat, MultiPolygon } from '../types';
import { toMultiPolygon } from './geojson';
import { cispAt } from './isp-dados';
import type { RiskDataProvider } from './provider';

export const DATARIO_FAVELAS_URL =
  'https://pgeo3.rio.rj.gov.br/arcgis/rest/services/SABREN/Limites_de_Favelas/FeatureServer/13/query';

/** The cut shipped with the product: Centro, Zona Sul and Zona Norte of Rio. */
export const DEFAULT_BBOX: BBox = {
  minLng: -43.4,
  minLat: -23.01,
  maxLng: -43.14,
  maxLat: -22.82,
};
export const SIMPLIFY_M = 25;
export const PAGE = 1000;
export const DEFAULT_STRUCTURAL_FAVELA = 0.6;

export interface Favela {
  code: string;
  name: string;
  district: string;
  geometry: MultiPolygon;
}

export const structuralFavela = (env: { RISK_STRUCTURAL_FAVELA?: string }): number => {
  const value = Number(env.RISK_STRUCTURAL_FAVELA);
  return env.RISK_STRUCTURAL_FAVELA && value >= 0 && value <= 1 ? value : DEFAULT_STRUCTURAL_FAVELA;
};

export const simplifyGeometry = (geometry: MultiPolygon, toleranceM: number): MultiPolygon =>
  geometry.map((polygon) =>
    polygon.map((ring) =>
      simplifyRing(ring, toleranceM).map(([lng, lat]) => [round6(lng), round6(lat)] as LngLat),
    ),
  );

export function parseFavelas(payload: unknown, bbox: BBox = DEFAULT_BBOX): Favela[] {
  const features = (payload as { features?: unknown[] })?.features;
  if (!Array.isArray(features)) throw new Error('Data.Rio answer is not a FeatureCollection');
  const out: Favela[] = [];
  for (const feature of features) {
    const { geometry, properties } = feature as {
      geometry?: unknown;
      properties?: Record<string, unknown>;
    };
    const parsed = toMultiPolygon(geometry);
    if (!parsed || !properties?.cod_favela || !bboxIntersects(bboxOfGeometry(parsed), bbox))
      continue;
    out.push({
      code: String(properties.cod_favela),
      name: String(properties.nome ?? '').trim(),
      district: String(properties.bairro ?? '').trim(),
      geometry: simplifyGeometry(parsed, SIMPLIFY_M),
    });
  }
  return out;
}

export const favelaQuery = (base: string, offset: number): string =>
  `${base}?where=1%3D1&outFields=nome,bairro,complexo,cod_favela&outSR=4326&f=geojson` +
  `&resultOffset=${offset}&resultRecordCount=${PAGE}`;

export const dataRio: RiskDataProvider = {
  id: 'datario',
  uf: ['RJ'],
  intervalMs: 30 * 86_400_000,
  status: () => ({ enabled: true }),
  async fetchZones(ctx) {
    const base = ctx.env.DATARIO_FAVELAS_URL || DATARIO_FAVELAS_URL;
    const favelas: Favela[] = [];
    for (let offset = 0; offset < 10 * PAGE; offset += PAGE) {
      const response = await timedFetch(ctx, 'Data.Rio', favelaQuery(base, offset));
      if (!response.ok) throw new Error(`Data.Rio answered ${response.status}`);
      const payload = (await response.json()) as { features?: unknown[] };
      favelas.push(...parseFavelas(payload));
      if ((payload.features?.length ?? 0) < PAGE) break;
    }
    const stored = await ctx.zones();
    const structural = structuralFavela(ctx.env);
    return favelas.map((favela) => {
      const district = cispAt(representativePoint(favela.geometry), stored);
      return {
        externalRef: favela.code,
        kind: 'favela' as const,
        name: favela.name,
        uf: 'RJ',
        ibgeMunicipio: '3304557',
        geometry: favela.geometry,
        structural,
        historical: district?.historical ?? 0,
        properties: {
          district: favela.district,
          ...(district ? { cisp: Number(district.externalRef) } : {}),
        },
      };
    });
  },
};
