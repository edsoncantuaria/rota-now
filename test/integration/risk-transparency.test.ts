import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { getDb } from '../../src/db/client';
import { app } from '../../src/index';
import { buzzFor } from '../../src/risk/buzz/service';
import { fogoCruzado, forgetToken } from '../../src/risk/providers/fogo-cruzado';
import { syncProviders } from '../../src/risk/sync';
import { transparencyOf } from '../../src/risk/transparency';
import type { ScoredZone } from '../../src/risk/types';
import { call, createTestApp, ORIGIN, signUp, type Account, type TestApp } from '../helpers/app';
import { createOsrmDouble } from '../helpers/osrm-double';
import { createFogoDouble, createOpenRouterDouble, listenLocal } from '../helpers/risk-doubles';

const osrm = createOsrmDouble();
const fogo = createFogoDouble();
const router = createOpenRouterDouble();
let t: TestApp;
let account: Account;
let fogoUrl = '';
let routerUrl = '';

interface Answer {
  coverage: string;
  label: string;
  warnings: string[];
  safe: { risk_exposure_m: number; distance_m: number; risk_score_max: number };
  fast: { risk_exposure_m: number; distance_m: number };
  sources: { lastSyncAt: number | null; live: { status: string; reason?: string }[] };
}

const RIO = [
  { lat: -22.9062, lng: -43.1784 },
  { lat: -22.9312, lng: -43.1779 },
];
const SAO_PAULO = [
  { lat: -23.5505, lng: -46.6333 },
  { lat: -23.5614, lng: -46.6559 },
];
const credentials = () => ({
  FOGO_CRUZADO_EMAIL: 'a@b.c',
  FOGO_CRUZADO_PASSWORD: 'x',
  FOGOCRUZADO_BASE_URL: fogoUrl,
});

const route = async (stops: typeof RIO, app: TestApp = t) => {
  const res = await call(app, 'POST', '/api/routes/risk', {
    cookie: account.cookie,
    body: { stops, vehicle: 'moto' },
  });
  expect(res.status, res.text).toBe(200);
  return res.json as unknown as Answer;
};

beforeAll(async () => {
  const port = await osrm.listen();
  fogoUrl = await listenLocal(fogo.server);
  routerUrl = await listenLocal(router.server);
  t = await createTestApp({ OSRM_BASE_URL: `http://127.0.0.1:${port}` });
  account = await signUp(t);
});
afterAll(async () => {
  await osrm.close();
  fogo.server.close();
  router.server.close();
  await t.dispose();
});

describe('coverage and labels', () => {
  it('never calls a route outside the covered area safe', async () => {
    const answer = await route(SAO_PAULO);
    expect(answer).toMatchObject({ coverage: 'none', label: 'no_data' });
    expect(answer.safe.risk_score_max).toBe(0);
    expect(answer.warnings).toContain('no_risk_coverage');
  });

  it('covers Rio but says lower estimate on a limited engine with the live source off', async () => {
    const answer = await route(RIO);
    expect(answer).toMatchObject({ coverage: 'full', label: 'lowest_estimated' });
    expect(answer.sources.lastSyncAt).toBeNull();
    expect(answer.sources.live).toMatchObject([{ status: 'off', reason: 'missing_credentials' }]);
  });

  it('allows the safe title only with full data, a full engine and a current live reading', async () => {
    const db = getDb(t.env.DB);
    const env = { ...t.env, ...credentials(), RISK_BASELINE: 'off' };
    const district: ScoredZone = {
      ...{ id: 'd', name: 'CISP', source: 'isp', kind: 'cisp' as const, score: 0 },
      ...{ band: 'free' as const, multiplier: 1, blocked: false, demo: false },
      components: { structural: 0, historical: 0, dynamic: 0 },
      geometry: [
        [
          [
            [-44, -23.1],
            [-43, -23.1],
            [-43, -22.7],
            [-44, -22.7],
            [-44, -23.1],
          ],
        ],
      ],
    };
    const path = RIO.map((p) => [p.lng, p.lat] as [number, number]);
    const facts = {
      stops: path,
      safe: { path, scoreMax: 0 },
      fast: { path, scoreMax: 0 },
      zones: [district],
      degraded: false,
    };
    forgetToken();
    const now = Date.now();
    await syncProviders(db, env, now, { providers: [fogoCruzado], force: true });
    const current = await transparencyOf(db, env, facts, now);
    expect(current).toMatchObject({ label: 'safe', sources: { watchesRoute: true } });
    const later = await transparencyOf(db, env, facts, now + 45 * 60_000);
    expect(later.label).toBe('lowest_estimated');
    expect(later.sources.live[0]!.status).toBe('stale');
  });
});

