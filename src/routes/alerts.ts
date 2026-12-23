import { Hono } from 'hono';
import { alertReassignInput } from '../domain/validation';
import { getDb } from '../db/client';
import type { AppBindings } from '../env';
import {
  acknowledgeAlert,
  findAlert,
  listAlerts,
  resolveAlert,
  scanAlerts,
} from '../services/alerts';
import { findOrder } from '../services/orders';
import { requestAssign } from '../services/route-changes';
import { readBody } from './http';
import { changeContext, replyChange } from './route-changes';

export const alertRoutes = new Hono<AppBindings>();

alertRoutes.get('/', async (c) => {
  const { businessId } = c.get('user');
  const status = c.req.query('status');
  const type = c.req.query('type');
  const alerts = await listAlerts(getDb(c.env), businessId, {
    ...(status ? { status } : {}),
    ...(type ? { type } : {}),
  });
  return c.json({ alerts });
});

alertRoutes.post('/scan', async (c) => {
  const { businessId } = c.get('user');
  const result = await scanAlerts(getDb(c.env), c.env, businessId, Date.now());
  return c.json(result);
});

alertRoutes.post('/:id/acknowledge', async (c) => {
  const user = c.get('user');
  const alert = await acknowledgeAlert(
    getDb(c.env),
    c.env,
    user.businessId,
    c.req.param('id'),
    user.userId,
    Date.now(),
  );
  if (!alert) return c.json({ error: 'not_found' }, 404);
  return c.json({ ok: true, alert });
});

alertRoutes.post('/:id/reassign', async (c) => {
  const body = await readBody(c, alertReassignInput);
  if ('response' in body) return body.response;
  const ctx = changeContext(c);
  const alert = await findAlert(ctx.db, ctx.businessId, c.req.param('id'));
  if (!alert) return c.json({ error: 'not_found' }, 404);
  if (!alert.orderId) return c.json({ error: 'no_order' }, 409);
  const order = await findOrder(ctx.db, ctx.businessId, alert.orderId);
  if (!order) return c.json({ error: 'not_found' }, 404);
  const outcome = await requestAssign(
    ctx,
    order.id,
    { courierId: body.data.courierId, expectedCourierId: order.courierId },
    alert.id,
  );
  // The alert stays open while the driver has not answered.
  if (outcome.kind !== 'applied') return replyChange(c, outcome, { orderId: order.id });
  const resolved = await resolveAlert(ctx.db, ctx.env, ctx.businessId, alert.id, ctx.now);
  return c.json({ ok: true, alert: resolved, orderId: order.id });
});
