/*
 * The demo's made-up events are labelled as demonstration everywhere. Their window follows the
 * clock, so they are still there hours after the daily seed.
 */
import { and, eq, lt } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import { riskEvents } from '../db/schema';
import { isDemo } from '../demo';

export const DEMO_EVENT_TTL_MS = 6 * 3_600_000;

export async function keepDemoEventsLive(
  db: AppDb,
  env: { SEED_DEMO?: string },
  now: number,
): Promise<void> {
  if (!isDemo(env)) return;
  await db
    .update(riskEvents)
    .set({ occurredAt: now, expiresAt: now + DEMO_EVENT_TTL_MS })
    .where(
      and(eq(riskEvents.provider, 'demo'), lt(riskEvents.expiresAt, now + DEMO_EVENT_TTL_MS / 2)),
    );
}
