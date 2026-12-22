/* Demo seed lifecycle: one claim at a time, marker in demo_state, lazy reset on a new local day. */
import { and, eq } from 'drizzle-orm';
import type { BaselineEnv } from '../risk/baseline';
import type { AppDb } from '../db/client';
import { demoState } from '../db/schema';
import { isDemo } from '../demo';
import { startOfLocalDay } from '../lib/time';
import { randomToken } from '../lib/crypto';
import { seedDemo } from './demo';

const SEED_KEY = 'seed';
/** Bump when the demo data changes shape: deployed demos reset on their next request. */
export const SEED_VERSION = 4;
const DONE = `done:${SEED_VERSION}:`;
const CLAIM_LEASE_MS = 120_000;
const WAIT_LIMIT_MS = 30_000;
const WAIT_STEP_MS = 25;

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

export async function demoSeedState(db: AppDb): Promise<string | null> {
  const row = await db.select().from(demoState).where(eq(demoState.key, SEED_KEY)).get();
  return row?.value ?? null;
}

export async function markDemoSeeded(db: AppDb, now: number): Promise<void> {
  const value = `${DONE}${now}`;
  await db
    .insert(demoState)
    .values({ key: SEED_KEY, value })
    .onConflictDoUpdate({ target: demoState.key, set: { value } });
}

/** Rewrites the demo business and its risk events with the current clock. */
export async function refreshDemo(
  db: AppDb,
  env: BaselineEnv,
  now = Date.now(),
): Promise<{ email: string; password: string }> {
  const seeded = await seedDemo(db, now, { env, reset: true });
  await markDemoSeeded(db, now);
  return seeded;
}

function claimIsStale(value: string, now: number): boolean {
  if (!value.startsWith('running:')) return false;
  const stamp = Number(value.split(':').pop());
  return Number.isFinite(stamp) && now - stamp > CLAIM_LEASE_MS;
}

/**
 * Seeds an empty demo database exactly once. Concurrent callers race through demo_state:
 * one wins the claim, the others wait for the done marker (or a stale claim).
 */
export async function ensureDemoSeeded(
  db: AppDb,
  env: BaselineEnv & { SEED_DEMO?: string },
  now = Date.now(),
): Promise<void> {
  if (!isDemo(env)) return;
  const deadline = Date.now() + WAIT_LIMIT_MS;
  const mine = `running:${randomToken(6)}:${now}`;
  let claimed = false;
  while (!claimed) {
    const current = await demoSeedState(db);
    if (current?.startsWith(DONE)) return;
    if (!current || current.startsWith('done:')) {
      // A marker of an older seed version is replaced like a missing one.
      if (current) await db.delete(demoState).where(eq(demoState.value, current));
      await db.insert(demoState).values({ key: SEED_KEY, value: mine }).onConflictDoNothing();
      if ((await demoSeedState(db)) === mine) {
        claimed = true;
        break;
      }
    } else if (claimIsStale(current, Date.now())) {
      const taken = await db
        .update(demoState)
        .set({ value: mine })
        .where(and(eq(demoState.key, SEED_KEY), eq(demoState.value, current)))
        .returning({ key: demoState.key })
        .get();
      if (taken) {
        claimed = true;
        break;
      }
    }
    if (Date.now() >= deadline) throw new Error('demo seed wait timed out');
    await sleep(WAIT_STEP_MS);
  }
  try {
    await seedDemo(db, now, { env, reset: true });
    await markDemoSeeded(db, now);
  } catch (error) {
    await db
      .delete(demoState)
      .where(and(eq(demoState.key, SEED_KEY), eq(demoState.value, mine)))
      .catch(() => undefined);
    throw error;
  }
}

/** True when the marker is of the running seed version. */
export const demoSeedIsCurrent = (marker: string | null): boolean => !!marker?.startsWith(DONE);

/** True when the marker is missing, of an older seed, or from an earlier America/Sao_Paulo day. */
export function demoSeedIsStale(marker: string | null, now: number): boolean {
  if (!marker?.startsWith(DONE)) return true;
  const stamp = Number(marker.slice(DONE.length));
  if (!Number.isFinite(stamp)) return true;
  return startOfLocalDay(stamp) < startOfLocalDay(now);
}
