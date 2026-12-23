/*
 * Deployments without a cron trigger (the public demo) refresh the live sources when someone
 * looks at risk data. One claim in the database keeps concurrent requests from repeating it.
 */
import { lte } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import { rateLimits, riskSyncState } from '../db/schema';
import type { Env } from '../env';
import { PROVIDERS } from './providers/registry';
import { syncProviders } from './sync';

/** A source read (or tried) this recently is left alone; a running cron keeps it so. */
export const REFRESH_AFTER_MS = 15 * 60_000;
const LOCK_MS = 5 * 60_000;
const LOCK_KEY = 'risk-sync';

async function claim(db: AppDb, now: number): Promise<boolean> {
  const row = await db
    .insert(rateLimits)
    .values({ key: LOCK_KEY, count: 1, windowStart: now })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: { windowStart: now },
      setWhere: lte(rateLimits.windowStart, now - LOCK_MS),
    })
    .returning({ key: rateLimits.key })
    .get();
  return !!row;
}

export async function syncIfStale(db: AppDb, env: Env, now: number): Promise<void> {
  if (env.RISK_SYNC === 'off') return;
  const live = PROVIDERS.filter((p) => p.fetchEvents && p.status(env).enabled);
  if (live.length === 0) return;
  const rows = await db.select().from(riskSyncState).all();
  const stale = live.filter((provider) => {
    const last = rows.find((row) => row.provider === provider.id)?.lastAttemptAt;
    return last === undefined || now - last >= REFRESH_AFTER_MS;
  });
  if (stale.length === 0 || !(await claim(db, now))) return;
  await syncProviders(db, env, now, { providers: stale, force: true });
}
