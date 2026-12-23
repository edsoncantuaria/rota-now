/*
 * Answers kept in the database, by normalized address, so a repeated search costs no external
 * call. Only public map data goes in: nothing says who searched.
 */
import { eq, lt } from 'drizzle-orm';
import type { AppDb } from '../db/client';
import { geocodeCache } from '../db/schema';
import { DAY } from '../lib/time';
import type { GeoResult } from './geocode-providers';

/** Also the longest Google lets coordinates be kept. */
export const GEOCODE_TTL_MS = 30 * DAY;

export interface GeocodeStore {
  read(key: string): Promise<GeoResult[] | null>;
  write(key: string, rows: GeoResult[]): Promise<void>;
}

/** A cache that fails must not fail the search. */
const quietly = <T>(work: Promise<T>): Promise<T | null> =>
  work.catch((error: unknown) => {
    console.error('geocode cache failed', error);
    return null;
  });

export function databaseStore(db: () => AppDb): GeocodeStore {
  return {
    async read(key) {
      const row = await quietly(
        (async () => db().select().from(geocodeCache).where(eq(geocodeCache.key, key)).get())(),
      );
      if (!row || Date.now() - row.createdAt >= GEOCODE_TTL_MS) return null;
      return JSON.parse(row.results) as GeoResult[];
    },
    async write(key, rows) {
      const value = { results: JSON.stringify(rows), createdAt: Date.now() };
      await quietly(
        (async () =>
          db()
            .insert(geocodeCache)
            .values({ key, ...value })
            .onConflictDoUpdate({ target: geocodeCache.key, set: value }))(),
      );
    },
  };
}

export const purgeGeocodeCache = (db: AppDb, now: number) =>
  db.delete(geocodeCache).where(lt(geocodeCache.createdAt, now - GEOCODE_TTL_MS));
