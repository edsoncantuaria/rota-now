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
import { concentrationScores, SCORE_METHOD, type CispCounts } from './providers/isp-dados';
import snapshot from './seed/rio-baseline.json';
import { runBatched, zoneStatement, type UpsertZone } from './store';
import type { MultiPolygon } from './types';

export const BASELINE_ID = 'baseline';

export interface Baseline {
  collectedAt: string;
  sources: { name: string; url: string; license: string; period?: string }[];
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
  version: `${baseline.collectedAt}:${baseline.districts.length}:${baseline.favelas.length}:${SCORE_METHOD}`,
});

export type BaselineEnv = Pick<Env, 'RISK_BASELINE' | 'RISK_STRUCTURAL_FAVELA'>;

export function baselineZones(env: { RISK_STRUCTURAL_FAVELA?: string }): UpsertZone[] {
  const concentration = concentrationScores(
    new Map(baseline.districts.map((d) => [d.cisp, { counts: d.counts as unknown as CispCounts }])),
    new Map(baseline.districts.map((d) => [d.cisp, d.areaKm2])),
  );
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
      historical: f.cisp === null ? 0 : (concentration.get(f.cisp) ?? 0),
      properties: { district: f.district, ...(f.cisp === null ? {} : { cisp: f.cisp }) },
    })),
  ];
}

/** Databases this isolate already saw holding the current version, keyed by their binding. */
const checked = new WeakSet<object>();

/**
 * What a user request calls. It never rewrites the snapshot while someone waits, unless the
 * database holds none at all: an older version keeps being served while `defer` loads the new one.
 */
export async function baselineForRequest(
  db: AppDb,
  env: BaselineEnv & Pick<Env, 'DB' | 'DEMO_DB'>,
  now: number,
  defer: (work: Promise<unknown>) => void,
): Promise<void> {
  if (env.RISK_BASELINE === 'off') return;
  const binding: object | undefined = env.DB ?? env.DEMO_DB;
  if (binding && checked.has(binding)) return;
  const done = await storedVersion(db);
  if (done?.meta === VERSION) {
    if (binding) checked.add(binding);
  } else if (done) defer(ensureBaseline(db, env, now));
  else await ensureBaseline(db, env, now);
}

const storedVersion = (db: AppDb) =>
  db
    .select({ meta: riskSyncState.meta })
    .from(riskSyncState)
    .where(eq(riskSyncState.provider, BASELINE_ID))
    .get();

/** Loads the snapshot, once per version. For startup, seed and scheduled work. */
export async function ensureBaseline(db: AppDb, env: BaselineEnv, now: number): Promise<void> {
  if (env.RISK_BASELINE === 'off') return;
  if ((await storedVersion(db))?.meta === VERSION) return;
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
