import { Hono } from 'hono';
import { getDb } from '../db/client';
import type { AppBindings } from '../env';
import { notify } from '../live/notify';
import { allow } from '../lib/rate-limit';
import { approveAudit, readAudit, verifyAudit } from '../risk/audit';
import { baseline, baselineForRequest } from '../risk/baseline';
import { keepDemoEventsLive } from '../risk/demo-events';
import { confirmEvent, listDetours } from '../risk/detours';
import { engineChain } from '../risk/engines';
import { syncIfStale } from '../risk/on-demand';
import { toMultiPolygon } from '../risk/providers/geojson';
import { parseShapes } from '../risk/providers/manual-draw';
import { PROVIDERS } from '../risk/providers/registry';
import { riskRoute } from '../risk/route';
import { parseReport } from '../risk/sources';
import { activeEvents } from '../risk/store';
import { parseBBox, riskRouteInput, zoneCreateInput, zonePatchInput } from '../risk/validation';
import {
  createManualZones,
  listManualZones,
  removeManualZone,
  scoredArea,
  updateManualZone,
} from '../risk/zones';
import { riskSyncState } from '../db/schema';
import { buzzRoutes } from './buzz';
import { inBackground, readBody, revalidated } from './http';

export const riskRoutes = new Hono<AppBindings>();
export const detourRoutes = new Hono<AppBindings>();
/** Mounted under /api/routes. */
export const riskPlanningRoutes = new Hono<AppBindings>();

export const RISK_LIMIT = { max: 30, windowMs: 60_000 };
export const VERIFY_LIMIT = { max: 30, windowMs: 60_000 };

riskRoutes.route('/buzz', buzzRoutes);

riskPlanningRoutes.post('/risk', async (c) => {
  const user = c.get('user');
  const body = await readBody(c, riskRouteInput);
  if ('response' in body) return body.response;
  const db = getDb(c.env);
  const now = Date.now();
  if (!(await allow(db, { key: `risk:${user.userId}`, ...RISK_LIMIT }, now)))
    return c.json({ error: 'too_many_attempts' }, 429);
  const result = await riskRoute(
    db,
    c.env,
    { businessId: user.businessId, requestedBy: user.userId },
    body.data,
    now,
    (work) => inBackground(c, work),
  );
  inBackground(c, syncIfStale(db, c.env, now));
  return result ? c.json(result) : c.json({ error: 'routing_unavailable' }, 502);
});

riskRoutes.get('/zones', async (c) => {
  const { businessId } = c.get('user');
  const db = getDb(c.env);
  const raw = c.req.query('bbox');
  if (raw === undefined) return c.json({ manual: await listManualZones(db, businessId) });
  const box = parseBBox(raw);
  if (!box) return c.json({ error: 'invalid_data' }, 400);
  const now = Date.now();
  const zones = await scoredArea(db, c.env, businessId, box, now, (work) => inBackground(c, work));
  // Stored data goes out at once; live sources are read after the answer.
  inBackground(c, syncIfStale(db, c.env, now));
  return revalidated(c, { zones });
});

riskRoutes.post('/zones', async (c) => {
  const { businessId } = c.get('user');
  const body = await readBody(c, zoneCreateInput);
  if ('response' in body) return body.response;
  const { name, level, geometry, format, data } = body.data;
  const shapes = parseShapes(format ?? 'geojson', geometry ?? (data as string));
  if (shapes.length === 0) return c.json({ error: 'invalid_geometry' }, 400);
  const ids = await createManualZones(getDb(c.env), businessId, shapes, name, level, Date.now());
  await notify(c.env, businessId, { type: 'risk' });
  return c.json({ ids }, 201);
});

riskRoutes.patch('/zones/:id', async (c) => {
  const { businessId } = c.get('user');
  const body = await readBody(c, zonePatchInput);
  if ('response' in body) return body.response;
  const geometry = body.data.geometry ? toMultiPolygon(body.data.geometry) : undefined;
  if (geometry === null) return c.json({ error: 'invalid_geometry' }, 400);
  const updated = await updateManualZone(
    getDb(c.env),
    businessId,
    c.req.param('id'),
    { name: body.data.name, level: body.data.level, geometry },
    Date.now(),
  );
  if (!updated) return c.json({ error: 'not_found' }, 404);
  await notify(c.env, businessId, { type: 'risk' });
  return c.json({ ok: true });
});

