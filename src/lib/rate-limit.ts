import { eq } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import { rateLimits } from '../db/schema';

export interface Limit {
  key: string;
  max: number;
  windowMs: number;
}

export async function isThrottled(
  db: AppDb,
  { key, max, windowMs }: Limit,
  now: number,
): Promise<boolean> {
  const row = await db.select().from(rateLimits).where(eq(rateLimits.key, key)).get();
  return !!row && now - row.windowStart < windowMs && row.count >= max;
}

export async function recordHit(db: AppDb, { key, windowMs }: Limit, now: number): Promise<void> {
  const row = await db.select().from(rateLimits).where(eq(rateLimits.key, key)).get();
  if (!row || now - row.windowStart >= windowMs) {
    await db
      .insert(rateLimits)
      .values({ key, count: 1, windowStart: now })
      .onConflictDoUpdate({ target: rateLimits.key, set: { count: 1, windowStart: now } });
    return;
  }
  await db
    .update(rateLimits)
    .set({ count: row.count + 1 })
    .where(eq(rateLimits.key, key));
}

export async function clearHits(db: AppDb, key: string): Promise<void> {
  await db.delete(rateLimits).where(eq(rateLimits.key, key));
}

/** Counts the call and tells whether it is still within the limit. */
export async function allow(db: AppDb, limit: Limit, now: number): Promise<boolean> {
  if (await isThrottled(db, limit, now)) return false;
  await recordHit(db, limit, now);
  return true;
}
