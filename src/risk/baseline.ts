/*
 * The public data shipped with the product: a reduced, simplified cut of Data.Rio favela limits
 * of the capital and ISP-RJ statistics of every police district of the state, built by
 * scripts/risk/build-seed.ts (sources, licenses and collection date are inside the file). Loaded
 * once per database and again when the shipped cut changes; the scheduled sync refreshes it.
 */
import { eq } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import { riskSyncState } from '../db/schema';
import type { Env } from '../env';
import { structuralFavela } from './providers/data-rio';
import snapshot from './seed/rio-baseline.json';
import { runBatched, zoneStatement, type UpsertZone } from './store';
import type { MultiPolygon } from './types';

export const BASELINE_ID = 'baseline';

export interface Baseline {
  collectedAt: string;
  sources: { name: string; url: string; license: string; period?: string }[];
  p95Index: number;
  periodFrom: string;
  periodTo: string;
  districts: {
    cisp: number;
    /** IBGE code of the district's municipality, the first one when it serves several. */
    municipality: string;
    municipalityName: string;
    /** IBGE codes of every municipality the district serves. */
    covers: string[];
    areaKm2: number;
    score: number;
    counts: Record<string, number>;
    geometry: number[][][][];
  }[];
  favelas: {
    code: string;
    name: string;
    district: string;
    cisp: number | null;
    geometry: number[][][][];
  }[];
}

export const baseline = snapshot as unknown as Baseline;

/** The favela limits are published by the city of Rio only. */
const CITY_CODE = '3304557';

/** Changes whenever the shipped cut does, so a database that holds an older one loads the new. */
const VERSION = JSON.stringify({
  version: `${baseline.collectedAt}:${baseline.districts.length}:${baseline.favelas.length}`,
});

export type BaselineEnv = Pick<Env, 'RISK_BASELINE' | 'RISK_STRUCTURAL_FAVELA'>;

export function baselineZones(env: { RISK_STRUCTURAL_FAVELA?: string }): UpsertZone[] {
  const districtScore = new Map(baseline.districts.map((d) => [d.cisp, d.score]));
  const structural = structuralFavela(env);
  const shared = { businessId: null, uf: 'RJ' };
  return [
    ...baseline.districts.map((d) => ({
      ...shared,
      ibgeMunicipio: d.municipality,
      externalRef: String(d.cisp),
      provider: 'isp',
      kind: 'cisp' as const,
      name: `CISP ${d.cisp} · ${d.municipalityName}`,
      geometry: d.geometry as MultiPolygon,
      structural: 0,
      historical: d.score,
      properties: {
        areaKm2: d.areaKm2,
        counts: d.counts,
        p95Index: baseline.p95Index,
        periodFrom: baseline.periodFrom,
        periodTo: baseline.periodTo,
      },
    })),
    ...baseline.favelas.map((f) => ({
      ...shared,
      ibgeMunicipio: CITY_CODE,
      externalRef: f.code,
      provider: 'datario',
      kind: 'favela' as const,
      name: f.name,
      geometry: f.geometry as MultiPolygon,
      structural,
      historical: f.cisp === null ? 0 : (districtScore.get(f.cisp) ?? 0),
      properties: { district: f.district, ...(f.cisp === null ? {} : { cisp: f.cisp }) },
    })),
  ];
}

/** Loads the snapshot, once per version. Safe to call on every risk request. */
export async function ensureBaseline(db: AppDb, env: BaselineEnv, now: number): Promise<void> {
  if (env.RISK_BASELINE === 'off') return;
  const done = await db
    .select({ meta: riskSyncState.meta })
    .from(riskSyncState)
    .where(eq(riskSyncState.provider, BASELINE_ID))
    .get();
  if (done?.meta === VERSION) return;
  const zones = baselineZones(env);
  await runBatched(
    db,
    zones.map((zone) => zoneStatement(db, zone, now)),
  );
  const row = { lastAttemptAt: now, lastOkAt: now, items: zones.length, meta: VERSION };
  await db
    .insert(riskSyncState)
    .values({ provider: BASELINE_ID, ...row })
    .onConflictDoUpdate({ target: riskSyncState.provider, set: row });
}
