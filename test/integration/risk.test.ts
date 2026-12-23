import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { syncProviders } from '../../src/risk/sync';
import { fogoCruzado } from '../../src/risk/providers/fogo-cruzado';
import { getDb } from '../../src/db/client';
import {
  call,
  createTestApp,
  newCourier,
  signUp,
  type Account,
  type TestApp,
} from '../helpers/app';
import { createOsrmDouble } from '../helpers/osrm-double';

const osrm = createOsrmDouble();
let t: TestApp;
let a: Account;
let b: Account;

/* The OSRM double draws the fast path as the straight line between these two. */
const FROM = { lat: -22.9, lng: -43.2, label: 'CD' };
const TO = { lat: -22.9, lng: -43.16, label: 'Client' };

const square = (lng: number, lat: number, d = 0.0025) => ({
  type: 'Polygon',
  coordinates: [
    [
      [lng - d, lat - d],
      [lng + d, lat - d],
      [lng + d, lat + d],
      [lng - d, lat + d],
      [lng - d, lat - d],
    ],
  ],
});

interface RouteAnswer {
  audit_key: string;
  engine: string;
  degraded: boolean;
  safe: { distance_m: number; risk_exposure_m: number; risk_score_max: number; eta: number };
  fast: { distance_m: number; risk_exposure_m: number; risk_score_max: number };
  zones: { id: string; band: string; crossed_by: string[]; source: string }[];
  destino_em_zona_critica: boolean;
  requires_approval: boolean;
  safe_pickup_suggestion: { lat: number; lng: number } | null;
  warnings: string[];
}

const route = (account: Account, stops = [FROM, TO]) =>
  call(t, 'POST', '/api/routes/risk', { cookie: account.cookie, body: { stops, vehicle: 'moto' } });

const json = <T>(res: { json: unknown }) => res.json as T;

beforeAll(async () => {
  const port = await osrm.listen();
  t = await createTestApp({ OSRM_BASE_URL: `http://127.0.0.1:${port}`, RISK_BASELINE: 'off' });
  a = await signUp(t);
  b = await signUp(t);
});
afterAll(async () => {
  await osrm.close();
  await t.dispose();
});

