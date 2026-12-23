import { api } from './api';
import type { LatLng } from './types';

export interface GeoResult extends LatLng {
  label: string;
  number?: string;
  approximate?: boolean;
  precision?: 'house' | 'street' | 'area';
  source?: 'google' | 'arcgis' | 'osm';
  street?: string;
  district?: string;
  city?: string;
  uf?: string;
  cep?: string;
}

export interface CepAddress {
  cep: string;
  street: string;
  district: string;
  city: string;
  uf: string;
}

/** Credit the providers ask for wherever their answers are listed. */
export const searchCredit = (results: readonly GeoResult[]): string =>
  [
    ...new Set(
      results.flatMap((r) =>
        r.source === 'arcgis' ? ['Powered by Esri'] : r.source === 'google' ? ['Google'] : [],
      ),
    ),
  ].join(' · ');

export async function searchAddress(query: string, suggest = false): Promise<GeoResult[]> {
  const q = encodeURIComponent(query.slice(0, 120));
  const res = await api<{ results: GeoResult[] }>(
    `/api/geocode?q=${q}${suggest ? '&suggest=1' : ''}`,
  );
  return res.results;
}

export const lookupCep = (cep: string): Promise<CepAddress> =>
  api<CepAddress>(`/api/geocode/cep?cep=${cep}`);

/** Address of a map point; null when the provider knows nothing there. */
export async function reverseGeocode({ lat, lng }: LatLng): Promise<GeoResult | null> {
  const res = await api<{ results: GeoResult[] }>(`/api/geocode/reverse?lat=${lat}&lng=${lng}`);
  return res.results[0] ?? null;
}
