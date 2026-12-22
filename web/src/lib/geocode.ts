import { api } from './api';
import type { LatLng } from './types';

export interface GeoResult extends LatLng {
  label: string;
  number?: string;
  approximate?: boolean;
}

export async function searchAddress(query: string, suggest = false): Promise<GeoResult[]> {
  const q = encodeURIComponent(query.slice(0, 120));
  const res = await api<{ results: GeoResult[] }>(
    `/api/geocode?q=${q}${suggest ? '&suggest=1' : ''}`,
  );
  return res.results;
}

/** Street address of a map point; empty when the provider knows nothing there. */
export async function reverseGeocode({ lat, lng }: LatLng): Promise<string> {
  const res = await api<{ results: GeoResult[] }>(`/api/geocode/reverse?lat=${lat}&lng=${lng}`);
  return res.results[0]?.label.slice(0, 160) ?? '';
}