describe('risk zones and routes', () => {
  let zoneId = '';

  it('creates a drawn zone that only its business can see or change', async () => {
    const created = await call(t, 'POST', '/api/risk/zones', {
      cookie: a.cookie,
      body: { name: 'Blocked block', level: 'block', geometry: square(-43.18, -22.9) },
    });
    expect(created.status).toBe(201);
    zoneId = json<{ ids: string[] }>(created).ids[0]!;
    const mine = await call(t, 'GET', '/api/risk/zones', { cookie: a.cookie });
    expect(json<{ manual: unknown[] }>(mine).manual).toHaveLength(1);
    const theirs = await call(t, 'GET', '/api/risk/zones', { cookie: b.cookie });
    expect(json<{ manual: unknown[] }>(theirs).manual).toHaveLength(0);
    const area = await call(t, 'GET', '/api/risk/zones?bbox=-43.3,-23,-43.1,-22.8', {
      cookie: b.cookie,
    });
    expect(json<{ zones: unknown[] }>(area).zones).toHaveLength(0);
    for (const method of ['PATCH', 'DELETE'])
      expect(
        (await call(t, method, `/api/risk/zones/${zoneId}`, { cookie: b.cookie, body: {} })).status,
      ).toBe(404);
  });

  it('rejects a zone that is not a polygon', async () => {
    const res = await call(t, 'POST', '/api/risk/zones', {
      cookie: a.cookie,
      body: { name: 'Bad', level: 'high', geometry: { type: 'Point', coordinates: [1, 2] } },
    });
    expect(res.status).toBe(400);
  });

  it('avoids the blocked zone with an alternative and records an audit', async () => {
    const res = await route(a);
    expect(res.status, res.text).toBe(200);
    const answer = json<RouteAnswer>(res);
    expect(answer).toMatchObject({ engine: 'osrm', degraded: true });
    expect(answer.fast.risk_exposure_m).toBeGreaterThan(300);
    expect(answer.fast.risk_score_max).toBe(1);
    expect(answer.safe.risk_exposure_m).toBe(0);
    expect(answer.safe.distance_m).toBeGreaterThan(answer.fast.distance_m);
    expect(answer.zones.find((z) => z.id === zoneId)?.crossed_by).toEqual(['fast']);
    expect(answer.warnings).toContain('engine_alternatives_only');
    expect(answer.destino_em_zona_critica).toBe(false);

    const audit = await call(t, 'GET', `/api/risk/audit/${answer.audit_key}`, { cookie: a.cookie });
    expect(json<{ audit: { integrity: string; engine: string } }>(audit).audit).toMatchObject({
      integrity: 'ok',
      engine: 'osrm',
    });
    const foreign = await call(t, 'GET', `/api/risk/audit/${answer.audit_key}`, {
      cookie: b.cookie,
    });
    expect(foreign.status).toBe(404);
    // Another business takes the plain road: the zone is not theirs.
    expect(json<RouteAnswer>(await route(b)).fast.risk_exposure_m).toBe(0);
  });

  it('keeps audit records immutable and approves them once', async () => {
    const { audit_key } = json<RouteAnswer>(await route(a));
    await expect(
      t.db.prepare(`update risk_audit set result = '{}' where audit_key = ?`).bind(audit_key).run(),
    ).rejects.toThrow(/immutable/);
    await expect(
      t.db.prepare('delete from risk_audit where audit_key = ?').bind(audit_key).run(),
    ).rejects.toThrow(/immutable/);
    const approve = (account: Account) =>
      call(t, 'POST', `/api/risk/audit/${audit_key}/approve`, { cookie: account.cookie });
    expect((await approve(b)).status).toBe(404);
    expect((await approve(a)).status).toBe(200);
    expect((await approve(a)).status).toBe(409);
  });

  it('validates a record for its own business only, without echoing the key', async () => {
    const { audit_key } = json<RouteAnswer>(await route(a));
    const verify = (account?: Account, key = audit_key) =>
      call(t, 'GET', `/api/risk/audit/${key}/verify`, account ? { cookie: account.cookie } : {});
    const mine = await verify(a);
    expect(mine.status, mine.text).toBe(200);
    expect(mine.json).toMatchObject({ valid: true, approved_at: null, approved_by: null });
    expect(mine.json).toMatchObject({
      company: expect.any(String),
      issued_by: expect.any(String),
      issued_at: expect.any(Number),
    });
    expect(mine.text).not.toContain(audit_key);
    await call(t, 'POST', `/api/risk/audit/${audit_key}/approve`, { cookie: a.cookie });
    expect((await verify(a)).json).toMatchObject({ approved_by: expect.any(String) });
    // Another company's record and a made-up one read the same.
    const missing = { valid: false, reason: 'not_found' };
    expect((await verify(b)).json).toEqual(missing);
    expect((await verify(a, 'ra_missing')).json).toEqual(missing);
    expect((await verify()).status).toBe(401);
  });

  it('reports a record whose content no longer matches its hash, and limits the checks', async () => {
    const { audit_key } = json<RouteAnswer>(await route(b));
    // Only possible by going around the database guard, which is what the hash is for.
    const triggers = await t.db
      .prepare(`select name from sqlite_master where type = 'trigger' and tbl_name = 'risk_audit'`)
      .all<{ name: string }>();
    for (const { name } of triggers.results) await t.db.prepare(`drop trigger ${name}`).run();
    await t.db
      .prepare(`update risk_audit set result = '{}' where audit_key = ?`)
      .bind(audit_key)
      .run();
    const verify = () =>
      call(t, 'GET', `/api/risk/audit/${audit_key}/verify`, { cookie: b.cookie });
    expect((await verify()).json).toEqual({ valid: false, reason: 'altered' });
    let last = 200;
    for (let i = 0; i < 31 && last === 200; i += 1) last = (await verify()).status;
    expect(last).toBe(429);
  });

  it('flags a destination inside a critical zone and suggests a point outside', async () => {
    const answer = json<RouteAnswer>(await route(a, [FROM, { ...TO, lng: -43.18 }]));
    expect(answer.destino_em_zona_critica).toBe(true);
    expect(answer.requires_approval).toBe(true);
    const point = answer.safe_pickup_suggestion!;
    expect(Math.max(Math.abs(point.lng + 43.18), Math.abs(point.lat + 22.9))).toBeGreaterThan(
      0.0025,
    );
  });

  it('answers 502 instead of drawing a straight line when no engine routes', async () => {
    const res = await call(
      { ...t, env: { ...t.env, OSRM_BASE_URL: 'http://127.0.0.1:1' } },
      'POST',
      '/api/routes/risk',
      { cookie: a.cookie, body: { stops: [FROM, TO] } },
    );
    expect(res.status).toBe(502);
  });

  it('removes the zone', async () => {
    const res = await call(t, 'DELETE', `/api/risk/zones/${zoneId}`, { cookie: a.cookie });
    expect(res.status).toBe(200);
    expect(json<RouteAnswer>(await route(a)).fast.risk_exposure_m).toBe(0);
  });
});

