/* Scheduled ingestion: idempotent by (provider, externalRef); one source failing stops nothing. */
import { isNull } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import { riskSyncState, riskZones } from '../db/schema';
import type { Env } from '../env';
import { ensureBaseline } from './baseline';
import { PROVIDERS } from './providers/registry';
import type { RiskDataProvider } from './providers/provider';
import { eventStatement, runBatched, toZone, zoneStatement } from './store';

export interface SyncResult {
  provider: string;
  items: number;
  error: string;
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
    // The bundled snapshot counts as fresh data for the slow public sources.
    const since = previous?.lastAttemptAt ?? state.get('baseline')?.lastAttemptAt ?? 0;
    const slow = provider.intervalMs > 3_600_000;
    if (!options.force && (slow || previous) && now - since < provider.intervalMs) continue;
    let items = 0;
    let error = '';
    try {
      const ctx = {
        env,
        fetch: options.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args)),
        now,
        zones: async () =>
          (await db.select().from(riskZones).where(isNull(riskZones.businessId)).all()).map(toZone),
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
    } catch (failure) {
      error = failure instanceof Error ? failure.message.slice(0, 200) : 'sync failed';
      console.error(`risk sync ${provider.id} failed: ${error}`);
    }
    const row = {
      lastAttemptAt: now,
      items,
      error,
      ...(error ? {} : { lastOkAt: now }),
    };
    await db
      .insert(riskSyncState)
      .values({ provider: provider.id, ...row })
      .onConflictDoUpdate({ target: riskSyncState.provider, set: row });
    results.push({ provider: provider.id, items, error });
  }
  return results;
}
