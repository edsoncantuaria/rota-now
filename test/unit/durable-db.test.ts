import { describe, expect, it } from 'vitest';
import { MIGRATIONS } from '../../src/db/migrations';
import { durableDatabase } from '../../src/db/durable';
import { DemoDatabase } from '../../src/db/demo-database';
import type { Env } from '../../src/env';
import { isDemo } from '../../src/demo';
import { demoSeedIsStale, SEED_VERSION } from '../../src/seed/runtime';
import { createSqliteStorage } from '../helpers/sqlite-storage';

function mount(overrides: Partial<Env> = {}) {
  const storage = createSqliteStorage();
  const env: Env = { APP_URL: 'http://rotanow.test', ...overrides } as Env;
  const instance = new DemoDatabase({ storage } as unknown as DurableObjectState, env);
  const namespace = {
    idFromName: (name: string) => name,
    get: () => ({
      fetch: (input: string | URL | Request, init?: RequestInit) => {
        const url =
          typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        return instance.fetch(new Request(url, init));
      },
    }),
  } as unknown as DurableObjectNamespace;
  return { storage, env, instance, namespace, db: durableDatabase(namespace) };
}

describe('D1 adapter over the SQLite Durable Object', () => {
  it('applies every migration file once and records it in the control table', async () => {
    const { db, storage } = mount();
    const first = await db
      .prepare("select count(*) as n from sqlite_master where type = 'table' and name = 'orders'")
      .first<{ n: number }>();
    expect(first?.n).toBe(1);
    const applied = storage.sql
      .exec<{ name: string }>('select name from _rotanow_migrations order by name')
      .toArray()
      .map((row) => row.name);
    expect(applied).toEqual(MIGRATIONS.map((migration) => migration.name));
    // A second instance over the same storage does not re-run any migration.
    const again = new DemoDatabase(
      { storage } as unknown as DurableObjectState,
      { APP_URL: 'http://rotanow.test' } as Env,
    );
    await again.fetch(
      new Request('https://demo-db.internal/query', {
        method: 'POST',
        body: JSON.stringify({ sql: 'select count(*) as n from _rotanow_migrations' }),
      }),
    );
    expect(storage.sql.exec('select count(*) as n from _rotanow_migrations').one().n).toBe(
      MIGRATIONS.length,
    );
  });

  it('implements prepare/bind/all/first/run/raw with D1 result shapes', async () => {
    const { db } = mount();
    const inserted = await db
      .prepare('insert into rate_limits (key, count, window_start) values (?, ?, ?)')
      .bind('login:1', 2, 1000)
      .run<{ key: string }>();
    expect(inserted.success).toBe(true);
    expect(inserted.results).toEqual([]);
    expect(inserted.meta.changes).toBe(1);
    expect(inserted.meta.last_row_id).toBeGreaterThan(0);
    expect(typeof inserted.meta.duration).toBe('number');

    const all = await db
      .prepare('select key, count from rate_limits where key = ?')
      .bind('login:1')
      .all<{ key: string; count: number }>();
    expect(all.success).toBe(true);
    expect(all.results).toEqual([{ key: 'login:1', count: 2 }]);

    const first = await db
      .prepare('select key, count from rate_limits where key = ?')
      .bind('login:1')
      .first<{ key: string; count: number }>();
    expect(first).toEqual({ key: 'login:1', count: 2 });
    expect(
      await db.prepare('select key from rate_limits where key = ?').bind('missing').first(),
    ).toBeNull();
    expect(
      await db
        .prepare('select count from rate_limits where key = ?')
        .bind('login:1')
        .first('count'),
    ).toBe(2);

    const raw = await db
      .prepare('select key, count from rate_limits where key = ?')
      .bind('login:1')
      .raw<[string, number]>();
    expect(raw).toEqual([['login:1', 2]]);
    const named = await db
      .prepare('select key, count from rate_limits where key = ?')
      .bind('login:1')
      .raw<[string, number]>({ columnNames: true });
    expect(named[0]).toEqual(['key', 'count']);
    expect(named.slice(1)).toEqual([['login:1', 2]]);
  });

  it('runs batch atomically through transactionSync and rolls back on error', async () => {
    const { db } = mount();
    const results = await db.batch([
      db
        .prepare('insert into rate_limits (key, count, window_start) values (?, ?, ?)')
        .bind('a', 1, 1),
      db
        .prepare('insert into rate_limits (key, count, window_start) values (?, ?, ?)')
        .bind('b', 2, 2),
    ]);
    expect(results).toHaveLength(2);
    expect(results.every((result) => result.success)).toBe(true);
    expect(results[1]?.meta.changes).toBe(1);

    await expect(
      db.batch([
        db
          .prepare('insert into rate_limits (key, count, window_start) values (?, ?, ?)')
          .bind('c', 3, 3),
        db
          .prepare('insert into rate_limits (key, count, window_start) values (?, ?, ?)')
          .bind('a', 4, 4),
      ]),
    ).rejects.toThrow();
    const count = await db
      .prepare('select count(*) as n from rate_limits where key = ?')
      .bind('c')
      .first<{ n: number }>();
    expect(count?.n).toBe(0);
  });

  it('runs exec with multiple statements and reports the count', async () => {
    const { db } = mount();
    const result = await db.exec(
      "insert into rate_limits (key, count, window_start) values ('x', 1, 1); insert into rate_limits (key, count, window_start) values ('y', 1, 1);",
    );
    expect(result.count).toBe(2);
    const rows = await db
      .prepare('select key from rate_limits order by key')
      .all<{ key: string }>();
    expect(rows.results.map((row) => row.key)).toEqual(['x', 'y']);
  });

  it('seeds the demo once on first use and resets it on the refresh endpoint', async () => {
    const { instance, env, db } = mount({ SEED_DEMO: '1' });
    expect(isDemo(env)).toBe(true);
    const results = await Promise.all([
      db.prepare('select count(*) as n from businesses').first<{ n: number }>(),
      db.prepare('select count(*) as n from orders').first<{ n: number }>(),
      db.prepare('select count(*) as n from users').first<{ n: number }>(),
    ]);
    expect(results[0]?.n).toBe(1);
    expect(results[1]?.n).toBeGreaterThanOrEqual(15);
    expect(results[2]?.n).toBe(1);
    const riskZones = await db
      .prepare('select count(*) as n from risk_zones')
      .first<{ n: number }>();
    const riskEvents = await db
      .prepare('select count(*) as n from risk_events')
      .first<{ n: number }>();
    expect(riskZones?.n ?? 0).toBeGreaterThan(0);
    expect(riskEvents?.n ?? 0).toBeGreaterThanOrEqual(2);

    const before = await db
      .prepare('select business_id as businessId from users limit 1')
      .first<{ businessId: string }>();
    const now = Date.now() + 60_000;
    const refresh = await instance.fetch(
      new Request('https://demo-db.internal/demo/refresh', {
        method: 'POST',
        body: JSON.stringify({ now }),
      }),
    );
    expect(refresh.status, await refresh.text()).toBe(200);
    const after = await db
      .prepare('select business_id as businessId from users limit 1')
      .first<{ businessId: string }>();
    expect(after?.businessId).toBeTruthy();
    expect(after?.businessId).not.toBe(before?.businessId);
    const orders = await db.prepare('select count(*) as n from orders').first<{ n: number }>();
    expect(orders?.n).toBeGreaterThanOrEqual(15);
  });

  it('does not seed when SEED_DEMO is absent', async () => {
    const { db, storage } = mount();
    expect(await db.prepare('select count(*) as n from users').first<{ n: number }>()).toEqual({
      n: 0,
    });
    expect(
      await db.prepare('select count(*) as n from risk_events').first<{ n: number }>(),
    ).toEqual({ n: 0 });
    const stale = Date.now() - 24 * 60 * 60 * 1000;
    storage.sql.exec("insert into demo_state (key, value) values ('seed', ?)", `done:${stale}`);
    expect(await db.prepare('select count(*) as n from users').first<{ n: number }>()).toEqual({
      n: 0,
    });
    expect(demoSeedIsStale(`done:${stale}`, Date.now())).toBe(true);
  });

  it('rebuilds the demo on the first request of a new Sao Paulo day without racing or re-migrating', async () => {
    const { instance, db, storage } = mount({ SEED_DEMO: '1' });
    const current = await db
      .prepare('select business_id as businessId from users')
      .first<{ businessId: string }>();
    expect(current?.businessId).toBeTruthy();
    const yesterday = Date.now() - 24 * 60 * 60 * 1000;
    const refresh = await instance.fetch(
      new Request('https://demo-db.internal/demo/refresh', {
        method: 'POST',
        body: JSON.stringify({ now: yesterday }),
      }),
    );
    expect(refresh.status, await refresh.text()).toBe(200);
    const stale = storage.sql
      .exec<{ businessId: string }>('select business_id as businessId from users limit 1')
      .one();
    expect(stale.businessId).toBeTruthy();
    expect(stale.businessId).not.toBe(current?.businessId);
    const migrationsBefore = storage.sql
      .exec('select name, applied_at from _rotanow_migrations order by name')
      .toArray();
    expect(migrationsBefore).toHaveLength(MIGRATIONS.length);

    // Every simultaneous request sees the same refreshed day, with one business and one seed.
    const replies = await Promise.all(
      Array.from({ length: 6 }, () =>
        db.prepare('select business_id as businessId from users').first<{ businessId: string }>(),
      ),
    );
    const ids = new Set(replies.map((row) => row?.businessId));
    expect(ids.size).toBe(1);
    expect(ids.has(stale.businessId)).toBe(false);
    expect(replies[0]?.businessId).toBeTruthy();
    expect(await db.prepare('select count(*) as n from businesses').first<{ n: number }>()).toEqual(
      { n: 1 },
    );
    expect(await db.prepare('select count(*) as n from users').first<{ n: number }>()).toEqual({
      n: 1,
    });
    const orders = await db.prepare('select count(*) as n from orders').first<{ n: number }>();
    expect(orders?.n).toBeGreaterThanOrEqual(15);
    const migrationsAfter = storage.sql
      .exec('select name, applied_at from _rotanow_migrations order by name')
      .toArray();
    expect(migrationsAfter).toEqual(migrationsBefore);
    const marker = await db
      .prepare("select value from demo_state where key = 'seed'")
      .first<{ value: string }>();
    expect(marker && demoSeedIsStale(marker.value, Date.now())).toBe(false);
  });

  it('treats the Sao Paulo midnight as the day boundary', () => {
    const beforeMidnight = Date.parse('2026-12-22T02:30:00Z'); // Dec 21, 23:30 in Sao Paulo
    const afterMidnight = Date.parse('2026-12-22T03:30:00Z'); // Dec 22, 00:30 in Sao Paulo
    expect(demoSeedIsStale(`done:${SEED_VERSION}:${beforeMidnight}`, beforeMidnight + 60_000)).toBe(
      false,
    );
    expect(demoSeedIsStale(`done:${SEED_VERSION}:${beforeMidnight}`, afterMidnight)).toBe(true);
    expect(demoSeedIsStale(null, afterMidnight)).toBe(true);
    // A marker written by the previous seed version resets without waiting for the next day.
    expect(demoSeedIsStale(`done:${beforeMidnight}`, beforeMidnight + 60_000)).toBe(true);
  });
});
