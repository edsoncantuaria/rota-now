import { VEHICLES } from '../domain/orders';
import { and, asc, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { routePoints } from '../domain/routing';
import {
  optimizeInput,
  planAssignInput,
  planReorderInput,
  routePlanInput,
} from '../domain/validation';
import { getDb } from '../db/client';
import { routePlanStops, routePlans } from '../db/schema';
import type { AppBindings } from '../env';
import { notify } from '../live/notify';
import {
  assignPlan,
  buildPlan,
  getPlan,
  listPlans,
  optimizeStops,
  savePlan,
} from '../services/planning';
import { readBody } from './http';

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
  const db = getDb(c.env);
  const result = await assignPlan(
    db,
    c.env,
    businessId,
    c.req.param('id'),
    body.data.courierId,
    Date.now(),
  );
  if (result !== 'ok') return c.json({ error: result }, result === 'not_found' ? 404 : 409);
  const plan = await getPlan(db, businessId, c.req.param('id'));
  return c.json({ ok: true, plan });
});

planningRoutes.post('/plans/:id/reorder', async (c) => {
  const { businessId } = c.get('user');
  const body = await readBody(c, planReorderInput);
  if ('response' in body) return body.response;
  const db = getDb(c.env);
  const planId = c.req.param('id');
  const plan = await db
    .select()
    .from(routePlans)
    .where(and(eq(routePlans.id, planId), eq(routePlans.businessId, businessId)))
    .get();
  if (!plan) return c.json({ error: 'not_found' }, 404);
  const stops = await db
    .select()
    .from(routePlanStops)
    .where(eq(routePlanStops.planId, planId))
    .orderBy(asc(routePlanStops.seq))
    .all();
  const currentIds = stops.filter((s) => s.type !== 'start' && s.type !== 'end').map((s) => s.id);
  const requested = body.data.stopIds;
  if (
    requested.length !== currentIds.length ||
    new Set(requested).size !== requested.length ||
    requested.some((id) => !currentIds.includes(id))
  )
    return c.json({ error: 'invalid_order' }, 400);
  const startStop = stops.find((s) => s.type === 'start');
  const endStop = stops.find((s) => s.type === 'end');
  const byId = new Map(stops.map((s) => [s.id, s]));
  const ordered = [
    ...(startStop ? [startStop] : []),
    ...requested.map((id) => byId.get(id) as (typeof stops)[number]),
    ...(endStop ? [endStop] : []),
  ];
  for (let i = 0; i < ordered.length; i += 1) {
    const stop = ordered[i] as (typeof stops)[number];
    await db
      .update(routePlanStops)
      .set({ seq: i + 1 })
      .where(eq(routePlanStops.id, stop.id));
  }
  const mapped = ordered.map((stop, index) => ({ ...stop, seq: index + 1 }));
  if (plan.assignedCourierId) {
    await notify(
      c.env,
      businessId,
      {
        type: 'route_reordered',
        courierId: plan.assignedCourierId,
        planId,
        stops: mapped.map((s) => ({
          seq: s.seq,
          type: s.type,
          label: s.label,
          lat: s.lat,
          lng: s.lng,
          orderId: s.orderId,
          eta: s.eta,
        })),
      },
      { channels: ['courier'], courierId: plan.assignedCourierId },
    );
  }
  return c.json({ ok: true, stopIds: requested });
});
