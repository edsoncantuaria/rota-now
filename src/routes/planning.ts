import { VEHICLES } from '../domain/orders';
import { Hono } from 'hono';
import { routePoints } from '../domain/routing';
import {
  optimizeInput,
  planAssignInput,
  planReorderInput,
  routePlanInput,
} from '../domain/validation';
import { getDb } from '../db/client';
import type { AppBindings } from '../env';
import { buildPlan, getPlan, listPlans, optimizeStops, savePlan } from '../services/planning';
import { requestPlan, requestReorder } from '../services/route-changes';
import { readBody } from './http';
import { changeContext, replyChange } from './route-changes';

export const planningRoutes = new Hono<AppBindings>();

export async function routeFromQuery(c: {
  req: { query: (key: string) => string | undefined };
  env: AppBindings['Bindings'];
}) {
  const rawPoints = c.req.query('points');
  const from = c.req.query('from');
  const to = c.req.query('to');
  const vehicle = VEHICLES.find((v) => v === c.req.query('vehicle')) ?? 'moto';
  const points: { lat: number; lng: number }[] = [];
  const parsePair = (raw: string): { lat: number; lng: number } | null => {
    const [latRaw, lngRaw] = raw.split(',').map((v) => Number(v.trim()));
    if (latRaw === undefined || lngRaw === undefined) return null;
    if (!Number.isFinite(latRaw) || !Number.isFinite(lngRaw)) return null;
    if (latRaw < -90 || latRaw > 90 || lngRaw < -180 || lngRaw > 180) return null;
    return { lat: latRaw, lng: lngRaw };
  };
  if (rawPoints) {
    for (const pair of rawPoints.split(';')) {
      const parsed = parsePair(pair);
      if (!parsed) return { error: 'invalid_points' as const };
      points.push(parsed);
    }
  } else if (from && to) {
    const a = parsePair(from);
    const b = parsePair(to);
    if (!a || !b) return { error: 'invalid_points' as const };
    points.push(a, b);
  }
  if (points.length < 2) return { error: 'invalid_points' as const };
  return { result: await routePoints(c.env, points, { vehicle }) };
}

planningRoutes.get('/route', async (c) => {
  const parsed = await routeFromQuery(c);
  if ('error' in parsed) return c.json({ error: parsed.error }, 400);
  return c.json(parsed.result);
});

planningRoutes.post('/optimize', async (c) => {
  const body = await readBody(c, optimizeInput);
  if ('response' in body) return body.response;
  const computed = await optimizeStops(c.env, body.data, Date.now());
  if (!computed.ok)
    return c.json({ error: computed.error }, computed.error === 'geocode_failed' ? 502 : 400);
  return c.json(computed.result);
});

const BUILD_STATUS = { geocode_failed: 502, place_not_found: 400 } as const;

planningRoutes.post('/plan', async (c) => {
  const user = c.get('user');
  const body = await readBody(c, routePlanInput);
  if ('response' in body) return body.response;
  const db = getDb(c.env);
  const now = Date.now();
  const computed = await buildPlan(c.env, body.data, now);
  if (!computed.ok) return c.json({ error: computed.error }, BUILD_STATUS[computed.error]);
  let planId: string | null = null;
  if (body.data.save) {
    const saved = await savePlan(
      db,
      c.env,
      user.businessId,
      user.userId,
      body.data,
      computed.result,
      now,
    );
    planId = saved.id;
  }
  return c.json({ ...computed.result, ...(planId ? { planId } : {}) });
});

planningRoutes.get('/plans', async (c) => {
  const { businessId } = c.get('user');
  return c.json({ plans: await listPlans(getDb(c.env), businessId) });
});

planningRoutes.post('/plans', async (c) => {
  const user = c.get('user');
  const body = await readBody(c, routePlanInput);
  if ('response' in body) return body.response;
  const db = getDb(c.env);
  const now = Date.now();
  const computed = await buildPlan(c.env, body.data, now);
  if (!computed.ok) return c.json({ error: computed.error }, BUILD_STATUS[computed.error]);
  const saved = await savePlan(
    db,
    c.env,
    user.businessId,
    user.userId,
    body.data,
    computed.result,
    now,
  );
  return c.json({ id: saved.id, plan: computed.result }, 201);
});

planningRoutes.get('/plans/:id', async (c) => {
  const plan = await getPlan(getDb(c.env), c.get('user').businessId, c.req.param('id'));
  if (!plan) return c.json({ error: 'not_found' }, 404);
  return c.json({ plan });
});

planningRoutes.post('/plans/:id/assign', async (c) => {
  const { businessId } = c.get('user');
  const body = await readBody(c, planAssignInput);
  if ('response' in body) return body.response;
  const planId = c.req.param('id');
  const outcome = await requestPlan(changeContext(c), planId, body.data.courierId);
  if (outcome.kind !== 'applied') return replyChange(c, outcome);
  return replyChange(c, outcome, { plan: await getPlan(getDb(c.env), businessId, planId) });
});

planningRoutes.post('/plans/:id/reorder', async (c) => {
  const body = await readBody(c, planReorderInput);
  if ('response' in body) return body.response;
  const { stopIds } = body.data;
  const outcome = await requestReorder(changeContext(c), c.req.param('id'), stopIds);
  return replyChange(c, outcome, { stopIds });
});
