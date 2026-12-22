/* SQLite Durable Object used as the database when no D1 binding is configured (public demo).
 * It applies migrations/*.sql once, seeds the demo on demand and serves the D1 wire protocol. */
import { DurableObject } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { DEMO_EMAIL, isDemo } from '../demo';
import type { Env } from '../env';
import { refreshDemo, demoSeedState, demoSeedIsStale, demoSeedIsCurrent } from '../seed/runtime';
import { users } from './schema';
import { getDb } from './client';
import { MIGRATIONS } from './migrations';
import {
  encodeValue,
  runStatement,
  sqliteDatabase,
  type StorageLike,
  type SqlOutcome,
} from './durable';

interface QueryBody {
  sql: string;
  params?: unknown[];
  raw?: boolean;
  meta?: boolean;
}

interface BatchBody {
  statements: { sql: string; params?: unknown[] }[];
}

interface RefreshBody {
  now?: number;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function wireOutcome(outcome: SqlOutcome, withRaw = false): Record<string, unknown> {
  return {
    results: outcome.results.map((row) =>
      Object.fromEntries(Object.entries(row).map(([key, value]) => [key, encodeValue(value)])),
    ),
    columns: outcome.columns,
    raw: withRaw ? outcome.raw.map((row) => row.map(encodeValue)) : [],
    meta: outcome.meta,
  };
}

export class DemoDatabase extends DurableObject<Env> {
  private readyPromise: Promise<void> | null = null;
  private migrated = false;
  private queue: Promise<unknown> = Promise.resolve();

  private get storage(): StorageLike {
    return (this.ctx as unknown as { storage: StorageLike }).storage;
  }

  private get db() {
    return getDb(sqliteDatabase(this.storage));
  }

  /** Applies each migration file once, inside a transaction together with its marker. */
  private migrate(): void {
    if (this.migrated) return;
    const storage = this.storage;
    storage.sql.exec(
      'CREATE TABLE IF NOT EXISTS `_rotanow_migrations` (`name` text PRIMARY KEY NOT NULL, `applied_at` integer NOT NULL)',
    );
    const applied = new Set(
      storage.sql
        .exec<{ name: string }>('SELECT `name` FROM `_rotanow_migrations`')
        .toArray()
        .map((row) => String(row.name)),
    );
    for (const migration of MIGRATIONS) {
      if (applied.has(migration.name)) continue;
      storage.transactionSync(() => {
        for (const part of migration.sql.split('--> statement-breakpoint')) {
          const statement = part.trim();
          if (statement) storage.sql.exec(statement);
        }
        storage.sql.exec(
          'INSERT INTO `_rotanow_migrations` (`name`, `applied_at`) VALUES (?, ?)',
          migration.name,
          Date.now(),
        );
      });
    }
    this.migrated = true;
  }

  private ready(): Promise<void> {
    if (!this.readyPromise) {
      this.readyPromise = this.bootstrap().catch((error: unknown) => {
        this.readyPromise = null;
        throw error;
      });
    }
    return this.readyPromise;
  }

  private async bootstrap(): Promise<void> {
    this.migrate();
    if (!isDemo(this.env)) return;
    const db = this.db;
    const marker = await demoSeedState(db);
    if (demoSeedIsCurrent(marker)) {
      const owner = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, DEMO_EMAIL))
        .get();
      if (owner) return;
    }
    await refreshDemo(db, this.env, Date.now());
  }

  /** First request of a new America/Sao_Paulo day rebuilds the demo data; serialized by the queue. */
  private async refreshIfNewDay(now = Date.now()): Promise<void> {
    if (!isDemo(this.env)) return;
    const db = this.db;
    const marker = await demoSeedState(db);
    if (demoSeedIsStale(marker, now)) await refreshDemo(db, this.env, now);
  }

  private runExclusive<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work);
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    return this.runExclusive(async () => {
      try {
        if (url.pathname === '/demo/refresh') {
          if (!isDemo(this.env)) return Response.json({ error: 'demo_disabled' }, { status: 404 });
          const body = (await request.json().catch(() => ({}))) as RefreshBody;
          this.migrate();
          await refreshDemo(this.db, this.env, body.now ?? Date.now());
          return Response.json({ ok: true });
        }
        await this.ready();
        await this.refreshIfNewDay();
        if (url.pathname === '/query') {
          const body = (await request.json()) as QueryBody;
          const outcome = runStatement(this.storage, body.sql, body.params ?? [], {
            raw: body.raw,
            meta: body.meta,
          });
          return Response.json(wireOutcome(outcome, body.raw));
        }
        if (url.pathname === '/batch') {
          const body = (await request.json()) as BatchBody;
          const outcomes = this.storage.transactionSync(() =>
            body.statements.map((statement) =>
              runStatement(this.storage, statement.sql, statement.params ?? [], { meta: true }),
            ),
          );
          return Response.json({
            results: outcomes.map((outcome) => wireOutcome(outcome)),
          });
        }
        if (url.pathname === '/exec') {
          const body = (await request.json()) as { query: string };
          const started = performance.now();
          this.storage.sql.exec(body.query);
          const count = body.query.split(';').filter((part) => part.trim()).length;
          return Response.json({ count, duration: performance.now() - started });
        }
        return Response.json({ error: 'not_found' }, { status: 404 });
      } catch (error) {
        return Response.json({ error: errorMessage(error) }, { status: 500 });
      }
    });
  }
}