describe('live sources', () => {
  it('lets a Fogo Cruzado occurrence near the route split safe from fastest', async () => {
    const quiet = await createTestApp({
      OSRM_BASE_URL: t.env.OSRM_BASE_URL!,
      RISK_BASELINE: 'off',
    });
    try {
      const mine = await signUp(quiet);
      const stops = [
        { lat: -22.9, lng: -43.2 },
        { lat: -22.9, lng: -43.16 },
      ];
      const ask = async () =>
        (
          await call(quiet, 'POST', '/api/routes/risk', {
            cookie: mine.cookie,
            body: { stops, vehicle: 'moto' },
          })
        ).json as unknown as Answer;
      const before = await ask();
      expect(before.safe.distance_m).toBe(before.fast.distance_m);
      const shooting = createFogoDouble({ lat: -22.9, lng: -43.18 });
      const env = {
        ...quiet.env,
        ...credentials(),
        FOGOCRUZADO_BASE_URL: await listenLocal(shooting.server),
      };
      forgetToken();
      await syncProviders(getDb(quiet.env.DB), env, Date.now(), {
        providers: [fogoCruzado],
        force: true,
      });
      shooting.server.close();
      const after = await ask();
      expect(after.fast.risk_exposure_m).toBeGreaterThan(300);
      expect(after.safe.risk_exposure_m).toBe(0);
      expect(after.safe.distance_m).toBeGreaterThan(after.fast.distance_m);
    } finally {
      await quiet.dispose();
    }
  });

  it('refreshes on demand without a cron, once, and shows when it last read', async () => {
    await t.db.prepare('delete from risk_sync_state where provider = ?').bind('fogocruzado').run();
    forgetToken();
    fogo.paths.length = 0;
    const env = { ...t.env, ...credentials() };
    const pending: Promise<unknown>[] = [];
    const ctx = {
      waitUntil: (p: Promise<unknown>) => void pending.push(p),
      passThroughOnException: () => undefined,
    } as unknown as ExecutionContext;
    const providers = () =>
      app.request(
        `${ORIGIN}/api/risk/providers`,
        { headers: { cookie: account.cookie } },
        env,
        ctx,
      );
    await Promise.all([providers(), providers()]);
    await Promise.all(pending);
    expect(fogo.paths.filter((p) => p === '/states')).toHaveLength(1);
    await providers();
    await Promise.all(pending);
    expect(fogo.paths.filter((p) => p === '/states')).toHaveLength(1);
    const answer = await route(RIO, { ...t, env });
    expect(answer.sources.lastSyncAt).toBeGreaterThan(Date.now() - 60_000);
    expect(answer.sources.live[0]!.status).toBe('ok');
  });

  it('records a rate limit and leaves the source alone until it expires', async () => {
    const db = getDb(t.env.DB);
    const env = { ...t.env, ...credentials() };
    let calls = 0;
    const limited = (async () => {
      calls += 1;
      return new Response(null, { status: 429, headers: { 'retry-after': '600' } });
    }) as unknown as typeof fetch;
    const options = { providers: [fogoCruzado], force: true, fetch: limited };
    forgetToken();
    const now = Date.now();
    const [first] = await syncProviders(db, env, now, options);
    expect(first!.error).toContain('429');
    expect(await syncProviders(db, env, now + 60_000, options)).toEqual([]);
    expect(calls).toBe(1);
    const answer = await route(RIO, { ...t, env });
    expect(answer.sources.live[0]!.status).toBe('rate_limited');
    expect(answer.label).toBe('lowest_estimated');
  });

  it('keeps demonstration events alive hours after the seed', async () => {
    const demo = await createTestApp({ SEED_DEMO: '1' });
    try {
      const events = async (cookie: string) =>
        (await call(demo, 'GET', '/api/risk/events/active', { cookie })).json as unknown as {
          events: { demo: boolean }[];
        };
      const login = await call(demo, 'POST', '/api/auth/login', {
        body: { email: 'demo@rotanow.test', password: 'demo-rotanow-2026' },
      });
      await demo.db
        .prepare(`update risk_events set expires_at = ? where provider = 'demo'`)
        .bind(Date.now() - 1000)
        .run();
      const list = await events(login.cookie);
      expect(list.events.filter((e) => e.demo)).toHaveLength(2);
    } finally {
      await demo.dispose();
    }
  });
});

