/* Brazilian postal code lookup at ViaCEP, through the configured address (a custom geocoder
 * without one never reaches the public service). */
import { cepDigits, ufOf } from '../domain/address-fields';
import { fetchJson, type GeocodeConfig } from './geocode-providers';

export interface CepAddress {
  cep: string;
  street: string;
  district: string;
  city: string;
  uf: string;
}

export type CepResult =
  { ok: true; address: CepAddress } | { ok: false; error: 'cep_not_found' | 'cep_unavailable' };

const CACHE_MS = 60 * 60_000;
const CACHE_MAX = 500;
const cache = new Map<string, { at: number; address: CepAddress }>();

interface ViaCep {
  erro?: boolean | string;
  logradouro?: string;
  bairro?: string;
  localidade?: string;
  uf?: string;
}

export async function lookupCep(config: GeocodeConfig, value: string): Promise<CepResult> {
  const cep = cepDigits(value);
  if (!config.cepUrl) return { ok: false, error: 'cep_unavailable' };
  const key = `${config.cepUrl}|${cep}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return { ok: true, address: hit.address };
  const url = new URL(`/ws/${cep}/json/`, config.cepUrl);
  const data = (await fetchJson(config, url)) as ViaCep | null;
  if (!data) return { ok: false, error: 'cep_unavailable' };
  if (data.erro) return { ok: false, error: 'cep_not_found' };
  const address = {
    cep,
    street: data.logradouro ?? '',
    district: data.bairro ?? '',
    city: data.localidade ?? '',
    uf: ufOf(data.uf),
  };
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value as string);
  cache.set(key, { at: Date.now(), address });
  return { ok: true, address };
}
