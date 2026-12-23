/* A hard daily ceiling: the estimate is reserved before the call and corrected after it. */
import { eq, lte, sql } from 'drizzle-orm';
import type { AppDb } from '../../db/client';
import { riskBuzzSpend } from '../../db/schema';
import type { Env } from '../../env';

export const DEFAULT_DAILY_BUDGET_USD = 0.8;
/** More than a search with five results costs, so the ceiling is not overshot. */
export const RESERVE_MICRO_USD = 30_000;

export const toMicro = (usd: number): number => Math.round(usd * 1_000_000);

export function dailyBudgetMicro(env: Env): number {
  const value = Number(env.OPENROUTER_DAILY_BUDGET_USD || DEFAULT_DAILY_BUDGET_USD);
  return toMicro(value >= 0 ? value : DEFAULT_DAILY_BUDGET_USD);
}

/** Atomic: concurrent requests cannot pass the ceiling together. */
export async function reserve(db: AppDb, day: string, ceiling: number): Promise<boolean> {
  if (ceiling < RESERVE_MICRO_USD) return false;
  const row = await db
    .insert(riskBuzzSpend)
    .values({ day, microUsd: RESERVE_MICRO_USD })
    .onConflictDoUpdate({
      target: riskBuzzSpend.day,
      set: { microUsd: sql`${riskBuzzSpend.microUsd} + ${RESERVE_MICRO_USD}` },
      setWhere: lte(riskBuzzSpend.microUsd, ceiling - RESERVE_MICRO_USD),
    })
    .returning({ day: riskBuzzSpend.day })
    .get();
  return !!row;
}

/** Replaces the reserved estimate by what the call really cost. */
export async function settle(db: AppDb, day: string, costMicro: number): Promise<void> {
  await db
    .update(riskBuzzSpend)
    .set({ microUsd: sql`${riskBuzzSpend.microUsd} + ${costMicro - RESERVE_MICRO_USD}` })
    .where(eq(riskBuzzSpend.day, day));
}
