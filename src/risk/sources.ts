/* Where the live data of a route stands: is each source on, fresh, complete and looking here? */
import type { AppDb } from '../db/client';
import { riskSyncState } from '../db/schema';
import type { Env } from '../env';
import { baseline } from './baseline';
import { bboxIntersects, type BBox } from './geo';
import { PROVIDERS } from './providers/registry';
import type { SyncReport } from './providers/provider';
import type { LngLat } from './types';

/** Older than this and a live source is reported as out of date. */
export const STALE_AFTER_MS = 30 * 60_000;
/** Older than this and it no longer counts as covering anything. */
const COVERS_FOR_MS = 60 * 60_000;

/**
 * Extent of the metro areas Fogo Cruzado reports on. An operating parameter: a rough box around
 * each region, not an official limit.
 */
export const METRO_AREAS: Record<string, BBox> = {
  RJ: { minLng: -44.05, minLat: -23.1, maxLng: -42.6, maxLat: -22.4 },
  PE: { minLng: -35.2, minLat: -8.6, maxLng: -34.8, maxLat: -7.7 },
  BA: { minLng: -38.7, minLat: -13.1, maxLng: -38.0, maxLat: -12.5 },
  PA: { minLng: -48.65, minLat: -1.55, maxLng: -47.9, maxLat: -1.0 },
};

export const inArea = ([lng, lat]: LngLat, box: BBox): boolean =>
  bboxIntersects({ minLng: lng, minLat: lat, maxLng: lng, maxLat: lat }, box);

export function parseReport(meta: string | null | undefined): SyncReport {
  try {
    return JSON.parse(meta || '{}') as SyncReport;
  } catch {
    return {};
  }
}

export type LiveState = 'ok' | 'off' | 'pending' | 'failing' | 'stale' | 'rate_limited';

export interface LiveSource {
  id: string;
  status: LiveState;
  reason?: string;
  lastSyncAt: number | null;
  truncated: boolean;
}

type SyncRow = typeof riskSyncState.$inferSelect;

function stateOf(env: Env, row: SyncRow | undefined, now: number): LiveState {
  if (env.RISK_SYNC === 'off') return 'off';
  if (!row) return 'pending';
  if ((parseReport(row.meta).rateLimitedUntil ?? 0) > now) return 'rate_limited';
  if (row.error) return 'failing';
  if (!row.lastOkAt || now - row.lastOkAt > STALE_AFTER_MS) return 'stale';
  return 'ok';
}

export interface LiveReading {
  sources: LiveSource[];
  /** Metro areas a live source read recently. */
  covered: BBox[];
}

export async function liveReading(db: AppDb, env: Env, now: number): Promise<LiveReading> {
  const rows = new Map(
    (await db.select().from(riskSyncState).all()).map((row) => [row.provider, row]),
  );
  const covered: BBox[] = [];
  const sources = PROVIDERS.filter((p) => p.fetchEvents).map((provider): LiveSource => {
    const { enabled, reason } = provider.status(env);
    const row = rows.get(provider.id);
    const report = parseReport(row?.meta);
    if (enabled && row && env.RISK_SYNC !== 'off' && now - row.lastAttemptAt <= COVERS_FOR_MS)
      for (const uf of report.states ?? []) {
        const area = METRO_AREAS[uf];
        if (area) covered.push(area);
      }
    return {
      id: provider.id,
      status: enabled ? stateOf(env, row, now) : 'off',
      ...(reason ? { reason } : {}),
      lastSyncAt: row?.lastOkAt ?? null,
      truncated: report.truncated === true,
    };
  });
  return { sources, covered };
}

const DISTRICT_LIMITS_YEAR = /\((?:orthophotos of )?(\d{4})\)/;

/** Periods of the bundled public data, as recorded in the snapshot itself. */
export function baselinePeriod(env: Env) {
  if (env.RISK_BASELINE === 'off') return null;
  const years = baseline.sources.flatMap((s) => DISTRICT_LIMITS_YEAR.exec(s.name)?.[1] ?? []);
  return {
    periodFrom: baseline.periodFrom,
    periodTo: baseline.periodTo,
    limitsYear: years[0] ?? null,
  };
}
