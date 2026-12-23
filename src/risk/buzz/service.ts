/*
 * Recent web mentions of an area, for the dispatcher to read. They are unverified and never
 * touch a score or a route.
 */
import { eq } from 'drizzle-orm';
import type { AppDb } from '../../db/client';
import { riskBuzzCache } from '../../db/schema';
import type { Env } from '../../env';
import { brasiliaDay } from '../providers/fogo-cruzado';
import { dailyBudgetMicro, reserve, RESERVE_MICRO_USD, settle, toMicro } from './budget';
import { SearchError, searchMentions } from './openrouter';
import { parseMentions, type Mention } from './parse';
import { placeOf, type Place } from './place';

export const CACHE_MS = 30 * 60_000;

export type BuzzAnswer =
  | { enabled: false; reason: 'missing_api_key' }
  | {
      enabled: true;
      status: 'ok' | 'budget_exhausted' | 'unavailable';
      place: string;
      checkedAt: number | null;
      items: Mention[];
    };

export interface BuzzQuery {
  lat: number;
  lng: number;
  label: string;
}

async function cached(db: AppDb, key: string, now: number) {
  const row = await db.select().from(riskBuzzCache).where(eq(riskBuzzCache.key, key)).get();
  if (!row || now - row.checkedAt >= CACHE_MS) return null;
  return { checkedAt: row.checkedAt, items: JSON.parse(row.payload) as Mention[] };
}

async function store(db: AppDb, key: string, items: Mention[], now: number): Promise<void> {
  const value = { payload: JSON.stringify(items), checkedAt: now };
  await db
    .insert(riskBuzzCache)
    .values({ key, ...value })
    .onConflictDoUpdate({ target: riskBuzzCache.key, set: value });
}

/** Pays for one search and records what it really cost. */
async function search(db: AppDb, env: Env, place: Place, now: number): Promise<Mention[]> {
  const day = brasiliaDay(now);
  try {
    const completion = await searchMentions(env, place, now);
    const cost = completion.usage?.cost;
    await settle(db, day, typeof cost === 'number' ? toMicro(cost) : RESERVE_MICRO_USD);
    const items = parseMentions(completion, now);
    await store(db, place.key, items, now);
    return items;
  } catch (error) {
    if (error instanceof SearchError && error.unbilled) await settle(db, day, 0);
    throw error;
  }
}

export async function buzzFor(
  db: AppDb,
  env: Env,
  query: BuzzQuery,
  now: number,
): Promise<BuzzAnswer> {
  if (!env.OPENROUTER_API_KEY) return { enabled: false, reason: 'missing_api_key' };
  const place = placeOf(query.lat, query.lng, query.label);
  const answer = { enabled: true as const, place: place.name };
  const hit = await cached(db, place.key, now);
  if (hit) return { ...answer, status: 'ok', ...hit };
  const nothing = { ...answer, checkedAt: null, items: [] };
  if (!(await reserve(db, brasiliaDay(now), dailyBudgetMicro(env))))
    return { ...nothing, status: 'budget_exhausted' };
  try {
    const items = await search(db, env, place, now);
    return { ...answer, status: 'ok', checkedAt: now, items };
  } catch (error) {
    console.error('mentions search failed', error);
    return { ...nothing, status: 'unavailable' };
  }
}
