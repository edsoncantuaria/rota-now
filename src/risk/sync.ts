/* Scheduled ingestion: idempotent by (provider, externalRef); one source failing stops nothing. */
import { isNull } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import { riskSyncState, riskZones } from '../db/schema';
import type { Env } from '../env';
import { ensureBaseline } from './baseline';
import { RateLimitError } from './http';
import { PROVIDERS } from './providers/registry';
import type { RiskDataProvider, SyncReport } from './providers/provider';
import { parseReport } from './sources';
import { eventStatement, runBatched, toZone, zoneStatement } from './store';

export interface SyncResult {
  provider: string;
  items: number;
  error: string;
  truncated?: true;
}

export async function syncProviders(
  db: AppDb,
  env: Env,
  now: number,
  options: { fetch?: typeof fetch; providers?: RiskDataProvider[]; force?: boolean } = {},
): Promise<SyncResult[]> {
  await ensureBaseline(db, env, now);
  if (env.RISK_SYNC === 'off') return [];
  const state = new Map(
    (await db.select().from(riskSyncState).all()).map((row) => [row.provider, row]),
  );
  const results: SyncResult[] = [];
  for (const provider of options.providers ?? PROVIDERS) {
    if (!provider.fetchZones && !provider.fetchEvents) continue;
    if (!provider.status(env).enabled) continue;
    const previous = state.get(provider.id);
    // A source that asked us to wait is left alone, forced or not.
    if ((parseReport(previous?.meta).rateLimitedUntil ?? 0) > now) continue;
    // The bundled snapshot counts as fresh data for the slow public sources.
    const since = previous?.lastAttemptAt ?? state.get('baseline')?.lastAttemptAt ?? 0;
    const slow = provider.intervalMs > 3_600_000;
    if (!options.force && (slow || previous) && now - since < provider.intervalMs) continue;
    let items = 0;
    let error = '';
    let report: SyncReport = {};
    try {
      const ctx = {
        env,
        fetch: options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args)),
        now,
        zones: async () =>
          (await db.select().from(riskZones).where(isNull(riskZones.businessId)).all()).map(toZone),
        report: (value: SyncReport) => {
          report = value;
        },
      };
      const zones = (await provider.fetchZones?.(ctx)) ?? [];
      const events = (await provider.fetchEvents?.(ctx)) ?? [];
      await runBatched(db, [
        ...zones.map((zone) =>
          zoneStatement(
            db,
            { ...zone, provider: zone.provider ?? provider.id, businessId: null },
            now,
          ),
        ),
        ...events.map((event) => eventStatement(db, provider.id, null, event, now)),
      ]);
      items = zones.length + events.length;
      error = report.error?.slice(0, 200) ?? '';
      if (report.truncated) console.warn(`risk sync ${provider.id}: page cap reached`);
    } catch (failure) {
      error = failure instanceof Error ? failure.message.slice(0, 200) : 'sync failed';
      if (failure instanceof RateLimitError) report = { rateLimitedUntil: failure.retryAt };
    }
    if (error) console.error(`risk sync ${provider.id} failed: ${error}`);
    const row = {
      lastAttemptAt: now,
      items,
      error,
      meta: JSON.stringify(report),
      ...(error ? {} : { lastOkAt: now }),
    };
    await db
      .insert(riskSyncState)
      .values({ provider: provider.id, ...row })
      .onConflictDoUpdate({ target: riskSyncState.provider, set: row });
    results.push({
      provider: provider.id,
      items,
      error,
      ...(report.truncated ? { truncated: true as const } : {}),
    });
  }
  return results;
}