riskRoutes.delete('/zones/:id', async (c) => {
  const { businessId } = c.get('user');
  const removed = await removeManualZone(getDb(c.env), businessId, c.req.param('id'));
  if (!removed) return c.json({ error: 'not_found' }, 404);
  await notify(c.env, businessId, { type: 'risk' });
  return c.json({ ok: true });
});

riskRoutes.get('/events/active', async (c) => {
  const { businessId } = c.get('user');
  const db = getDb(c.env);
  await keepDemoEventsLive(db, c.env, Date.now());
  const events = await activeEvents(db, businessId, Date.now());
  inBackground(c, syncIfStale(db, c.env, Date.now()));
  return c.json({
    events: events.map((e) => ({
      id: e.id,
      source: e.provider,
      demo: e.provider === 'demo',
      category: e.category,
      severity: e.severity,
      lat: e.lat,
      lng: e.lng,
      radiusM: e.radiusM,
      occurredAt: e.occurredAt,
      expiresAt: e.expiresAt,
      confirmed: e.confirmed,
      own: e.businessId === businessId,
    })),
  });
});

riskRoutes.post('/events/:id/confirm', async (c) => {
  const { businessId } = c.get('user');
  const ok = await confirmEvent(getDb(c.env), c.env, businessId, c.req.param('id'));
  return ok ? c.json({ ok: true }) : c.json({ error: 'not_found' }, 404);
});

riskRoutes.get('/providers', async (c) => {
  const db = getDb(c.env);
  await baselineForRequest(db, c.env, Date.now(), (work) => inBackground(c, work));
  inBackground(c, syncIfStale(db, c.env, Date.now()));
  const state = new Map(
    (await db.select().from(riskSyncState).all()).map((row) => [row.provider, row]),
  );
  return c.json({
    providers: PROVIDERS.map((p) => ({
      id: p.id,
      uf: p.uf,
      ...p.status(c.env),
      lastSyncAt: state.get(p.id)?.lastOkAt ?? null,
      // An old failure of a source that is now off says nothing about it.
      error: p.status(c.env).enabled ? (state.get(p.id)?.error ?? '') : '',
      truncated: parseReport(state.get(p.id)?.meta).truncated === true,
    })),
    engines: engineChain(c.env).map((e) => ({ id: e.id, degraded: e.degraded })),
    baseline:
      c.env.RISK_BASELINE === 'off'
        ? null
        : {
            collectedAt: baseline.collectedAt,
            periodFrom: baseline.periodFrom,
            periodTo: baseline.periodTo,
            sources: baseline.sources,
          },
  });
});

riskRoutes.get('/audit/:key', async (c) => {
  const { businessId } = c.get('user');
  const audit = await readAudit(getDb(c.env), businessId, c.req.param('key'));
  return audit ? c.json({ audit }) : c.json({ error: 'not_found' }, 404);
});

riskRoutes.get('/audit/:key/verify', async (c) => {
  const user = c.get('user');
  const db = getDb(c.env);
  if (!(await allow(db, { key: `audit-verify:${user.userId}`, ...VERIFY_LIMIT }, Date.now())))
    return c.json({ error: 'too_many_attempts' }, 429);
  return c.json(await verifyAudit(db, user.businessId, c.req.param('key')));
});

riskRoutes.post('/audit/:key/approve', async (c) => {
  const user = c.get('user');
  const result = await approveAudit(
    getDb(c.env),
    user.businessId,
    c.req.param('key'),
    user.userId,
    Date.now(),
  );
  if (result !== 'ok') return c.json({ error: result }, result === 'not_found' ? 404 : 409);
  return c.json({ ok: true });
});

detourRoutes.get('/', async (c) => {
  const { businessId } = c.get('user');
  return c.json({ detours: await listDetours(getDb(c.env), businessId, Date.now()) });
});
