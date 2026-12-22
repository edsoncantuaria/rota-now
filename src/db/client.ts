import { drizzle } from 'drizzle-orm/d1';
import type { Env } from '../env';
import { durableDatabase } from './durable';
import * as schema from './schema';

const isD1 = (value: Env | D1Database | undefined): value is D1Database =>
  typeof (value as D1Database | undefined)?.prepare === 'function';

/** The configured database: D1 when bound, otherwise the SQLite Durable Object adapter. */
export function database(env: Env): D1Database {
  if (env.DB) return env.DB;
  if (env.DEMO_DB) return durableDatabase(env.DEMO_DB);
  throw new Error('database_binding_missing');
}

export function getDb(source: Env | D1Database | undefined) {
  if (!source) throw new Error('database_binding_missing');
  return drizzle(isD1(source) ? source : database(source), { schema });
}

export type AppDb = ReturnType<typeof getDb>;