describe('web mentions endpoint', () => {
  const url = '/api/risk/buzz?lat=-22.9312&lng=-43.1779&label=Rua%20do%20Catete,%20310,%20Catete';
  const paid = (extra: Record<string, string> = {}) => ({
    ...t,
    env: { ...t.env, OPENROUTER_API_KEY: 'test-key', OPENROUTER_BASE_URL: routerUrl, ...extra },
  });
  const ask = async (app: TestApp, path = url) =>
    (await call(app, 'GET', path, { cookie: account.cookie })).json as unknown as {
      enabled: boolean;
      reason?: string;
      status?: string;
      items?: { url: string }[];
    };

  it('needs a session and says plainly when no key is configured', async () => {
    expect((await call(t, 'GET', url)).status).toBe(401);
    expect(await ask(t)).toEqual({ enabled: false, reason: 'missing_api_key' });
    expect(router.requests).toHaveLength(0);
  });

  it('searches once per area in 30 minutes and drops what cannot be checked', async () => {
    const before = await route(RIO);
    const first = await ask(paid());
    expect(first.status).toBe('ok');
    expect(first.items).toHaveLength(1);
    expect(await ask(paid())).toEqual(first);
    expect(router.requests).toHaveLength(1);
    expect(router.requests[0]!.prompt).toContain('Catete');
    expect(router.requests[0]!.prompt).not.toContain('310');
    expect(router.requests[0]!.plugins).toMatchObject([{ id: 'web' }]);
    // Mentions never move a score or a route.
    expect((await route(RIO)).safe).toMatchObject({ distance_m: before.safe.distance_m });
  });

  it('stops at the daily ceiling without calling the provider', async () => {
    const elsewhere = '/api/risk/buzz?lat=-22.98&lng=-43.22';
    const answer = await ask(paid({ OPENROUTER_DAILY_BUDGET_USD: '0.02' }), elsewhere);
    expect(answer).toMatchObject({ status: 'budget_exhausted', items: [] });
    expect(router.requests).toHaveLength(1);
    const spent = await t.db
      .prepare('select micro_usd as n from risk_buzz_spend')
      .first<{ n: number }>();
    expect(spent!.n).toBe(8_000);
  });

  it('answers unavailable when the reasoning used up the answer', async () => {
    const cut = {
      choices: [{ finish_reason: 'length', message: { content: null, reasoning: 'thinking' } }],
    };
    vi.stubGlobal('fetch', async () => Response.json(cut));
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      const env = { ...t.env, OPENROUTER_API_KEY: 'test-key' };
      const query = { lat: -22.8, lng: -43.3, label: '' };
      const answer = await buzzFor(getDb(t.env.DB), env, query, Date.now());
      expect(answer).toMatchObject({ status: 'unavailable', checkedAt: null, items: [] });
      expect(String(log.mock.calls[0]?.[1])).toContain('without content (finish_reason: length)');
    } finally {
      log.mockRestore();
      vi.unstubAllGlobals();
    }
  });
});