describe('driver detours', () => {
  const report = (token: string, over: Record<string, unknown> = {}) =>
    call(t, 'POST', '/api/courier/detours', {
      token,
      body: {
        clientId: crypto.randomUUID(),
        category: 'danger',
        reason: 'barricade',
        lat: -22.9,
        lng: -43.17,
        at: Date.now(),
        ...over,
      },
    });
  const events = async (account: Account) =>
    json<{ events: { id: string; confirmed: boolean; severity: number }[] }>(
      await call(t, 'GET', '/api/risk/events/active', { cookie: account.cookie }),
    ).events;

  it('is idempotent, alerts dispatch and stays inside the business', async () => {
    const courier = await newCourier(t, a);
    const clientId = crypto.randomUUID();
    const first = await report(courier.token, { clientId });
    expect(first.status, first.text).toBe(201);
    const again = await report(courier.token, { clientId });
    expect(again.status).toBe(200);
    expect(json<{ duplicate: boolean }>(again).duplicate).toBe(true);
    const list = await call(t, 'GET', '/api/detours', { cookie: a.cookie });
    expect(json<{ detours: unknown[] }>(list).detours).toHaveLength(1);
    const alerts = await call(t, 'GET', '/api/alerts', { cookie: a.cookie });
    expect(json<{ alerts: { type: string; data: object }[] }>(alerts).alerts[0]).toMatchObject({
      type: 'detour',
      severity: 'critical',
      data: { reason: 'barricade', lat: -22.9, confirmed: false },
    });
    expect(await events(a)).toMatchObject([{ confirmed: false, severity: 0.8 }]);
    expect(await events(b)).toHaveLength(0);
    const other = await call(t, 'GET', '/api/detours', { cookie: b.cookie });
    expect(json<{ detours: unknown[] }>(other).detours).toHaveLength(0);
  });

  it('confirms a spot reported by a second driver, or by the dispatcher', async () => {
    const second = await newCourier(t, a, 'Second Driver');
    const res = await report(second.token);
    expect(json<{ confirmed: boolean }>(res).confirmed).toBe(true);
    expect((await events(a)).every((e) => e.confirmed && e.severity === 0.9)).toBe(true);

    await report(second.token, { reason: 'robbery_risk', lat: -22.93 });
    const pending = (await events(a)).find((e) => !e.confirmed)!;
    const confirm = (account: Account) =>
      call(t, 'POST', `/api/risk/events/${pending.id}/confirm`, { cookie: account.cookie });
    expect((await confirm(b)).status).toBe(404);
    expect((await confirm(a)).status).toBe(200);
    expect((await events(a)).every((e) => e.confirmed)).toBe(true);
  });

  it('refuses a reason outside its category and a free note without text', async () => {
    const courier = await newCourier(t, a, 'Third Driver');
    expect((await report(courier.token, { category: 'traffic' })).status).toBe(400);
    expect((await report(courier.token, { category: 'other', reason: 'free_note' })).status).toBe(
      400,
    );
  });

  it('erases zones, detours and audit records with the account', async () => {
    const gone = await signUp(t);
    const courier = await newCourier(t, gone);
    await report(courier.token);
    await route(gone);
    const res = await call(t, 'POST', '/api/account/delete', {
      cookie: gone.cookie,
      body: { password: 'a-good-password' },
    });
    expect(res.status, res.text).toBe(200);
    for (const table of ['risk_audit', 'driver_detours']) {
      const left = await t.db
        .prepare(
          `select count(*) as n from ${table} where business_id not in (select id from businesses)`,
        )
        .first<{ n: number }>();
      expect(left?.n).toBe(0);
    }
  });
});

describe('scheduled sync', () => {
  it('upserts events idempotently and isolates a failing source', async () => {
    const now = Date.now();
    const db = getDb(t.env.DB);
    const source = {
      ...fogoCruzado,
      id: 'fake',
      status: () => ({ enabled: true }),
      fetchEvents: async () => [
        {
          externalRef: 'x1',
          category: 'shooting_police',
          severity: 0.9,
          lat: -22.95,
          lng: -43.19,
          radiusM: 400,
          occurredAt: now,
          expiresAt: now + 3_600_000,
          confirmed: true,
        },
      ],
    };
    const broken = {
      ...source,
      id: 'broken',
      fetchEvents: async () => {
        throw new Error('down');
      },
    };
    const options = { providers: [broken, source], force: true };
    const first = await syncProviders(db, t.env, now, options);
    expect(first).toEqual([
      { provider: 'broken', items: 0, error: 'down' },
      { provider: 'fake', items: 1, error: '' },
    ]);
    await syncProviders(db, t.env, now, options);
    const count = await t.db
      .prepare(`select count(*) as n from risk_events where provider = 'fake'`)
      .first<{ n: number }>();
    expect(count?.n).toBe(1);
  });
});
