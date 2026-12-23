/* Opening the map never waits: not for the bundled cut, not for a live source. */
import { createServer } from 'node:http';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getDb } from '../../src/db/client';
import { riskSyncState, riskZones } from '../../src/db/schema';
import { baselineForRequest, BASELINE_ID } from '../../src/risk/baseline';
import { call, createTestApp, newCourier, signUp, type TestApp } from '../helpers/app';

const WIDE = '-44.89,-23.38,-40.95,-20.76';
const METRO = '-43.55,-22.82,-43.30,-22.65';

let asked = 0;
/** A live source that accepts the connection and never answers. */
const silent = createServer(() => {
  asked += 1;
});

let t: TestApp;
let cookie = '';
let token = '';

beforeAll(async () => {
  await new Promise<void>((done) => silent.listen(0, '127.0.0.1', done));
  const address = silent.address();
  t = await createTestApp({
    FOGO_CRUZADO_EMAIL: 'fonte@example.com',
    FOGO_CRUZADO_PASSWORD: 'x',
    FOGOCRUZADO_BASE_URL: `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`,
    RISK_FETCH_TIMEOUT_MS: '4000',
  });
  const account = await signUp(t);
  cookie = account.cookie;
  ({ token } = await newCourier(t, account));
});
afterAll(async () => {
  silent.closeAllConnections();
  silent.close();
  await t.dispose();
});

const quickly = async (path: string, options: Parameters<typeof call>[3] = { cookie }) => {
  const started = Date.now();
  const res = await call(t, 'GET', path, options);
  // Well under the source's time limit: the answer did not wait for it.
  expect(Date.now() - started).toBeLessThan(3000);
  return res;
};

describe('map loading', () => {
  it('answers zones, sources and events while the live source is silent', async () => {
    expect((await quickly(`/api/risk/zones?bbox=${METRO}`)).status).toBe(200);
    expect((await quickly('/api/risk/providers')).status).toBe(200);
    expect((await quickly('/api/risk/events/active')).status).toBe(200);
    expect((await quickly(`/api/courier/risk/zones?bbox=${METRO}`, { token })).status).toBe(200);
    // The read was started behind the answers.
    await expect.poll(() => asked).toBeGreaterThan(0);
  });

  it('costs a 304 when nothing changed, for the dispatcher and the driver', async () => {
    for (const [path, auth] of [
      [`/api/risk/zones?bbox=${WIDE}`, { cookie }],
      [`/api/courier/risk/zones?bbox=${WIDE}`, { token }],
    ] as const) {
      const first = await call(t, 'GET', path, auth);
      const tag = first.headers.get('etag')!;
      expect(first.headers.get('cache-control')).toBe('private, no-cache');
      const again = await call(t, 'GET', path, { ...auth, headers: { 'if-none-match': tag } });
      expect(again.status).toBe(304);
      expect(again.text).toBe('');
    }
  });

  it('sends lighter outlines than the stored ones and sees a change at once', async () => {
    const points = (zones: { geometry: { coordinates: unknown } }[]) =>
      JSON.stringify(zones.map((z) => z.geometry.coordinates)).length;
    const read = async () =>
      (
        (await call(t, 'GET', `/api/risk/zones?bbox=${WIDE}`, { cookie })).json as unknown as {
          zones: { kind: string; name: string; geometry: { coordinates: unknown } }[];
        }
      ).zones;
    const before = await read();
    const db = getDb(t.env.DB);
    const cisp = await db.select().from(riskZones).where(eq(riskZones.externalRef, '58')).get();
    const sent = before.filter((z) => z.name === cisp!.name);
    expect(sent).toHaveLength(1);
    expect(points(sent)).toBeLessThan(cisp!.geom.length);
    await db
      .update(riskZones)
      .set({ name: 'Renamed', updatedAt: Date.now() })
      .where(eq(riskZones.externalRef, '58'));
    expect((await read()).some((z) => z.name === 'Renamed')).toBe(true);
  });

  it('does not hold a request while a newer cut replaces an older one', async () => {
    // A fresh app: this isolate has not confirmed its version yet.
    const old = await createTestApp();
    try {
      const db = getDb(old.env.DB);
      await db
        .insert(riskSyncState)
        .values({ provider: BASELINE_ID, lastAttemptAt: 1, meta: 'older' });
      const version = async () =>
        (await db.select().from(riskSyncState).where(eq(riskSyncState.provider, BASELINE_ID)).get())
          ?.meta;
      const deferred: Promise<unknown>[] = [];
      await baselineForRequest(db, old.env, Date.now(), (work) => deferred.push(work));
      // It came back with the load still running.
      expect(deferred).toHaveLength(1);
      expect(await version()).toBe('older');
      await deferred[0];
      expect(await version()).toContain('version');
    } finally {
      await old.dispose();
    }
  });

  it('loads before answering when the database holds no cut at all', async () => {
    const empty = await createTestApp();
    try {
      const db = getDb(empty.env.DB);
      const deferred: Promise<unknown>[] = [];
      await baselineForRequest(db, empty.env, Date.now(), (work) => deferred.push(work));
      expect(deferred).toHaveLength(0);
      expect((await db.select().from(riskZones).all()).length).toBeGreaterThan(700);
    } finally {
      await empty.dispose();
    }
  });
});
